import {
    applyStudyMoveWithState,
    isLegalMove,
    isStudyPassMove,
    type KifuTree,
    type PositionState,
    type StudyAnalysisResult,
    type StudySource,
} from "@shogi/app-core";
import type { StudyLiveSearch } from "./useStudyAnalysis";

/** 読み筋を、`position` から指せる所までにする。全部指せれば同じ配列を返す。 */
export function playableStudyPv(position: PositionState, pv: string[]): string[] {
    let current = position;
    for (const [index, move] of pv.entries()) {
        const applied =
            isStudyPassMove(move) || isLegalMove(current, move)
                ? applyStudyMoveWithState(current, move)
                : null;
        if (!applied?.ok) return pv.slice(0, index);
        current = applied.next;
    }
    return pv;
}

function playableCandidates(
    position: PositionState,
    result: StudyAnalysisResult,
): StudyAnalysisResult {
    const lines = result.candidates.map((candidate) => {
        const pv = playableStudyPv(position, candidate.pv);
        return pv === candidate.pv ? candidate : { ...candidate, pv };
    });
    // 初めから読み筋の無い候補は、値だけの記録として残す。
    const playable = lines.filter(
        ({ pv }, index) => pv.length > 0 || result.candidates[index].pv.length === 0,
    );
    if (playable.length < lines.length) {
        // 1 つも残らないときも、局面の評価値は記録のものなので、読み筋の無い 1 件として残す。
        const candidates = playable.length > 0 ? playable : lines.slice(0, 1);
        return {
            ...result,
            candidates: candidates.map((candidate, index) => ({ ...candidate, rank: index + 1 })),
        };
    }
    return lines.some((line, index) => line !== result.candidates[index])
        ? { ...result, candidates: lines }
        : result;
}

const checkedResults = new WeakMap<
    StudyAnalysisResult,
    { nodeId: string; playable: StudyAnalysisResult }
>();

/**
 * 画面に出す解析結果。その局面で指せない手から始まる候補を外し、途中から指せなくなる読み筋は指せる
 * 所までにする（候補の行・盤の矢印・最善手が、どれもこの結果から決まる）。保存した結果は変えない。
 *
 * ノードの ID は開始局面と手順から決まるので、同じ結果を同じノードで確かめ直すことはない。
 */
export function playableStudyResult(
    tree: KifuTree,
    nodeId: string,
    result: StudyAnalysisResult,
): StudyAnalysisResult {
    const checked = checkedResults.get(result);
    if (checked?.nodeId === nodeId) return checked.playable;
    const node = tree.nodes.get(nodeId);
    if (!node) return result;
    const playable = playableCandidates(node.positionAfter, result);
    checkedResults.set(result, { nodeId, playable });
    return playable;
}

const checkedLives = new WeakMap<StudyLiveSearch, StudyLiveSearch>();

/** 読んでいる途中の候補も、保存した結果と同じ決まりで確かめる。同じ読みには同じ値を返す。 */
export function playableStudyLive(tree: KifuTree, live: StudyLiveSearch): StudyLiveSearch {
    if (!live.preview) return live;
    const checked = checkedLives.get(live);
    if (checked) return checked;
    const preview = playableStudyResult(tree, live.nodeId, live.preview);
    const playable = preview === live.preview ? live : { ...live, preview };
    checkedLives.set(live, playable);
    return playable;
}

const checkedSources = new WeakMap<StudySource, { nodeId: string; playable: StudySource }>();

/** 棋譜に付いていた読み筋も、指せる所までにする。1 手も指せなければ、値だけにする。 */
export function playableStudySource(
    tree: KifuTree,
    nodeId: string,
    source: StudySource,
): StudySource {
    const node = tree.nodes.get(nodeId);
    if (!node || !source.pv) return source;
    const checked = checkedSources.get(source);
    if (checked?.nodeId === nodeId) return checked.playable;
    const pv = playableStudyPv(node.positionAfter, source.pv);
    const playable = pv === source.pv ? source : { ...source, pv: pv.length > 0 ? pv : null };
    checkedSources.set(source, { nodeId, playable });
    return playable;
}
