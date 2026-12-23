import {
    applyMoveWithState,
    type KifuTree,
    type Player,
    type PositionState,
    type StudyScore,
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
import { studyBestCandidate } from "./studyView";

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
    /** 実際に指した手の評価値。 */
    playedScore: StudyScore | null;
    /** 正解した手を指した後の局面。答える前は null。 */
    answeredPosition: PositionState | null;
}

/** 悪手・疑問手の 1 手前から、よりよい手を盤で答え直す練習。問題と採点は、始めたときの記録で固定する。 */
export function useStudyRetry({
    tree,
    reviewItems,
    results,
    visibleMainLine,
    currentNodeId,
    preferredSide,
    navigateTo,
    clearSelection,
}: {
    tree: KifuTree;
    /** 保存済みの結果から作った、見直す手の一覧。 */
    reviewItems: readonly StudyReviewItem[];
    /** 保存済みの解析結果（読んでいる途中の値は入れない）。 */
    results: StudyResults;
    visibleMainLine: ReadonlySet<string> | null;
    currentNodeId: string;
    /** 始めるときに選ぶ側（盤の手前の側）。その側に問題が無ければ、反対側から始める。 */
    preferredSide: Player;
    navigateTo: (nodeId: string) => void;
    /** 盤で選んでいる駒と、成るかどうかの選択を取り消す。 */
    clearSelection: () => void;
}) {
    const [session, setSession] = useState<StudyRetrySession | null>(null);
    const available = studyRetryItems({ items: reviewItems, tree, results, visibleMainLine });

    const open = (
        next: Pick<StudyRetrySession, "items" | "side" | "index" | "solved" | "results">,
    ): void => {
        // 選びかけの成り・不成を残すと、解き直しを抜けた後の確定がノートへの追加になる。
        clearSelection();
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
    const played = item && session?.results.get(item.nodeId);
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
        playedScore: (played && studyBestCandidate(played.result)?.score) ?? null,
        answeredPosition: applied?.ok ? applied.next : null,
    };

    return {
        state,
        canStart: available.length > 0,
        start: (): void => {
            if (available.length === 0) return;
            const has = (side: Player) => available.some((entry) => entry.side === side);
            const other = preferredSide === "sente" ? "gote" : "sente";
            open({
                items: available,
                side: has(preferredSide) ? preferredSide : other,
                index: 0,
                solved: [],
                results,
            });
        },
        end: (): void => {
            clearSelection();
            setSession(null);
        },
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
            clearSelection();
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
            // 合法手を調べている間に終えた・別の問題へ進んだときは、前の問題の答えとして捨てる。
            setSession((latest) => {
                if (
                    latest?.items !== session.items ||
                    latest.side !== session.side ||
                    latest.index !== session.index ||
                    // 続けて指した手の合法手が同時に届いても、正解した後の手では採点し直さない。
                    isStudyRetryCorrect(latest.attempt)
                ) {
                    return latest;
                }
                const counts =
                    isStudyRetryCorrect(judged) &&
                    !latest.revealed &&
                    !latest.solved.includes(item.nodeId);
                return {
                    ...latest,
                    attempt: judged,
                    solved: counts ? [...latest.solved, item.nodeId] : latest.solved,
                };
            });
        },
    };
}
