import type { GameResult, KifuTree, NnueSelection, Player } from "@shogi/app-core";
import { getCurrentNode } from "@shogi/app-core";
import { useEffect, useEffectEvent, useState } from "react";
import { type PlayRecord, type PlayRecordMove, playRecordTree } from "../../../record/playRecord";
import type { PlayPhase } from "../ShogiMatchContext";
import type { EngineSearchLimits, SideSetting } from "../types";
import type { ClockSettings, TickState } from "./useClockManager";

/** 対局の記録を残す口（残す場所と数は、画面を置く側が決める）。 */
export interface PlaySaves {
    /** いまの対局を残せているか。残せないとき（保存領域が無い・いっぱい）は false */
    saved: boolean;
    /** 続きから指せる、指しかけの対局 */
    resumable: PlayRecord | null;
    /** 開いたら、すぐ `resumable` の続きを始めるか */
    autoResume?: boolean;
    /** 1 手ごと・一時停止・終局・画面を離れるときに、いまの記録を渡す */
    onChange: (record: PlayRecord) => void;
    /** 続きを始める直前に呼ぶ。別のタブがその対局を開いているなどで始められなければ null を返す */
    onResume: () => Promise<PlayRecord | null>;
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
    /** 渡されなければ記録しない */
    saves: PlaySaves | undefined;
    searchLimits: EngineSearchLimits;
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
        if (!saves || !match || moves.length <= startPly) return;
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

    return {
        saved: recording && saves.saved && moves.length > startPly,
        resumable: enabled ? (saves?.resumable ?? null) : null,
        autoResume: enabled && saves?.autoResume === true && saves.resumable !== null,
        restoreClocks,
        begin: () => setMatch({ id: crypto.randomUUID(), startedAt: Date.now() }),
        finish: () => setMatch(null),
        /** 指しかけの対局を盤に読み込む。読み込めなければ null */
        load: async (): Promise<PlayRecord | null> => {
            const record = await saves?.onResume();
            if (!record) return null;
            try {
                const loaded = await playRecordTree(record);
                applySettings(record);
                importTree(loaded);
            } catch (error) {
                console.error("指しかけの対局を読み込めませんでした", error);
                return null;
            }
            setMatch({ id: record.id, startedAt: record.startedAt });
            return record;
        },
    };
}
