import type { GameRecordDetail } from "@shogi/api-contract";
import {
    normalizeStudyStartSfen,
    parseCsaGameRecord,
    parseCsaMoves,
    STANDARD_STUDY_RULES,
    studyChildNodeId,
    studyRootNodeId,
} from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { ShogiMatch, useViewerColumns } from "@shogi/ui";
import { GameInfoKifCopy, MobileGameInfo } from "@shogi/ui/components/mobile-game-info";
import {
    type PlayFromPosition,
    useShownPosition,
} from "@shogi/ui/components/rshogi-play-from-position";
import { csaAnnotationsToMoveData } from "@shogi/ui/components/shogi-match/utils/kifuImport";
import { parseGameRecordDate } from "@shogi/ui/record/metadata";
import {
    canOpenGameRecordAsStudy,
    gameRecordStudyAnnotations,
    gameRecordStudyDetails,
} from "@shogi/ui/study/entry";
import { isCsaPositionOnly } from "@shogi/ui/study/import";
import { getRouteApi } from "@tanstack/react-router";
import { type ComponentProps, type ReactElement, useState } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { OpenStudyButton } from "../../components/OpenStudyButton";
import { PageHeader } from "../../components/PageHeader";
import { PAGE_TITLE_CLASS } from "../../components/PageHeading";
import { useSavedPly, useSavedPlyKey } from "../../hooks/useSavedPly";
import { createStudyFromKifuSource } from "../../lib/studyEntry";
import { createWebEngineOptions } from "../../platform/wasm-engine-client";
import {
    formatGameDate,
    formatGameResult,
    isCsaNoContest,
    publicGameKifEnding,
} from "./gameResultUtils";

const routeApi = getRouteApi("/public/games/$publicId");

export function publicGameStudySource(game: GameRecordDetail, moves: string[]) {
    const details = gameRecordStudyDetails(game);
    if (game.source === "csa_relay" && game.moves.length === 0 && game.kifuText) {
        if (game.result && isCsaNoContest(game)) {
            details.meta.result = "無勝負";
        }
        return { kind: "csa" as const, csa: game.kifuText, ...details };
    }
    return {
        kind: "moves" as const,
        ...details,
        startSfen: game.initialSfen,
        moves,
        annotations: gameRecordStudyAnnotations(moves, game.metadata),
        sourceKind: game.source,
    };
}

function playerNames(game: GameRecordDetail): string {
    return game.participants.map((player) => player.displayNameSnapshot).join(" vs ");
}

function GameInfoPanel({
    game,
    asPageTitle = false,
}: {
    game: GameRecordDetail;
    /** 左の欄ではページの h1 として出す。スマホの対局情報のシートでは、シートの題の下の行として出す。 */
    asPageTitle?: boolean;
}): ReactElement {
    return (
        <div className="flex flex-col gap-3">
            {asPageTitle ? (
                // 空白の無い長いエンジン名でも左の欄からはみ出さないよう、どこでも折り返す。
                <h1 className={`${PAGE_TITLE_CLASS} wrap-anywhere`}>{playerNames(game)}</h1>
            ) : (
                <div className="text-base font-medium text-wafuu-sumi wrap-anywhere">
                    {playerNames(game)}
                </div>
            )}
            <div className="text-sm text-wafuu-sumi-light">{formatGameResult(game)}</div>
            <div className="flex flex-col gap-1 text-xs text-wafuu-sumi-light">
                <span>{t("games.detail.startedAt", { date: formatGameDate(game.startedAt) })}</span>
                <span>
                    {t("games.detail.finishedAt", { date: formatGameDate(game.finishedAt) })}
                </span>
            </div>
        </div>
    );
}

function OpenAsStudy({
    game,
    moves,
    getPosition,
    size = "default",
}: {
    game: GameRecordDetail;
    moves: string[];
    getPosition: () => PlayFromPosition;
    size?: ComponentProps<typeof OpenStudyButton>["size"];
}): ReactElement | null {
    return (
        <OpenStudyButton
            size={size}
            label={size === "compact" ? t("app.openStudy.compactLabel") : undefined}
            open={async () => {
                const position = getPosition();
                const rootId = studyRootNodeId(
                    normalizeStudyStartSfen(position.sfen),
                    STANDARD_STUDY_RULES,
                );
                const viewerNodeId = position.moves.reduce(studyChildNodeId, rootId);
                return {
                    ...(await createStudyFromKifuSource(
                        publicGameStudySource(game, moves),
                        {},
                        "game",
                    )),
                    viewerNodeId,
                };
            }}
        />
    );
}

export function resolvePublicReview(game: GameRecordDetail) {
    const stored = {
        sfen: game.initialSfen,
        moves: game.moves,
        moveData: gameRecordStudyAnnotations(game.moves, game.metadata),
    };
    if (game.moves.length > 0 || game.source !== "csa_relay") return stored;
    if (!game.kifuText) return { ...stored, invalidCsa: true };
    try {
        const csa = parseCsaGameRecord(game.kifuText);
        if (!csa.moves.length && !isCsaPositionOnly(game.kifuText)) {
            return { ...stored, invalidCsa: true };
        }
        return {
            sfen: csa.startSfen,
            moves: csa.moves,
            moveData: csaAnnotationsToMoveData(csa.annotations),
        };
    } catch (err) {
        console.error("[PublicGamePage] CSA record parse failed:", err);
        // 初期配置が不完全な旧棋譜でも、読み取れる指し手は表示する。
        try {
            return { ...stored, moves: parseCsaMoves(game.kifuText), invalidCsa: true };
        } catch {
            return { ...stored, invalidCsa: true };
        }
    }
}

export default function PublicGamePage(): ReactElement {
    const game = routeApi.useLoaderData() as GameRecordDetail;
    const storageKey = useSavedPlyKey("public-game", game.id);
    return <PublicGameReview key={storageKey} game={game} storageKey={storageKey} />;
}

function PublicGameReview({
    game,
    storageKey,
}: {
    game: GameRecordDetail;
    storageKey: string;
}): ReactElement {
    const [engineOptions] = useState(createWebEngineOptions);
    const { initialPly, savePly } = useSavedPly(storageKey);
    const shownPosition = useShownPosition();
    const review = resolvePublicReview(game);
    const { moves } = review;
    const moveData: NonNullable<ComponentProps<typeof ShogiMatch>["initialReview"]>["moveData"] =
        review.moveData;
    const hasRecordedEval =
        moveData?.some((data) => data?.evalCp !== undefined || data?.evalMate !== undefined) ??
        false;
    const hasReviewRecord =
        moves.length > 0 ||
        (!("invalidCsa" in review) &&
            canOpenGameRecordAsStudy({ ...game, initialSfen: review.sfen, moves }));
    const columns = useViewerColumns();
    const openStudy = (size: ComponentProps<typeof OpenStudyButton>["size"]) =>
        hasReviewRecord ? (
            <OpenAsStudy
                game={game}
                moves={moves}
                getPosition={() => shownPosition.getShownPosition(review.sfen)}
                size={size}
            />
        ) : null;

    return (
        <>
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/" },
                    { label: t("seo.publicGames.label"), to: "/public/games" },
                    { label: playerNames(game) || t("games.detail.breadcrumbLabel") },
                ]}
                right={<HeaderNav />}
            />
            <div>
                <ShogiMatch
                    engineOptions={engineOptions}
                    manifestUrl={import.meta.env.VITE_NNUE_MANIFEST_URL as string}
                    defaultSides={{
                        sente: { role: "human" },
                        gote: { role: "human" },
                    }}
                    initialReview={{
                        ...review,
                        openAt: initialPly,
                        record: {
                            senteName: game.participants.find((player) => player.seat === "b")
                                ?.displayNameSnapshot,
                            goteName: game.participants.find((player) => player.seat === "w")
                                ?.displayNameSnapshot,
                            startedAtMs: parseGameRecordDate(game.startedAt)?.getTime(),
                            endedAtMs: parseGameRecordDate(game.finishedAt)?.getTime(),
                            ending: publicGameKifEnding(game, review.sfen, moves.length),
                        },
                    }}
                    onPositionSnapshot={(position) => {
                        shownPosition.handlePositionSnapshot(position);
                        if (position.sfen === review.sfen) savePly(position.moves.length);
                    }}
                    reviewMode={true}
                    // 棋譜を見るだけの画面。盤の操作と解析はさせない。
                    viewerMode={true}
                    // 評価値の記録がある棋譜は、観戦・再生と同じく評価値の列を最初から出す。
                    spectateMode={hasRecordedEval}
                    reviewLeftContent={
                        // 面を持たない欄なので、上の操作と題がくっついて見えないよう離す。
                        <div
                            className={columns === "three" && hasReviewRecord ? "pt-3" : undefined}
                        >
                            <GameInfoPanel game={game} asPageTitle={columns === "three"} />
                        </div>
                    }
                    reviewPrimaryAction={openStudy(columns === "two" ? "inline" : "default")}
                    reviewSecondaryActions={
                        hasReviewRecord && moves.length === 0 ? (
                            <GameInfoKifCopy placement={columns === "two" ? "footer" : "column"} />
                        ) : undefined
                    }
                    mobileHeaderContent={
                        <span className="line-clamp-1 break-all text-xs font-semibold landscape-phone:line-clamp-2">
                            {playerNames(game)}
                        </span>
                    }
                    // スマホには左の欄が無いので、研究ノートへの入口は盤の下の操作の行に置く
                    // （観戦の単局と同じ並び。最初の画面に収まる）。
                    mobileReviewActions={
                        <>
                            {openStudy("compact")}
                            <MobileGameInfo
                                footer={hasReviewRecord && <GameInfoKifCopy placement="footer" />}
                            >
                                <GameInfoPanel game={game} />
                            </MobileGameInfo>
                        </>
                    }
                />
            </div>
        </>
    );
}
