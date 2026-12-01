import type { GameRecordDetail } from "@shogi/api-contract";
import { parseCsaGameRecord, parseCsaMoves } from "@shogi/app-core";
import type { EngineOption } from "@shogi/ui";
import { ShogiMatch, useIsMobile } from "@shogi/ui";
import { GameInfoKifCopy, MobileGameInfo } from "@shogi/ui/components/mobile-game-info";
import { matchingMoveElapsedMs } from "@shogi/ui/components/online-game-state";
import { csaAnnotationsToMoveData } from "@shogi/ui/components/shogi-match/utils/kifuImport";
import {
    canOpenGameRecordAsStudy,
    gameRecordStudyDetails,
} from "@shogi/ui/components/study-workspace/studyEntry";
import { isCsaPositionOnly } from "@shogi/ui/components/study-workspace/studyImport";
import { getRouteApi } from "@tanstack/react-router";
import type { ReactElement, ReactNode } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { OpenStudyButton } from "../../components/OpenStudyButton";
import { PageHeader } from "../../components/PageHeader";
import { createStudyFromKifuSource } from "../../lib/studyEntry";
import { createWebWasmEngineClient } from "../../platform/wasm-engine-client";
import {
    formatGameResult,
    isCsaNoContest,
    publicGameKifEnding,
    savedMoveElapsedMs,
} from "./gameResultUtils";

const engineOptions: EngineOption[] = [
    {
        id: "wasm",
        label: "内蔵エンジン",
        createClient: createWebWasmEngineClient,
        kind: "internal",
    },
];

const routeApi = getRouteApi("/public/games/$publicId");

export function publicGameStudySource(game: GameRecordDetail, moves: string[]) {
    const details = gameRecordStudyDetails(game);
    if (game.source === "csa_relay" && game.moves.length === 0 && game.kifuText) {
        if (game.result && isCsaNoContest(game)) {
            details.meta.result = "無勝負";
        }
        return { kind: "csa" as const, csa: game.kifuText, ...details };
    }
    const times = matchingMoveElapsedMs(savedMoveElapsedMs(game.metadata), moves);
    return {
        kind: "moves" as const,
        ...details,
        startSfen: game.initialSfen,
        moves,
        annotations: times?.map((elapsedMs) => ({ elapsedMs })),
        sourceKind: game.source,
    };
}

function playerNames(game: GameRecordDetail): string {
    return game.participants.map((player) => player.displayNameSnapshot).join(" vs ");
}

function GameInfoPanel({
    game,
    children,
}: {
    game: GameRecordDetail;
    children?: ReactNode;
}): ReactElement {
    return (
        <div className="flex flex-col gap-3">
            <div className="text-sm font-semibold text-wafuu-sumi">{playerNames(game)}</div>
            <div className="text-sm text-muted-foreground">{formatGameResult(game)}</div>
            <div className="flex flex-col gap-1 text-xs text-muted-foreground">
                <span>
                    開始:{" "}
                    {game.startedAt ? new Date(game.startedAt).toLocaleString("ja-JP") : "不明"}
                </span>
                <span>
                    終了:{" "}
                    {game.finishedAt ? new Date(game.finishedAt).toLocaleString("ja-JP") : "不明"}
                </span>
            </div>
            {children}
        </div>
    );
}

function OpenAsStudy({
    game,
    moves,
}: {
    game: GameRecordDetail;
    moves: string[];
}): ReactElement | null {
    return (
        <div className="flex flex-col gap-1">
            <OpenStudyButton
                open={() => createStudyFromKifuSource(publicGameStudySource(game, moves))}
            />
            {/* 「（整備中）」は、研究ノートの本格実装が済んだら外す。 */}
            <p className="text-xs text-muted-foreground">
                解析や変化の検討は、研究ノート（整備中）でできます。
            </p>
        </div>
    );
}

export function resolvePublicReview(game: GameRecordDetail) {
    const stored = { sfen: game.initialSfen, moves: game.moves };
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
    const review = resolvePublicReview(game);
    const { moves } = review;
    const hasReviewRecord =
        moves.length > 0 ||
        (!("invalidCsa" in review) &&
            canOpenGameRecordAsStudy({ ...game, initialSfen: review.sfen, moves }));
    const openStudy = hasReviewRecord ? <OpenAsStudy game={game} moves={moves} /> : null;
    // スマホのレイアウトには左の欄（対局情報）が無いので、研究ノートへの入口は盤の下に出す
    // （上に置くと、盤と手を送る操作が最初の画面に収まらない）。
    const isMobile = useIsMobile();

    return (
        <>
            <PageHeader
                items={[{ label: "ラム将棋", to: "/" }, { label: "公開棋譜" }]}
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
                        record: {
                            senteName: game.participants.find((player) => player.seat === "b")
                                ?.displayNameSnapshot,
                            goteName: game.participants.find((player) => player.seat === "w")
                                ?.displayNameSnapshot,
                            startedAtMs: game.startedAt ? Date.parse(game.startedAt) : undefined,
                            endedAtMs: game.finishedAt ? Date.parse(game.finishedAt) : undefined,
                            ending: publicGameKifEnding(game, review.sfen, moves.length),
                        },
                    }}
                    reviewMode={true}
                    // 棋譜を見るだけの画面。盤の操作と解析はさせない。
                    viewerMode={true}
                    reviewLeftContent={
                        <GameInfoPanel game={game}>
                            {openStudy}
                            {hasReviewRecord && moves.length === 0 && <GameInfoKifCopy />}
                        </GameInfoPanel>
                    }
                    mobileHeaderContent={
                        <span className="block truncate text-xs font-semibold">
                            {playerNames(game)}
                        </span>
                    }
                    mobileReviewActions={
                        <MobileGameInfo>
                            <GameInfoPanel game={game} />
                            {hasReviewRecord && <GameInfoKifCopy />}
                        </MobileGameInfo>
                    }
                />
                {isMobile && <div className="px-2 pb-4">{openStudy}</div>}
            </div>
        </>
    );
}
