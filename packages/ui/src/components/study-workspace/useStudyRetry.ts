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
    type StudyResults,
    type StudyRetryAttempt,
    type StudyRetryItem,
    type StudyRetrySession,
    studyRetryBest,
    studyRetryItems,
    studyRetrySideItems,
} from "./studyRetry";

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

/** 悪手・疑問手の 1 手前から、よりよい手を盤で答え直す練習。問題と採点は、始めたときの記録で固定する。 */
export function useStudyRetry({
    tree,
    buildReviewItems,
    results,
    visibleMainLine,
    currentNodeId,
    preferredSide,
    navigateTo,
}: {
    tree: KifuTree;
    /** 保存済みの結果から、見直す手を並べる。 */
    buildReviewItems: () => readonly StudyReviewItem[];
    /** 保存済みの解析結果（読んでいる途中の値は入れない）。 */
    results: StudyResults;
    visibleMainLine: ReadonlySet<string> | null;
    currentNodeId: string;
    /** 始めるときに選ぶ側（盤の手前の側）。その側に問題が無ければ、反対側から始める。 */
    preferredSide: Player;
    navigateTo: (nodeId: string) => void;
}) {
    const [session, setSession] = useState<StudyRetrySession | null>(null);

    const open = (
        next: Pick<StudyRetrySession, "items" | "side" | "index" | "solved" | "results">,
    ): void => {
        setSession({ ...next, attempt: null, revealed: false });
        const item = studyRetrySideItems(next, tree)[next.index];
        if (item) navigateTo(item.parentId);
    };
    /** その側の 1 問目から始める。前に解いた記録は数え直す。 */
    const openSide = (from: StudyRetrySession, side: Player): void => {
        const ids = new Set(studyRetrySideItems({ ...from, side }, tree).map((i) => i.nodeId));
        open({ ...from, side, index: 0, solved: from.solved.filter((id) => !ids.has(id)) });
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
        best: item && studyRetryBest(item, session.results, visibleMainLine),
        answeredPosition: applied?.ok ? applied.next : null,
    };

    return {
        state,
        start: (): void => {
            const items = studyRetryItems({
                items: buildReviewItems(),
                tree,
                results,
                visibleMainLine,
            });
            if (items.length === 0) return;
            const has = (side: Player) => items.some((entry) => entry.side === side);
            const other = preferredSide === "sente" ? "gote" : "sente";
            open({
                items,
                side: has(preferredSide) ? preferredSide : other,
                index: 0,
                solved: [],
                results,
            });
        },
        end: (): void => setSession(null),
        selectSide: (side: Player): void => {
            if (session && side !== session.side) openSide(session, side);
        },
        restart: (): void => {
            if (session) openSide(session, session.side);
        },
        next: (): void => {
            if (session) open({ ...session, index: session.index + 1 });
        },
        returnToQuestion: (): void => {
            if (item) navigateTo(item.parentId);
        },
        reveal: (): void => {
            if (session) setSession({ ...session, attempt: null, revealed: true });
        },
        answer: (usi: string): void => {
            if (!session || !item) return;
            const judged = judgeStudyRetryMove({
                item,
                usi,
                tree,
                results: session.results,
                visibleMainLine,
            });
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
