import {
    isStudyPassMove,
    type KifuTree,
    type Player,
    type StudyHighlightKind,
    type StudyScore,
} from "@shogi/app-core";
import { t } from "@shogi/i18n";
import type { ShogiBoardArrow } from "../shogi-board-arrows";
import type { MoveDisplayNotation } from "../shogi-match/moveDisplayNotation";
import type { StudyReviewItem } from "./StudyReviewList";
import { visibleStudyPv } from "./studyPassVisibility";
import {
    type StudyPositionResult,
    studyBestCandidate,
    studyFirstMoveLabel,
    studyMoveArrow,
    studyMoveLabel,
} from "./studyView";

/** 指した手の判定と、1 手前の局面の最善手。 */
export interface StudyMoveVerdict {
    /** 最善手（best）は、1 手前の局面の最善手をそのまま指したとき。どれでもなければ null。 */
    kind: StudyHighlightKind | "best" | null;
    /** 指した手の表記と、指した後の局面の評価値。 */
    moveLabel: string;
    score: StudyScore | null;
    /** 指した手の代わりの最善手。同じ手を指していれば null。 */
    best: {
        /** 最善手を指す局面（1 手前）のノード。 */
        nodeId: string;
        label: string | null;
        usi: string;
        pv: string[];
        score: StudyScore | null;
        /** 盤に示す矢印。盤に描けない手（パスなど）は null。 */
        arrow: ShogiBoardArrow | null;
    } | null;
}

/** この局面へ来た手の判定。この局面か 1 手前の局面が未解析なら null。 */
export function studyMoveVerdict({
    tree,
    nodeId,
    results,
    highlightKinds,
    visibleMainLine,
    notation,
}: {
    tree: KifuTree;
    nodeId: string;
    results: ReadonlyMap<string, Pick<StudyPositionResult, "result">>;
    highlightKinds: ReadonlyMap<string, StudyHighlightKind>;
    visibleMainLine: ReadonlySet<string> | null;
    notation?: MoveDisplayNotation;
}): StudyMoveVerdict | null {
    const node = tree.nodes.get(nodeId);
    const parent = node?.parentId ? tree.nodes.get(node.parentId) : undefined;
    if (!node || !parent || node.usiMove === null) return null;
    // 最初のパスの前後は規則が違う局面として解析するので、値も最善手も比べない（悪手の判定も付かない）。
    if (isStudyPassMove(node.usiMove) && !highlightKinds.has(nodeId)) return null;
    const own = results.get(nodeId);
    const before = results.get(parent.id);
    const ownBest = own && studyBestCandidate(own.result);
    const parentBest = before && studyBestCandidate(before.result);
    if (!ownBest || !parentBest) return null;
    const pv = visibleStudyPv(parent.id, parentBest.pv, visibleMainLine);
    const usi: string | undefined = pv[0];
    const playedBest = usi === node.usiMove;
    const arrow = usi ? studyMoveArrow(usi, parent.positionAfter.turn, "review") : null;
    const kind = highlightKinds.get(nodeId) ?? (playedBest ? "best" : null);
    // 読み筋の無い記録からは最善手が分からないので、悪手・疑問手でなければ言えることが無い。
    if (kind === null && usi === undefined) return null;
    return {
        kind,
        moveLabel: studyMoveLabel(tree, nodeId, notation),
        score: ownBest.score,
        best:
            playedBest || usi === undefined
                ? null
                : {
                      nodeId: parent.id,
                      label: studyFirstMoveLabel(parent, pv, notation),
                      usi,
                      pv,
                      score: parentBest.score,
                      arrow: arrow && { ...arrow, label: t("study.playedVerdict.bestLabel") },
                  },
    };
}

export type StudyVerdictCounts = Record<Player, Record<StudyHighlightKind, number>>;

/** 見直す手を、指した側と判定ごとに数える。 */
export function countStudyVerdicts(items: readonly StudyReviewItem[]): StudyVerdictCounts {
    const counts: StudyVerdictCounts = {
        sente: { blunder: 0, dubious: 0 },
        gote: { blunder: 0, dubious: 0 },
    };
    for (const { mover, kind } of items) if (mover && kind) counts[mover][kind] += 1;
    return counts;
}

/** いまの手数より先の、その側のその判定の手。先に無ければ最初の手へ戻る。 */
export function nextStudyVerdictItem(
    items: readonly StudyReviewItem[],
    mover: Player,
    kind: StudyHighlightKind,
    currentPly: number,
): StudyReviewItem | undefined {
    const matching = items.filter((item) => item.mover === mover && item.kind === kind);
    return matching.find((item) => item.ply > currentPly) ?? matching[0];
}
