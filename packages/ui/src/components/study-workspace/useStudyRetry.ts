import {
    applyMoveWithState,
    type KifuTree,
    type Player,
    type PositionState,
} from "@shogi/app-core";
import { useState } from "react";
import type { StudyReviewItem } from "./StudyReviewList";
import {
    isStudyRetryCorrect,
    judgeStudyRetryMove,
    type StudyRetryAttempt,
    type StudyRetryItem,
    type StudyRetrySession,
    studyRetryBest,
    studyRetryItems,
    studyRetrySideItems,
} from "./studyRetry";
import type { StudyPositionResult } from "./studyView";

export interface StudyRetryState {
    side: Player;
    counts: Record<Player, number>;
    index: number;
    total: number;
    solvedCount: number;
    /** いまの問題。全部終えたら null。 */
    item: StudyRetryItem | null;
    /** 問題の局面を開いているか（ほかの局面へ移っている間は false）。 */
    atQuestion: boolean;
    attempt: StudyRetryAttempt | null;
    revealed: boolean;
    best: ReturnType<typeof studyRetryBest>;
    /** 正解した手を指した後の局面。答える前は null。 */
    answeredPosition: PositionState | null;
}

/**
 * 悪手・疑問手の 1 手前から、よりよい手を盤で答え直す練習。問題は始めたときの判定で固定する（解いて
 * いる間に解析が進んでも、問題が入れ替わらないように）。
 */
export function useStudyRetry({
    tree,
    reviewItems,
    results,
    visibleMainLine,
    currentNodeId,
    preferredSide,
    navigateTo,
}: {
    tree: KifuTree;
    reviewItems: readonly StudyReviewItem[];
    results: ReadonlyMap<string, Pick<StudyPositionResult, "result">>;
    visibleMainLine: ReadonlySet<string> | null;
    currentNodeId: string;
    /** 始めるときに選ぶ側（盤の手前の側）。その側に問題が無ければ、反対側から始める。 */
    preferredSide: Player;
    navigateTo: (nodeId: string) => void;
}) {
    const [session, setSession] = useState<StudyRetrySession | null>(null);
    const available = studyRetryItems({ items: reviewItems, tree, results, visibleMainLine });

    const open = (
        items: readonly StudyRetryItem[],
        side: Player,
        index: number,
        solved: readonly string[],
    ): void => {
        setSession({ items, side, index, attempt: null, revealed: false, solved });
        const item = studyRetrySideItems({ items, side }, tree)[index];
        if (item) navigateTo(item.parentId);
    };

    const sideItems = session ? studyRetrySideItems(session, tree) : [];
    const item = (session && sideItems[session.index]) ?? null;
    const atQuestion = item !== null && currentNodeId === item.parentId;
    const attempt = session?.attempt ?? null;
    const correct = isStudyRetryCorrect(attempt);
    const parent = item && tree.nodes.get(item.parentId);
    const applied =
        correct && attempt && parent
            ? applyMoveWithState(parent.positionAfter, attempt.usi, { validateTurn: false })
            : null;

    const state: StudyRetryState | null = session && {
        side: session.side,
        counts: {
            sente: studyRetrySideItems({ ...session, side: "sente" }, tree).length,
            gote: studyRetrySideItems({ ...session, side: "gote" }, tree).length,
        },
        index: session.index,
        total: sideItems.length,
        solvedCount: sideItems.filter(({ nodeId }) => session.solved.includes(nodeId)).length,
        item,
        atQuestion,
        attempt,
        revealed: session.revealed,
        best: item && studyRetryBest(item, results, visibleMainLine),
        answeredPosition: applied?.ok ? applied.next : null,
    };

    return {
        state,
        canStart: available.length > 0,
        start: (): void => {
            const has = (side: Player) => available.some((entry) => entry.side === side);
            const other = preferredSide === "sente" ? "gote" : "sente";
            open(available, has(preferredSide) ? preferredSide : other, 0, []);
        },
        end: (): void => setSession(null),
        selectSide: (side: Player): void => {
            if (session && side !== session.side) open(session.items, side, 0, session.solved);
        },
        restart: (): void => {
            if (!session) return;
            const ids = new Set(sideItems.map(({ nodeId }) => nodeId));
            open(
                session.items,
                session.side,
                0,
                session.solved.filter((id) => !ids.has(id)),
            );
        },
        next: (): void => {
            if (session) open(session.items, session.side, session.index + 1, session.solved);
        },
        returnToQuestion: (): void => {
            if (item) navigateTo(item.parentId);
        },
        reveal: (): void => {
            if (session) setSession({ ...session, attempt: null, revealed: true });
        },
        answer: (usi: string): void => {
            if (!session || !item) return;
            const judged = judgeStudyRetryMove({ item, usi, tree, results, visibleMainLine });
            const counts = isStudyRetryCorrect(judged) && !session.revealed;
            setSession({
                ...session,
                attempt: judged,
                solved:
                    counts && !session.solved.includes(item.nodeId)
                        ? [...session.solved, item.nodeId]
                        : session.solved,
            });
        },
    };
}
