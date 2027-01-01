import { formatNumber, t, tRich } from "@shogi/i18n";
/**
 * CSA対局メインビュー
 *
 * useCsaGame フックを使用し、対局ステータスに応じた UI を表示する。
 * idle: 設定パネル / starting・connecting: スピナー / waiting: 対局情報 /
 * playing: visual 盤面 + 探索情報 / finished: 結果 / error: エラー表示
 *
 * resume 経路では `resumeState.lastSfen` を盤面表示の起点として使用する。
 */

import { formatEval, formatUsiMateScore } from "@shogi/ui";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { Button } from "@shogi/ui/primitives/button";
import { Spinner } from "@shogi/ui/primitives/spinner";
import { type ReactElement, useState } from "react";

import { CsaBoardDisplay } from "./CsaBoardDisplay";
import { CsaSettingsPanel } from "./CsaSettingsPanel";
import { csaMoveText, csaPvText } from "./csaMoveText";
import type {
    CsaConfig,
    CsaGameState,
    CsaResumeState,
    CsaSearchInfo,
    UseCsaGameReturn,
} from "./useCsaGame";
import { useCsaGame } from "./useCsaGame";

// ─── Props ───

interface CsaGameViewProps {
    onBackToLocal: () => void;
}

// ─── Main Component ───

export function CsaGameView({ onBackToLocal }: CsaGameViewProps): ReactElement {
    const { state, start, stop, reset } = useCsaGame();

    const [lastConfig, setLastConfig] = useState<CsaConfig | null>(null);
    const connect = (config: CsaConfig) => {
        setLastConfig(config);
        return start(config);
    };

    const handleBack = () => {
        reset();
        onBackToLocal();
    };

    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-wafuu-sumi">
                    {t("desktop.csaGame.heading")}
                </h2>
                {state.status === "idle" && (
                    <Button variant="ghost" size="sm" onClick={handleBack}>
                        {t("desktop.csaGame.backToLocalButton")}
                    </Button>
                )}
            </div>

            {renderStatusView(
                state,
                { start: connect, stop, reset, onBack: handleBack },
                lastConfig,
            )}
        </div>
    );
}

// ─── Status-based Rendering ───

function renderStatusView(
    state: CsaGameState,
    actions: {
        start: UseCsaGameReturn["start"];
        stop: UseCsaGameReturn["stop"];
        reset: UseCsaGameReturn["reset"];
        onBack: () => void;
    },
    lastConfig: CsaConfig | null,
): ReactElement {
    switch (state.status) {
        case "idle":
            return <CsaSettingsPanel onStart={actions.start} lastConfig={lastConfig} />;

        case "starting":
            return <ConnectingView label={t("desktop.csaGame.startingMessage")} />;

        case "connecting":
            return (
                <ConnectingView
                    label={t("desktop.csaGame.connectingMessage")}
                    onStop={actions.stop}
                />
            );

        case "waiting":
            return <WaitingView state={state} onStop={actions.stop} />;

        case "playing":
            return <PlayingView state={state} onStop={actions.stop} />;

        case "finished":
            return <FinishedView state={state} onBack={actions.onBack} onReset={actions.reset} />;

        case "error":
            return <ErrorView state={state} onBack={actions.onBack} onReset={actions.reset} />;
    }
}

// ─── Sub Views ───

function ConnectingView({
    label,
    onStop,
}: {
    label: string;
    onStop?: () => Promise<void>;
}): ReactElement {
    return (
        <div className="flex flex-col items-center gap-4 py-12">
            <Spinner size="lg" label={label} />
            {onStop && (
                <Button variant="outline" onClick={() => onStop()}>
                    {t("desktop.csaGame.stopConnectionButton")}
                </Button>
            )}
        </div>
    );
}

function WaitingView({
    state,
    onStop,
}: {
    state: CsaGameState;
    onStop: () => Promise<void>;
}): ReactElement {
    return (
        <div className="space-y-4 py-6">
            <div className="flex flex-col items-center gap-3">
                <Spinner
                    size="md"
                    label={
                        state.resumeState
                            ? t("desktop.csaGame.resumingMessage")
                            : t("desktop.csaGame.waitingMessage")
                    }
                />
            </div>
            {state.gameId && (
                <div className="bg-muted/30 rounded-lg p-4 text-xs space-y-1">
                    <InfoRow label={t("desktop.csaGame.gameIdLabel")} value={state.gameId} />
                    {state.myColor && (
                        <InfoRow
                            label={t("desktop.csaGame.mySideLabel")}
                            value={
                                state.myColor === "black"
                                    ? t("common.senteLabel")
                                    : t("common.goteLabel")
                            }
                        />
                    )}
                    <InfoRow label={t("common.senteLabel")} value={state.senteName ?? "-"} />
                    <InfoRow label={t("common.goteLabel")} value={state.goteName ?? "-"} />
                    {state.resumeState && <ResumeInfo resume={state.resumeState} />}
                </div>
            )}
            <div className="flex justify-center">
                <Button variant="outline" onClick={() => onStop()}>
                    {t("desktop.csaGame.disconnectButton")}
                </Button>
            </div>
        </div>
    );
}

function ResumeInfo({ resume }: { resume: CsaResumeState }): ReactElement {
    return (
        <>
            <InfoRow
                label={t("desktop.csaGame.resumePlyLabel")}
                value={t("desktop.csaGame.resumePlyValue", { count: resume.lastPly })}
            />
            <InfoRow
                label={t("desktop.csaGame.resumeSideLabel")}
                value={
                    resume.sideToMove === "black"
                        ? t("desktop.csaGame.senteTurnValue")
                        : t("desktop.csaGame.goteTurnValue")
                }
            />
            {resume.remainingTimeSelf !== null && (
                <InfoRow
                    label={t("desktop.csaGame.myRemainingTimeLabel")}
                    value={t("desktop.csaGame.remainingTimeValue", {
                        seconds: resume.remainingTimeSelf,
                    })}
                />
            )}
            {resume.remainingTimeOpp !== null && (
                <InfoRow
                    label={t("desktop.csaGame.opponentRemainingTimeLabel")}
                    value={t("desktop.csaGame.remainingTimeValue", {
                        seconds: resume.remainingTimeOpp,
                    })}
                />
            )}
            <InfoRow label={t("desktop.csaGame.resumeSfenLabel")} value={resume.lastSfen} />
        </>
    );
}

function PlayingView({
    state,
    onStop,
}: {
    state: CsaGameState;
    onStop: () => Promise<void>;
}): ReactElement {
    const notation = useMoveDisplayNotation();
    return (
        <div className="space-y-4">
            {/* 対局者情報 */}
            <div className="flex justify-between items-center text-xs">
                <span className="text-wafuu-sumi font-medium">
                    {state.myColor === "black" ? "* " : ""}
                    {state.senteName ?? t("common.senteLabel")}
                </span>
                <span className="text-wafuu-sumi-light">vs</span>
                <span className="text-wafuu-sumi font-medium">
                    {state.myColor === "white" ? "* " : ""}
                    {state.goteName ?? t("common.goteLabel")}
                </span>
            </div>

            {/* resume 表示 (resumeState non-null 時) */}
            {state.resumeState && (
                <div className="bg-muted/20 rounded-lg p-3 text-xs space-y-1">
                    <p className="text-wafuu-sumi-light font-medium">
                        {t("desktop.csaGame.resumedGameHeading")}
                    </p>
                    <ResumeInfo resume={state.resumeState} />
                </div>
            )}

            {/* 盤面（visual 表示）— resume 時は last_sfen が起点 */}
            <div className="bg-muted/20 rounded-lg p-3">
                <p className="text-xs text-wafuu-sumi-light mb-1">
                    {t("desktop.csaGame.positionHeading", { count: state.moves.length })}
                </p>
                <CsaBoardDisplay
                    sfen={state.sfen}
                    lastMoveUsi={state.moves.at(-1) ?? null}
                    myColor={state.myColor}
                />
            </div>

            {/* 指し手履歴（直近5手） */}
            {state.moves.length > 0 && (
                <div className="bg-muted/20 rounded-lg p-3">
                    <p className="text-xs text-wafuu-sumi-light mb-1">
                        {t("desktop.csaGame.recentMovesHeading")}
                    </p>
                    <div className="flex gap-1 flex-wrap">
                        {recentMoves(state.moves, 5).map(({ moveNum, usi }) => (
                            <span
                                key={`${moveNum}-${usi}`}
                                className="text-xs bg-muted/40 px-1.5 py-0.5 rounded"
                            >
                                {moveNum}.{" "}
                                {csaMoveText(usi, state.sfensBefore[moveNum - 1], notation)}
                            </span>
                        ))}
                    </div>
                </div>
            )}

            {/* 探索情報 */}
            {state.searchInfo && (
                <SearchInfoDisplay
                    info={state.searchInfo}
                    pv={csaPvText(state.searchInfo.pv, state.searchSfen, notation)}
                />
            )}

            {/* 停止ボタン */}
            <div className="flex justify-center pt-2">
                <Button variant="destructive" onClick={() => onStop()}>
                    {t("desktop.csaGame.stopGameButton")}
                </Button>
            </div>
        </div>
    );
}

function FinishedView({
    state,
    onBack,
    onReset,
}: {
    state: CsaGameState;
    onBack: () => void;
    onReset: () => void;
}): ReactElement {
    const resultLabel = formatResult(state.result);

    return (
        <div className="space-y-4 py-6">
            <div className="flex flex-col items-center gap-2">
                <p className="text-lg font-bold text-wafuu-sumi">{resultLabel}</p>
                <p className="text-xs text-wafuu-sumi-light">
                    {t("desktop.csaGame.moveCount", { count: state.moves.length })}
                </p>
            </div>

            {/* 対局情報 */}
            <div className="bg-muted/30 rounded-lg p-4 text-xs space-y-1">
                <InfoRow label={t("desktop.csaGame.gameIdLabel")} value={state.gameId ?? "-"} />
                <InfoRow label={t("common.senteLabel")} value={state.senteName ?? "-"} />
                <InfoRow label={t("common.goteLabel")} value={state.goteName ?? "-"} />
            </div>

            <div className="flex justify-center gap-3">
                <Button onClick={onReset}>{t("desktop.csaGame.reconnectButton")}</Button>
                <Button variant="outline" onClick={onBack}>
                    {t("desktop.csaGame.backToLocalButton")}
                </Button>
            </div>
        </div>
    );
}

function ErrorView({
    state,
    onBack,
    onReset,
}: {
    state: CsaGameState;
    onBack: () => void;
    onReset: () => void;
}): ReactElement {
    return (
        <div className="space-y-4 py-6">
            <div className="flex flex-col items-center gap-2">
                <p className="text-sm font-semibold text-destructive">
                    {t("desktop.csaGame.errorHeading")}
                </p>
                <p className="text-xs text-destructive/80 text-center max-w-md">
                    {state.error ?? t("desktop.csaGame.unknownError")}
                </p>
                {state.result && (
                    <p className="text-xs text-wafuu-sumi-light">
                        {t("desktop.csaGame.previousResult", {
                            result: formatResult(state.result),
                        })}
                    </p>
                )}
            </div>
            <div className="flex justify-center gap-3">
                <Button onClick={onReset}>{t("common.retryButton")}</Button>
                <Button variant="outline" onClick={onBack}>
                    {t("desktop.csaGame.backToLocalButton")}
                </Button>
            </div>
        </div>
    );
}

// ─── Display Components ───

function SearchInfoDisplay({ info, pv }: { info: CsaSearchInfo; pv: string }): ReactElement {
    // エンジンの値は探索した手番から見た向きのままなので、詰ませる側の印を付ける表記は使わない
    const score =
        formatUsiMateScore(info.score_mate ?? undefined) ||
        formatEval(info.score_cp ?? undefined) ||
        "-";

    return (
        <div className="bg-muted/20 rounded-lg p-3 text-xs space-y-1">
            <p className="text-wafuu-sumi-light font-medium">
                {t("desktop.csaGame.searchInfoHeading")}
            </p>
            <div className="grid grid-cols-3 gap-2">
                <span>
                    {tRich("desktop.csaGame.depthValue", {
                        value: info.depth ?? "-",
                        strong: (chunks) => <strong key="value">{chunks}</strong>,
                    })}
                </span>
                <span>
                    {tRich("desktop.csaGame.scoreValue", {
                        value: score,
                        strong: (chunks) => <strong key="value">{chunks}</strong>,
                    })}
                </span>
                <span>
                    {tRich("desktop.csaGame.npsValue", {
                        value: formatNps(info.nps),
                        strong: (chunks) => <strong key="value">{chunks}</strong>,
                    })}
                </span>
            </div>
            {pv && (
                <p className="text-xs text-wafuu-sumi-light truncate">
                    {t("desktop.csaGame.pvLabel", { moves: pv })}
                </p>
            )}
        </div>
    );
}

// ─── Shared Pieces ───

function InfoRow({ label, value }: { label: string; value: string }): ReactElement {
    return (
        <div className="flex gap-2">
            <span className="text-wafuu-sumi-light w-24 shrink-0">
                {t("desktop.csaGame.infoRowLabel", { label })}
            </span>
            <span className="text-wafuu-sumi break-all">{value}</span>
        </div>
    );
}

// ─── Formatters ───

function formatNps(nps: number | null): string {
    if (nps == null) return "-";
    if (nps >= 1_000_000)
        return `${formatNumber(nps / 1_000_000, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}M`;
    if (nps >= 1_000)
        return `${formatNumber(nps / 1_000, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}K`;
    return formatNumber(nps);
}

/** 直近 n 手の指し手を、手数付きの配列として返す */
function recentMoves(moves: string[], count: number): { moveNum: number; usi: string }[] {
    const start = Math.max(0, moves.length - count);
    return moves.slice(start).map((usi, offset) => ({
        moveNum: start + offset + 1,
        usi,
    }));
}

function formatResult(result: string | null): string {
    switch (result) {
        case "win":
            return t("desktop.csaGame.winResult");
        case "lose":
            return t("desktop.csaGame.lossResult");
        case "draw":
            return t("desktop.csaGame.drawResult");
        case "censored":
            return t("desktop.csaGame.censoredResult");
        case "interrupted":
            return t("desktop.csaGame.interruptedResult");
        default:
            return t("desktop.csaGame.completedResult");
    }
}
