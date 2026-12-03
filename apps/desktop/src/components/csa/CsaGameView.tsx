/**
 * CSA対局メインビュー
 *
 * useCsaGame フックを使用し、対局ステータスに応じた UI を表示する。
 * idle: 設定パネル / starting・connecting: スピナー / waiting: 対局情報 /
 * playing: visual 盤面 + 探索情報 / finished: 結果 / error: エラー表示
 *
 * resume 経路では `resumeState.lastSfen` を盤面表示の起点として使用する。
 */

import { formatEval } from "@shogi/ui";
import { Button } from "@shogi/ui/components/button";
import { Spinner } from "@shogi/ui/components/spinner";
import { type ReactElement, useState } from "react";

import { CsaBoardDisplay } from "./CsaBoardDisplay";
import { CsaSettingsPanel } from "./CsaSettingsPanel";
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
                <h2 className="text-base font-semibold text-wafuu-sumi">CSA通信対局</h2>
                {state.status === "idle" && (
                    <Button variant="ghost" size="sm" onClick={handleBack}>
                        ローカルモードに戻る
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
            return <ConnectingView label="対局セッションを開始中..." />;

        case "connecting":
            return <ConnectingView label="サーバーに接続中..." onStop={actions.stop} />;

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
                    中断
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
                <Spinner size="md" label={state.resumeState ? "再開中" : "対局待ち中"} />
            </div>
            {state.gameId && (
                <div className="bg-muted/30 rounded-lg p-4 text-xs space-y-1">
                    <InfoRow label="対局ID" value={state.gameId} />
                    {state.myColor && (
                        <InfoRow
                            label="自分の手番"
                            value={state.myColor === "black" ? "先手" : "後手"}
                        />
                    )}
                    <InfoRow label="先手" value={state.senteName ?? "-"} />
                    <InfoRow label="後手" value={state.goteName ?? "-"} />
                    {state.resumeState && <ResumeInfo resume={state.resumeState} />}
                </div>
            )}
            <div className="flex justify-center">
                <Button variant="outline" onClick={() => onStop()}>
                    切断
                </Button>
            </div>
        </div>
    );
}

function ResumeInfo({ resume }: { resume: CsaResumeState }): ReactElement {
    return (
        <>
            <InfoRow label="再開: 手数" value={`${resume.lastPly} 手目から`} />
            <InfoRow
                label="再開: 手番"
                value={resume.sideToMove === "black" ? "先手番" : "後手番"}
            />
            {resume.remainingTimeSelf !== null && (
                <InfoRow label="残時間（自分）" value={`${resume.remainingTimeSelf} 秒`} />
            )}
            {resume.remainingTimeOpp !== null && (
                <InfoRow label="残時間（相手）" value={`${resume.remainingTimeOpp} 秒`} />
            )}
            <InfoRow label="再開時 SFEN" value={resume.lastSfen} />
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
    return (
        <div className="space-y-4">
            {/* 対局者情報 */}
            <div className="flex justify-between items-center text-xs">
                <span className="text-wafuu-sumi font-medium">
                    {state.myColor === "black" ? "* " : ""}
                    {state.senteName ?? "先手"}
                </span>
                <span className="text-muted-foreground">vs</span>
                <span className="text-wafuu-sumi font-medium">
                    {state.myColor === "white" ? "* " : ""}
                    {state.goteName ?? "後手"}
                </span>
            </div>

            {/* resume 表示 (resumeState non-null 時) */}
            {state.resumeState && (
                <div className="bg-muted/20 rounded-lg p-3 text-xs space-y-1">
                    <p className="text-muted-foreground font-medium">再開対局</p>
                    <ResumeInfo resume={state.resumeState} />
                </div>
            )}

            {/* 盤面（visual 表示）— resume 時は last_sfen が起点 */}
            <div className="bg-muted/20 rounded-lg p-3">
                <p className="text-xs text-muted-foreground mb-1">
                    局面 (手数: {state.moves.length})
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
                    <p className="text-xs text-muted-foreground mb-1">直近の指し手</p>
                    <div className="flex gap-1 flex-wrap">
                        {recentMoves(state.moves, 5).map(({ moveNum, usi }) => (
                            <span
                                key={`${moveNum}-${usi}`}
                                className="text-xs font-mono bg-muted/40 px-1.5 py-0.5 rounded"
                            >
                                {moveNum}. {usi}
                            </span>
                        ))}
                    </div>
                </div>
            )}

            {/* 探索情報 */}
            {state.searchInfo && <SearchInfoDisplay info={state.searchInfo} />}

            {/* 停止ボタン */}
            <div className="flex justify-center pt-2">
                <Button variant="destructive" onClick={() => onStop()}>
                    対局中断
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
                <p className="text-xs text-muted-foreground">手数: {state.moves.length}</p>
            </div>

            {/* 対局情報 */}
            <div className="bg-muted/30 rounded-lg p-4 text-xs space-y-1">
                <InfoRow label="対局ID" value={state.gameId ?? "-"} />
                <InfoRow label="先手" value={state.senteName ?? "-"} />
                <InfoRow label="後手" value={state.goteName ?? "-"} />
            </div>

            <div className="flex justify-center gap-3">
                <Button onClick={onReset}>もう一度接続</Button>
                <Button variant="outline" onClick={onBack}>
                    ローカルモードに戻る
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
                <p className="text-sm font-semibold text-destructive">エラーが発生しました</p>
                <p className="text-xs text-destructive/80 text-center max-w-md">
                    {state.error ?? "不明なエラー"}
                </p>
                {state.result && (
                    <p className="text-xs text-muted-foreground">
                        直前の対局結果　{formatResult(state.result)}
                    </p>
                )}
            </div>
            <div className="flex justify-center gap-3">
                <Button onClick={onReset}>再試行</Button>
                <Button variant="outline" onClick={onBack}>
                    ローカルモードに戻る
                </Button>
            </div>
        </div>
    );
}

// ─── Display Components ───

function SearchInfoDisplay({ info }: { info: CsaSearchInfo }): ReactElement {
    const score = formatEval(info.score_cp ?? undefined, info.score_mate ?? undefined) || "-";

    return (
        <div className="bg-muted/20 rounded-lg p-3 text-xs space-y-1">
            <p className="text-muted-foreground font-medium">探索情報</p>
            <div className="grid grid-cols-3 gap-2">
                <span>
                    深さ: <strong>{info.depth ?? "-"}</strong>
                </span>
                <span>
                    評価値: <strong>{score}</strong>
                </span>
                <span>
                    NPS: <strong>{formatNps(info.nps)}</strong>
                </span>
            </div>
            {info.pv.length > 0 && (
                <p className="font-mono text-[10px] text-muted-foreground truncate">
                    PV: {info.pv.join(" ")}
                </p>
            )}
        </div>
    );
}

// ─── Shared Pieces ───

function InfoRow({ label, value }: { label: string; value: string }): ReactElement {
    return (
        <div className="flex gap-2">
            <span className="text-muted-foreground w-24 shrink-0">{label}:</span>
            <span className="text-wafuu-sumi break-all">{value}</span>
        </div>
    );
}

// ─── Formatters ───

function formatNps(nps: number | null): string {
    if (nps == null) return "-";
    if (nps >= 1_000_000) return `${(nps / 1_000_000).toFixed(1)}M`;
    if (nps >= 1_000) return `${(nps / 1_000).toFixed(1)}K`;
    return String(nps);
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
            return "勝利";
        case "lose":
            return "敗北";
        case "draw":
            return "引き分け";
        case "censored":
            return "中断（検閲）";
        case "interrupted":
            return "中断";
        default:
            return "対局終了";
    }
}
