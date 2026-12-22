import {
    isStudyPassMove,
    judgeStudyDrop,
    type KifuTree,
    type Player,
    type StudyHighlightKind,
    type StudyScore,
    studyChildNodeId,
} from "@shogi/app-core";
import { t } from "@shogi/i18n";
import type { ShogiBoardMark } from "../shogi-board-arrows";
import type { MoveDisplayNotation } from "../shogi-match/moveDisplayNotation";
import type { StudyReviewItem } from "./StudyReviewList";
import { visibleStudyPv } from "./studyPassVisibility";
import {
    type StudyPositionResult,
    studyBestCandidate,
    studyFirstMoveLabel,
    studyMoveArrow,
} from "./studyView";

type ShownResults = ReadonlyMap<string, Pick<StudyPositionResult, "result">>;

/** 解き直す 1 問。悪手・疑問手を指す前の局面で、よりよい手を答える。 */
export interface StudyRetryItem {
    /** 実際に指した手のノードと、その 1 手前（問題の局面）のノード。 */
    nodeId: string;
    parentId: string;
    ply: number;
    side: Player;
    kind: StudyHighlightKind;
}

/**
 * - `best`: 最善手。`good`: 最善手ではないが、落差が疑問手に届かない手。
 * - `unknown`: 記録した候補にも変化にも値が無く、よい手かどうかを言えない手。
 */
export type StudyRetryOutcome = "best" | "good" | StudyHighlightKind | "unknown";

export interface StudyRetryAttempt {
    usi: string;
    outcome: StudyRetryOutcome;
    score: StudyScore | null;
}

export interface StudyRetrySession {
    items: readonly StudyRetryItem[];
    side: Player;
    /** 選んでいる側の問題の、何問目か。問題の数に達したら終わり。 */
    index: number;
    attempt: StudyRetryAttempt | null;
    revealed: boolean;
    /** 答えを見ずに正解した問題のノード。 */
    solved: readonly string[];
}

export const isStudyRetryCorrect = (attempt: StudyRetryAttempt | null): boolean =>
    attempt?.outcome === "best" || attempt?.outcome === "good";

/** 問題の局面の、記録した最善手と読み筋。 */
export function studyRetryBest(
    item: Pick<StudyRetryItem, "parentId">,
    results: ShownResults,
    visibleMainLine: ReadonlySet<string> | null,
): { usi: string; pv: string[]; score: StudyScore | null } | null {
    const result = results.get(item.parentId)?.result;
    const best = result && studyBestCandidate(result);
    if (!best) return null;
    const pv = visibleStudyPv(item.parentId, best.pv, visibleMainLine);
    return pv.length > 0 ? { usi: pv[0], pv, score: best.score } : null;
}

/** 見直す手のうち、答え（指した手と違う最善手）が分かっているものを問題にする。 */
export function studyRetryItems({
    items,
    tree,
    results,
    visibleMainLine,
}: {
    items: readonly StudyReviewItem[];
    tree: KifuTree;
    results: ShownResults;
    visibleMainLine: ReadonlySet<string> | null;
}): StudyRetryItem[] {
    return items.flatMap(({ nodeId, ply, mover, kind }) => {
        const node = tree.nodes.get(nodeId);
        if (!node || node.parentId === null || mover === null || kind === null) return [];
        const item = { nodeId, parentId: node.parentId, ply, side: mover, kind };
        const best = studyRetryBest(item, results, visibleMainLine);
        // パスは盤で答えられない。
        if (!best || best.usi === node.usiMove || isStudyPassMove(best.usi)) return [];
        return [item];
    });
}

/** 盤で答えた手を、解析済みの値で判定する（新しく読まない）。 */
export function judgeStudyRetryMove({
    item,
    usi,
    tree,
    results,
    visibleMainLine,
}: {
    item: StudyRetryItem;
    usi: string;
    tree: KifuTree;
    results: ShownResults;
    visibleMainLine: ReadonlySet<string> | null;
}): StudyRetryAttempt {
    const best = studyRetryBest(item, results, visibleMainLine);
    if (usi === best?.usi) return { usi, outcome: "best", score: best.score };
    const childResult = results.get(studyChildNodeId(item.parentId, usi))?.result;
    const childScore = (childResult && studyBestCandidate(childResult)?.score) ?? null;
    if (usi === tree.nodes.get(item.nodeId)?.usiMove) {
        return { usi, outcome: item.kind, score: childScore };
    }
    const kindOf = (score: StudyScore): StudyHighlightKind | null =>
        best?.score ? judgeStudyDrop(item.side, best.score, score).kind : null;
    const candidates = results.get(item.parentId)?.result.candidates ?? [];
    // 同じ読みの中で比べた候補の値を、別に読んだ局面の値より優先する。
    const score = candidates.find(({ pv }) => pv[0] === usi)?.score ?? childScore;
    if (score && best?.score) return { usi, outcome: kindOf(score) ?? "good", score };
    // 候補に無い手は、記録した最後の候補よりよくはない。その候補が既に悪ければ、値が無くても悪いと言える。
    const last = candidates.reduce<(typeof candidates)[number] | null>(
        (worst, candidate) => (!worst || candidate.rank > worst.rank ? candidate : worst),
        null,
    );
    const lastKind = last?.score && last.rank > 1 ? kindOf(last.score) : null;
    return { usi, outcome: lastKind ?? "unknown", score: null };
}

export const studyRetryLabel = (
    tree: KifuTree,
    item: Pick<StudyRetryItem, "parentId">,
    usi: string,
    notation: MoveDisplayNotation,
): string => {
    const parent = tree.nodes.get(item.parentId);
    return (parent && studyFirstMoveLabel(parent, [usi], notation)) ?? usi;
};

/** 選んでいる側の問題。途中で消された変化の問題は飛ばす。 */
export const studyRetrySideItems = (
    { items, side }: Pick<StudyRetrySession, "items" | "side">,
    tree: KifuTree,
): StudyRetryItem[] => items.filter((item) => item.side === side && tree.nodes.has(item.nodeId));

/** 問題の盤に重ねる印。実際に指した手を薄い矢印で、外れた答えに判定の印を、開いた答えに緑の矢印を出す。 */
export function studyRetryMarks(
    {
        item,
        attempt,
        revealed,
        best,
    }: {
        item: StudyRetryItem | null;
        attempt: StudyRetryAttempt | null;
        revealed: boolean;
        best: { usi: string } | null;
    },
    tree: KifuTree,
): ShogiBoardMark[] {
    const played = item && tree.nodes.get(item.nodeId)?.usiMove;
    // 正解した後の盤は手を進めているので、問題の局面の矢印は重ねない。
    if (!item || !played || isStudyRetryCorrect(attempt)) return [];
    const answer = revealed && best ? studyMoveArrow(best.usi, item.side, "review") : null;
    const playedArrow = studyMoveArrow(played, item.side, "faint");
    const tried =
        attempt && attempt.usi !== played
            ? studyMoveArrow(attempt.usi, item.side, "secondary")
            : null;
    const verdict =
        attempt?.outcome === "blunder" || attempt?.outcome === "dubious" ? attempt.outcome : null;
    return [
        ...(playedArrow ? [{ ...playedArrow, label: t("study.retry.playedLabel") }] : []),
        ...(tried ? [tried] : []),
        ...(answer ? [answer] : []),
        ...(attempt && verdict ? [{ square: attempt.usi.slice(2, 4), verdict }] : []),
    ];
}
