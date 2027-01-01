import { formatDateTime, formatNumber, t } from "@shogi/i18n";
/**
 * rshogi CSA viewer 共通コンポーネント。
 *
 * Web/Desktop の各 Page から `engineOptions` と NNUE manifest を渡して使う。
 * フェッチ・パース・読み込み中表示までをここで集約し、本体の盤面/棋譜は
 * 既存の `<ShogiMatch>` の `initialReview + reviewMode` に委譲する。
 *
 * API contract は match-client 側の decode 層で snake_case → camelCase / epoch_ms 保持に
 * 変換される。本コンポーネントは decode 後の TS 型のみを扱う。
 */

import { type Player, parseCsaGameRecord } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import type {
    FetchRshogiGameOptions,
    RshogiGame,
    RshogiGameEventMeta,
    RshogiGameEventSummary,
} from "@shogi/match-client";
import {
    fetchRshogiGame,
    fetchRshogiGameEvents,
    RshogiGameNotFoundError,
} from "@shogi/match-client";
import { type ReactElement, type ReactNode, useEffect, useEffectEvent, useState } from "react";
import { Button } from "./button";
import { MobileGameInfo } from "./mobile-game-info";
import { findRshogiEventMeta, RshogiEventMetaDetail } from "./rshogi-csa-event-meta";
import { resolveDisplayedResult, rshogiReviewRecord } from "./rshogi-csa-result";
import { isRshogiDraw, rshogiResultReason } from "./rshogi-csa-result-label";
import {
    formatRshogiEventLabel,
    formatRshogiTimeControl,
    rshogiEventRepeatsVenueAndClock,
} from "./rshogi-csa-time-control";
import { RshogiGameUnavailable } from "./rshogi-csa-unavailable";
import { RshogiVenueBadge } from "./rshogi-csa-venue";
import {
    type PlayFromPosition,
    PlayFromPositionButton,
    useShownPosition,
} from "./rshogi-play-from-position";
import { ShogiMatch } from "./shogi-match";
import type { ReviewMoveEval } from "./shogi-match/hooks/useKifuImportExport";
import { useViewerColumns } from "./shogi-match/hooks/useMediaQuery";
import type { EngineOption } from "./shogi-match/types";
import { csaParseErrorText } from "./shogi-match/utils/csaParseErrorText";
import { csaAnnotationsToMoveData } from "./shogi-match/utils/kifuImport";
import { WinnerMark } from "./winner-mark";

interface RshogiCsaViewerProps {
    gameId: string;
    engineOptions: EngineOption[];
    manifestUrl: string;
    /** rshogi 配信 API のベース URL。空のときはモック fixture を返す。 */
    apiBaseUrl?: string;
    /** 主にテスト・SSR で fetch を差し替えるためのフック */
    fetchOverride?: FetchRshogiGameOptions["fetchImpl"];
    /** ヘッダ等の追加レイアウト要素 */
    header?: ReactNode;
    aiIconUrl?: string;
    fetchLegalMoves?: React.ComponentProps<typeof ShogiMatch>["fetchLegalMoves"];
    onRequestNnueFilePath?: React.ComponentProps<typeof ShogiMatch>["onRequestNnueFilePath"];
    isDevMode?: boolean;
    /**
     * この画面の主な操作（「研究ノートで開く」など）。読み込んだ棋譜を受け取って描く。
     * PC では左の対局情報の上に出し、狭い窓では盤の上の行に `inline: true` で出す（行の高さに合わせる）。
     * スマホでは盤の下の評価値の行に `compact: true` で出す（最初の画面で見えるように）。
     * 対局情報のシートでは、下端の操作の段に `footer: true` で出す（失敗の文は段の上に重ねる）。
     */
    renderGameAction?: (
        game: RshogiGame,
        options: {
            compact: boolean;
            inline: boolean;
            footer: boolean;
            getPosition: () => PlayFromPosition;
        },
    ) => ReactNode;
    /** 棋譜の読み込みに成功したときに 1 回呼ぶ（ページの題名を対局者名にするのに使う）。 */
    onGameLoaded?: (game: RshogiGame) => void;
    /**
     * 「この局面から対局」を押したときに、いま表示している局面（本譜の現在の手数まで。分岐を
     * 見ていればその分岐の手順まで）を受け取る。対局ページへ引き継いで開く。
     * 指定したときだけボタンを出す（`renderGameAction` の操作のすぐ下）。
     */
    onPlayFromPosition?: (position: PlayFromPosition) => void;
    unavailableAction?: ReactNode;
    /** 最初に開く手数（前に見ていた手へ戻るとき）。省略時は開始局面から開く。 */
    initialPly?: number;
    /** いま見ている手数が変わるたびに呼ぶ。 */
    onPlyChange?: (ply: number) => void;
}

interface LoadState {
    checkmatedSide?: Player;
    status: "loading" | "ready" | "not-found" | "error" | "parse-error";
    game?: RshogiGame;
    /** 開始局面の SFEN。平手なら `"startpos"`。 */
    startSfen?: string;
    moves?: string[];
    /** `moves` と同じ index で対応する評価値・読み筋・消費時間 (CSA のコメント由来)。 */
    moveData?: (ReviewMoveEval | undefined)[];
    /** CSA の `'black_rate:` / `'white_rate:` 行のレート。 */
    rates?: PlayerRates;
    errorMessage?: string;
}

interface PlayerRates {
    sente?: number;
    gote?: number;
}

/** 元棋譜へのリンクにしてよい URL の接頭辞。それ以外の `origin_url` はリンクにしない。 */
const ORIGIN_URL_PREFIX = "https://wdoor.c.u-tokyo.ac.jp/";

const formatTimestampMs = (value: number | undefined): string => {
    if (value === undefined) return t("viewer.metadata.unknownLabel");
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return t("viewer.metadata.unknownLabel");
    return formatDateTime(date, {
        year: "numeric",
        month: "numeric",
        day: "numeric",
        hour: "numeric",
        minute: "numeric",
        second: "numeric",
    });
};

const formatResult = (meta: RshogiGame["meta"]): string => {
    const result = meta.result;
    if (!result) return t("viewer.record.unknownResultLabel");
    // winner なし = 引き分けとは限らない (中断・異常終了も winner なし)
    const winnerLabel =
        result.winner === "sente"
            ? t("viewer.record.senteWinnerLabel", { name: meta.senteName })
            : result.winner === "gote"
              ? t("viewer.record.goteWinnerLabel", { name: meta.goteName })
              : isRshogiDraw(result)
                ? t("viewer.record.drawLabel")
                : t("viewer.record.noWinnerLabel");
    return t("viewer.record.resultLabel", { winnerLabel, reason: rshogiResultReason(result) });
};

/**
 * 対局者（先手・後手）を左右に分けた 1 行。盤の上の中央に出す、盤の見出し。
 *
 * 見出しなので背景と枠は付けない（背景付きのカードは、脇に置く補足情報のかたまりだけに使う）。
 * 並びは盤を反転しても変えない（先手が左、後手が右。ライブ観戦のスコアボードと同じ）。
 * 色は評価値グラフと同じく先手 = 朱、後手 = 藍。長い名前は省略せず、その側の幅の中で折り返す。
 * 勝った側には「勝ち」の印を付ける（引き分け・中断・結果不明ではどちらにも付けない）。
 */
function RshogiPlayersBar({
    meta,
    rates,
}: {
    meta: RshogiGame["meta"];
    rates?: PlayerRates;
}): ReactElement {
    const winner = meta.result?.winner;
    const renderSide = (side: "sente" | "gote") => {
        const isSente = side === "sente";
        const name = isSente ? meta.senteName : meta.goteName;
        const rate = isSente ? rates?.sente : rates?.gote;
        return (
            <div
                data-side={side}
                className={cn(
                    "flex min-w-0 flex-col gap-0.5 px-3 py-0.5",
                    isSente
                        ? "border-l-4 border-wafuu-shu"
                        : "items-end border-r-4 border-wafuu-ai text-right",
                )}
            >
                <span className="text-xs text-wafuu-sumi-light">
                    {isSente ? t("common.senteLabel") : t("common.goteLabel")}
                </span>
                <div
                    className={cn(
                        // 収まらないときは、後ろの要素（勝ちの印・レート）から次の行へ送り、名前に幅を譲る。
                        "flex min-w-0 max-w-full flex-wrap items-baseline gap-x-1.5 gap-y-0.5",
                        !isSente && "justify-end",
                    )}
                >
                    {/* 印と名前を分けない。名前だけが次の行へ落ちると、行が 1 つ余分に増える。 */}
                    <span className="flex min-w-0 max-w-full items-baseline gap-x-1.5">
                        <span
                            className={cn(
                                "flex-none text-base leading-none",
                                isSente ? "text-wafuu-shu" : "text-wafuu-ai",
                            )}
                            aria-hidden="true"
                        >
                            {isSente ? "☗" : "☖"}
                        </span>
                        <span className="min-w-0 text-sm font-semibold [overflow-wrap:anywhere]">
                            {name}
                        </span>
                    </span>
                    {rate !== undefined && (
                        <span className="flex-none text-xs tabular-nums text-wafuu-sumi-light">
                            {t("viewer.record.ratingLabel", {
                                rate: formatNumber(Math.round(rate), { useGrouping: false }),
                            })}
                        </span>
                    )}
                    {winner === side && <WinnerMark />}
                </div>
            </div>
        );
    };
    return (
        <section
            aria-label={t("viewer.record.playersLabel")}
            className="grid grid-cols-2 gap-2 text-wafuu-sumi"
        >
            {renderSide("sente")}
            {renderSide("gote")}
        </section>
    );
}

/**
 * 対局者を 1 行に詰めた表示（スマホ）。盤の上の「手数・反転・サウンド」の行に小さく出す。
 * 縦を取らないよう、長い名前は省略する（全文とレートは「対局情報」のシートで見られる）。
 * 横向きは列が狭く、並べるとどちらの名前も読めないので、2 行に分ける。
 */
function RshogiPlayersInline({ meta }: { meta: RshogiGame["meta"] }): ReactElement {
    const winner = meta.result?.winner;
    const renderSide = (side: "sente" | "gote") => {
        const isSente = side === "sente";
        return (
            <span data-side={side} className="flex min-w-0 max-w-full items-center gap-0.5">
                <span
                    className={cn("flex-none", isSente ? "text-wafuu-shu" : "text-wafuu-ai")}
                    aria-hidden="true"
                >
                    {isSente ? "☗" : "☖"}
                </span>
                <span className="sr-only">
                    {isSente ? t("common.senteLabel") : t("common.goteLabel")}
                </span>
                <span className="truncate font-semibold">
                    {isSente ? meta.senteName : meta.goteName}
                </span>
                {winner === side && <WinnerMark />}
            </span>
        );
    };
    return (
        <section
            aria-label={t("viewer.record.playersLabel")}
            className="flex min-w-0 items-center gap-2 text-xs text-wafuu-sumi landscape-phone:flex-col landscape-phone:items-start landscape-phone:gap-0"
        >
            {renderSide("sente")}
            {renderSide("gote")}
        </section>
    );
}

function RshogiGameMetaPanel({
    game,
    eventMeta,
    checkmatedSide,
}: {
    game: RshogiGame;
    checkmatedSide?: Player;
    /** イベントのメタデータ（大会の正式名称・公式ページなど）。無ければタグだけを出す。 */
    eventMeta?: RshogiGameEventMeta;
}): ReactElement {
    const { meta } = game;
    const originUrl = meta.originUrl?.startsWith(ORIGIN_URL_PREFIX) ? meta.originUrl : undefined;
    return (
        <section
            aria-label={t("viewer.record.metadataLabel")}
            className="flex flex-col gap-2 rounded-lg border border-border bg-wafuu-washi-warm p-3 text-sm text-wafuu-sumi"
        >
            {/* 対局 ID はページ上部のパンくずに出ているので、ここには出さない。 */}
            {meta.source && (
                <div className="flex flex-col gap-1">
                    <span className="text-xs text-wafuu-sumi-light">
                        {t("viewer.record.venueLabel")}
                    </span>
                    <span className="text-sm">
                        <RshogiVenueBadge source={meta.source} withLabelPrefix={false} />
                    </span>
                </div>
            )}
            {meta.event &&
                (eventMeta ||
                    !rshogiEventRepeatsVenueAndClock(
                        meta.event,
                        meta.source,
                        meta.timeControl,
                    )) && (
                    <div className="flex flex-col gap-1">
                        <span className="text-xs text-wafuu-sumi-light">
                            {t("viewer.record.eventLabel")}
                        </span>
                        {eventMeta ? (
                            <RshogiEventMetaDetail meta={eventMeta} />
                        ) : (
                            <span>{formatRshogiEventLabel(meta.event)}</span>
                        )}
                    </div>
                )}
            {originUrl && (
                <a
                    href={originUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="relative w-fit text-xs text-wafuu-ai underline underline-offset-2 after:absolute after:inset-x-0 after:-inset-y-2.5 hover:text-wafuu-ai-light"
                >
                    {t("viewer.record.originalFloodgateRecordLink")}
                </a>
            )}
            <div className="flex flex-col gap-0.5 text-xs text-wafuu-sumi-light">
                <span>
                    {t("viewer.record.startedAtLabel", {
                        date: formatTimestampMs(meta.startedAtMs),
                    })}
                </span>
                <span>
                    {t("viewer.record.endedAtLabel", { date: formatTimestampMs(meta.endedAtMs) })}
                </span>
            </div>
            <div className="text-xs text-wafuu-sumi-light">
                {t("viewer.record.timeControlLabel", {
                    control: meta.timeControl
                        ? formatRshogiTimeControl(meta.timeControl)
                        : t("viewer.metadata.unknownLabel"),
                })}
            </div>
            <div className="text-sm">
                {formatResult({
                    ...meta,
                    result: resolveDisplayedResult(meta.result, checkmatedSide),
                })}
            </div>
        </section>
    );
}

export function RshogiCsaViewer({
    gameId,
    engineOptions,
    manifestUrl,
    apiBaseUrl,
    fetchOverride,
    header,
    aiIconUrl,
    fetchLegalMoves,
    onRequestNnueFilePath,
    isDevMode,
    renderGameAction,
    onGameLoaded,
    onPlayFromPosition,
    unavailableAction,
    initialPly,
    onPlyChange,
}: RshogiCsaViewerProps): ReactElement {
    const [state, setState] = useState<LoadState>({ status: "loading" });
    const [request, setRequest] = useState({ gameId });
    if (request.gameId !== gameId) setRequest({ gameId });
    const columns = useViewerColumns();
    const [events, setEvents] = useState<RshogiGameEventSummary[]>([]);
    const shownPosition = useShownPosition();
    const resetShownPosition = useEffectEvent(shownPosition.reset);
    const notifyGameLoaded = useEffectEvent((game: RshogiGame) => onGameLoaded?.(game));

    useEffect(() => {
        const controller = new AbortController();
        setState({ status: "loading" });
        resetShownPosition();
        void (async () => {
            try {
                const game = await fetchRshogiGame(request.gameId, {
                    baseUrl: apiBaseUrl,
                    fetchImpl: fetchOverride,
                    signal: controller.signal,
                });
                if (controller.signal.aborted) return;
                let record: ReturnType<typeof parseCsaGameRecord>;
                try {
                    record = parseCsaGameRecord(game.csa);
                } catch (parseError) {
                    setState({
                        status: "parse-error",
                        errorMessage: t("viewer.record.parseError", {
                            detail: csaParseErrorText(parseError),
                        }),
                    });
                    return;
                }
                notifyGameLoaded(game);
                setState({
                    status: "ready",
                    game,
                    startSfen: record.startSfen,
                    checkmatedSide: record.checkmatedSide,
                    moves: record.moves,
                    moveData: csaAnnotationsToMoveData(record.annotations),
                    rates: { sente: record.senteRate, gote: record.goteRate },
                });
            } catch (error) {
                if (controller.signal.aborted) return;
                if (error instanceof RshogiGameNotFoundError) {
                    setState({ status: "not-found" });
                    return;
                }
                setState({ status: "error" });
            }
        })();
        return () => {
            controller.abort();
        };
    }, [request, apiBaseUrl, fetchOverride]);

    // イベントのメタデータ（大会の正式名称・公式ページなど）。棋譜とは別のリクエストで、
    // 取れなくても棋譜の表示は妨げない（イベントのタグだけを出す）。
    const eventTag = state.game?.meta.event;
    useEffect(() => {
        if (!eventTag) return;
        const controller = new AbortController();
        void (async () => {
            try {
                const list = await fetchRshogiGameEvents({
                    baseUrl: apiBaseUrl,
                    fetchImpl: fetchOverride,
                    signal: controller.signal,
                });
                if (!controller.signal.aborted) setEvents(list);
            } catch {
                if (!controller.signal.aborted) setEvents([]);
            }
        })();
        return () => {
            controller.abort();
        };
    }, [eventTag, apiBaseUrl, fetchOverride]);

    if (state.status === "loading") {
        return (
            <div className="mx-auto flex max-w-[480px] flex-col gap-2 px-4 py-10 text-sm text-wafuu-sumi-light">
                {header}
                <p>{t("viewer.record.loadingMessage")}</p>
            </div>
        );
    }

    if (state.status === "not-found" || state.status === "error") {
        const notFound = state.status === "not-found";
        return (
            <div className="mx-auto flex max-w-[480px] flex-col gap-2 px-4 py-10 text-sm">
                {header}
                <RshogiGameUnavailable
                    title={
                        notFound
                            ? t("viewer.record.missingTitle")
                            : t("viewer.record.loadErrorTitle")
                    }
                    description={
                        notFound
                            ? t("viewer.record.missingMessage", { gameId })
                            : t("viewer.record.retryHint")
                    }
                    action={
                        notFound ? (
                            unavailableAction
                        ) : (
                            <div className="flex flex-wrap gap-2">
                                <Button
                                    className="border-current bg-transparent"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => setRequest({ gameId })}
                                >
                                    {t("common.retryButton")}
                                </Button>
                                {unavailableAction}
                            </div>
                        )
                    }
                />
            </div>
        );
    }

    if (state.status === "parse-error") {
        return (
            <div className="mx-auto flex max-w-[480px] flex-col gap-2 px-4 py-10 text-sm">
                {header}
                <p role="alert" className="text-destructive">
                    {state.errorMessage}
                </p>
            </div>
        );
    }

    const { game, startSfen, moves, moveData, rates } = state;
    if (!game || !moves || !startSfen) {
        return <div className="mx-auto flex max-w-[480px] flex-col gap-2 px-4 py-10 text-sm" />;
    }

    const hasRecordedEval =
        moveData?.some((data) => data?.evalCp !== undefined || data?.evalMate !== undefined) ??
        false;

    const handleDownloadCsa = (): void => {
        const blob = new Blob([game.csa], { type: "text/plain;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `${gameId}.csa`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(url);
    };

    // 対局者は横に長いので、左の対局情報ではなく盤の上に出す（スマホは対局情報のシートの中）。
    const playersBar = <RshogiPlayersBar meta={game.meta} rates={rates} />;

    const gameInfo = (
        <RshogiGameMetaPanel
            checkmatedSide={state.checkmatedSide}
            game={game}
            eventMeta={findRshogiEventMeta(events, game.meta.event, game.meta.source)}
        />
    );
    // 主は「研究ノートで開く」、従は「この局面から対局」。続けて並べる。
    const renderPrimaryAction = (place: "column" | "compact" | "inline" | "footer") =>
        renderGameAction?.(game, {
            compact: place === "compact",
            inline: place === "inline",
            footer: place === "footer",
            getPosition: () => shownPosition.getShownPosition(startSfen),
        });
    const renderSecondaryActions = (downloadLabel: string) => (
        <>
            {onPlayFromPosition && (
                <PlayFromPositionButton
                    onClick={() => onPlayFromPosition(shownPosition.getShownPosition(startSfen))}
                />
            )}
            <Button
                data-usage-action="viewer.download_csa"
                type="button"
                variant="outline"
                size="sm"
                onClick={handleDownloadCsa}
            >
                {downloadLabel}
            </Button>
        </>
    );

    return (
        <div>
            {header}
            <ShogiMatch
                engineOptions={engineOptions}
                manifestUrl={manifestUrl}
                aiIconUrl={aiIconUrl}
                fetchLegalMoves={fetchLegalMoves}
                onRequestNnueFilePath={onRequestNnueFilePath}
                isDevMode={isDevMode}
                defaultSides={{
                    sente: { role: "human" },
                    gote: { role: "human" },
                }}
                // 棋譜は最初から並べて見るので、開始局面から開く（最終手ではなく）。
                initialReview={{
                    sfen: startSfen,
                    moves,
                    moveData,
                    openAt: initialPly ?? "start",
                    record: rshogiReviewRecord(game.meta, startSfen, moves.length),
                }}
                reviewMode={true}
                // 棋譜を見るだけの画面なので、対局開始・棋譜読込・局面編集などは出さない。
                viewerMode={true}
                // 盤の上（対局時計の位置）に対局者を出す。スマホは、手数・反転の行に小さく出す
                // （上に別の行を取ると、盤が最初の画面に収まらない）。
                boardTopContent={playersBar}
                mobileHeaderContent={<RshogiPlayersInline meta={game.meta} />}
                // 対局中ではないので、評価値グラフは隠さず常に出す（折りたたみの操作も出さない）。
                evalGraphPinned={true}
                onPositionSnapshot={(position) => {
                    shownPosition.handlePositionSnapshot(position);
                    if (position.sfen === startSfen) onPlyChange?.(position.moves.length);
                }}
                // 棋譜に評価値が入っているときは、観戦と同じく評価値の列とグラフを最初から出す。
                spectateMode={hasRecordedEval}
                reviewLeftContent={gameInfo}
                reviewPrimaryAction={renderPrimaryAction(columns === "two" ? "inline" : "column")}
                reviewSecondaryActions={renderSecondaryActions(
                    t("viewer.record.downloadCsaButton"),
                )}
                // スマホには左カラムが無いので、主な操作と対局情報（シートで開く）は、最初の画面に
                // 収まる評価値の行に置く。
                mobileReviewActions={
                    columns === "stacked" ? (
                        <>
                            {renderPrimaryAction("compact")}
                            <MobileGameInfo
                                footer={
                                    <>
                                        {renderPrimaryAction("footer")}
                                        {renderSecondaryActions(
                                            t("viewer.record.downloadCsaShortButton"),
                                        )}
                                    </>
                                }
                            >
                                <div className="flex flex-col gap-3 landscape-phone:grid landscape-phone:grid-cols-2 landscape-phone:items-start">
                                    {playersBar}
                                    {gameInfo}
                                </div>
                            </MobileGameInfo>
                        </>
                    ) : undefined
                }
            />
        </div>
    );
}
