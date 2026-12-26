import type { GameResult, KifuTree, NnueSelection, Player } from "@shogi/app-core";
import { getCurrentNode, goToPly } from "@shogi/app-core";
import { useEffect, useEffectEvent, useState } from "react";
import { type PlayRecord, type PlayRecordMove, playRecordTree } from "../../../record/playRecord";
import type { PlayPhase } from "../ShogiMatchContext";
import type { EngineSearchLimits, EngineThreadSettings, SideSetting } from "../types";
import type { ClockSettings, TickState } from "./useClockManager";

/** 対局の記録を残す口（残す場所と数は、画面を置く側が決める）。 */
export interface PlaySaves {
    /** いまの対局を残せているか。残せないとき（保存領域が無い・いっぱい）は false */
    saved: boolean;
    /** 続きから指せる、指しかけの対局 */
    resumable: PlayRecord | null;
    /** 開いたら、すぐ `resumable` の続きを始めるか */
    autoResume?: boolean;
    /**
     * 別の画面から戻ってきて、離れる前の結果の画面を出し直す、終えた対局。`ply` は見ていた局面。
     * `onShow` は出す直前に 1 度だけ呼ぶ
     */
    finished?: { ply: number; onShow: () => PlayRecord } | null;
    /**
     * 1 手ごと・一時停止・終局・画面を離れるときに、いまの記録を渡す。
     * 1 手も指していない間は渡さず、そのまま終局したら、指した手の無い記録を渡す
     */
    onChange: (record: PlayRecord) => void;
    /** 待ったで 1 手も指していない局面に戻った。残した記録があれば消す */
    onDiscard: (id: string) => void;
    /** 続きを始める直前に呼ぶ。別のタブがその対局を開いているなどで始められなければ null を返す */
    onResume: () => Promise<PlayRecord | null>;
    /** `onResume` で受け取った対局を読み込めず、始めなかった */
    onResumeFailed: () => void;
}

function recordMoves(tree: KifuTree): PlayRecordMove[] {
    const moves: PlayRecordMove[] = [];
    let node = getCurrentNode(tree);
    while (node.usiMove !== null && node.parentId !== null) {
        moves.push({ usi: node.usiMove, elapsedMs: node.elapsedMs, search: node.searchStats });
        const parent = tree.nodes.get(node.parentId);
        if (!parent) break;
        node = parent;
    }
    return moves.reverse();
}

export interface PlayRecorder {
    /** 渡されなければ、記録も続きからの再開もしない */
    saves: PlaySaves | undefined;
    /**
     * いまの設定で始める対局を記録するか。始めたときに決め、対局中に設定が変わっても変えない
     * （記録しない設定でも、残した対局の続きは始められる）
     */
    records: boolean;
    searchLimits: EngineSearchLimits;
    engineThreads: EngineThreadSettings;
    clocksRef: { readonly current: TickState };
    restoreClocks: (left: PlayRecord["clocks"]) => void;
    /** 記録したときの対局者・時間・AI の設定に戻す */
    applySettings: (record: PlayRecord) => void;
    importTree: (tree: KifuTree) => void;
}

/**
 * 対局画面の 1 局を記録し、記録した対局を続きから始められるようにする。
 */
export function usePlayRecording({
    saves,
    records,
    enabled,
    phase,
    tree,
    moves,
    startPly,
    startSfen,
    gameResult,
    sides,
    players,
    nnue,
    timeSettings,
    searchLimits,
    engineThreads,
    clocksRef,
    hintCount,
    restoreClocks,
    applySettings,
    importTree,
}: PlayRecorder & {
    enabled: boolean;
    phase: PlayPhase;
    tree: KifuTree;
    moves: string[];
    startPly: number;
    startSfen: string;
    gameResult: GameResult | null;
    sides: Record<Player, SideSetting>;
    players: () => Record<Player, string>;
    nnue: Record<Player, NnueSelection>;
    timeSettings: ClockSettings;
    hintCount: number;
}) {
    const [match, setMatch] = useState<{ id: string; startedAt: number } | null>(null);
    const recording = enabled && saves !== undefined && match !== null;
    const inProgress = phase === "playing" || phase === "paused";

    const report = useEffectEvent(() => {
        if (!saves || !match) return;
        if (moves.length <= startPly && !gameResult) {
            saves.onDiscard(match.id);
            return;
        }
        const left = (side: Player) => {
            const { mainMs, byoyomiMs } = clocksRef.current[side];
            return { mainMs, byoyomiMs };
        };
        saves.onChange({
            ...match,
            startSfen,
            moves: recordMoves(tree),
            startPly,
            sides,
            players: players(),
            nnue,
            timeSettings,
            searchLimits,
            engineThreads,
            clocks: { sente: left("sente"), gote: left("gote") },
            hintCount,
            result: gameResult && {
                winner: gameResult.winner,
                reason: gameResult.reason,
                totalMoves: gameResult.totalMoves,
            },
        });
    });

    // 終局後は棋譜を送って見られるので、手順ではなく結果が付いたときだけ記録する。
    const progressKey = inProgress ? `${phase}|${hintCount}|${moves.join(" ")}` : null;
    useEffect(() => {
        if (recording && progressKey !== null) report();
    }, [recording, progressKey]);
    useEffect(() => {
        if (recording && gameResult) report();
    }, [recording, gameResult]);

    // 考えている途中で閉じたときも、そこまでに使った時間を残す。
    const active = recording && inProgress;
    useEffect(() => {
        if (!active) return;
        const save = () => report();
        window.addEventListener("pagehide", save);
        document.addEventListener("visibilitychange", save);
        return () => {
            window.removeEventListener("pagehide", save);
            document.removeEventListener("visibilitychange", save);
        };
    }, [active]);
    // アプリの中で別のページへ移ると、上の 2 つは起きない。
    const reportOnLeave = useEffectEvent(() => {
        if (active) report();
    });
    useEffect(() => () => reportOnLeave(), []);

    const restore = async (record: PlayRecord, ply?: number) => {
        const loaded = await playRecordTree(record);
        applySettings(record);
        importTree(ply === undefined ? loaded : goToPly(loaded, ply));
    };

    return {
        saved: recording && saves?.saved === true && moves.length > startPly,
        resumable: enabled ? (saves?.resumable ?? null) : null,
        autoResume: enabled && saves?.autoResume === true && saves.resumable !== null,
        /** 読み込んだ対局の残り時間を戻し、記録を続ける。戻す前に記録すると、残り時間を初期値で上書きする */
        resume: (record: PlayRecord) => {
            restoreClocks(record.clocks);
            setMatch({ id: record.id, startedAt: record.startedAt });
        },
        begin: () => setMatch(records ? { id: crypto.randomUUID(), startedAt: Date.now() } : null),
        finish: () => setMatch(null),
        /** 指しかけの対局を盤に読み込む。読み込めなければ null */
        load: async (): Promise<PlayRecord | null> => {
            const record = await saves?.onResume();
            if (!saves || !record) return null;
            try {
                await restore(record);
            } catch (error) {
                console.error("指しかけの対局を読み込めませんでした", error);
                saves.onResumeFailed();
                return null;
            }
            return record;
        },
        returnsToFinished: enabled && Boolean(saves?.finished),
        /** 終えた対局を、見ていた局面で盤に読み込む。読み込めなければ null */
        loadFinished: async (): Promise<PlayRecord | null> => {
            const finished = saves?.finished;
            if (!finished) return null;
            const record = finished.onShow();
            try {
                await restore(record, finished.ply);
            } catch (error) {
                console.error("終えた対局を読み込めませんでした", error);
                return null;
            }
            restoreClocks(record.clocks);
            return record;
        },
    };
}
