/**
 * 研究ノートの画面が使う純粋関数（表示用の整形と、文書からの導出）。
 *
 * 画面は保存用の文書（`StudyDocument`）を唯一の元データにする。盤面・棋譜の表示に使う
 * `KifuTree` は文書から毎回作り直し、実行時のノード ID は保存用の `nodeId` と同じになる
 * （`studyDocumentToKifuTree` が復元したノードにそのまま `nodeId` を使うため）。
 */

import {
    compareStudyAnalysisPriority,
    isStudyResultUnset,
    type KifuNode,
    type KifuTree,
    legacyStudyMode,
    type PieceType,
    type Player,
    parseSelfplayEvent,
    parseSelfplayOptionsDiff,
    parseSelfplaySearchSettings,
    parseSelfplayTimeControl,
    parseStudySfen,
    SELFPLAY_END_REASON_LABELS,
    type SelfplayClock,
    type SelfplayEndReason,
    type SelfplaySearchSetting,
    type Square,
    type StudyAnalysisResult,
    type StudyCandidate,
    type StudyDocument,
    type StudyHighlight,
    type StudyLayer,
    type StudyLayerRef,
    type StudyOpening,
    type StudyPreview,
    type StudyScore,
    selfplayTerminationReason,
    studyAiKey,
    studyDocumentToKifuTree,
    studyLegacyRequest,
    studyResultToKifuEvals,
    studyScoreToKifuEval,
} from "@shogi/app-core";
import { type SimpleMessageId, t } from "@shogi/i18n";
import {
    convertPvToDisplay,
    formatRecordMove,
    type MoveDisplayNotation,
    parseToSquare,
    pvMoveText,
} from "../../notation/moveDisplay";
import { translateSavedGameEndReason } from "../online-game-view/gameResultText";
import { resolveRshogiVenue } from "../rshogi-csa-venue";
import type { ShogiBoardArrow, ShogiBoardArrowEmphasis } from "../shogi-board-arrows";
import { type EvalHistory, formatEval } from "../shogi-match/utils/kifFormat";
import { playableStudyResult } from "./studyPlayable";

/** どのレイヤーにも無い ID。「レイヤーの結果だけを評価値にする（対局時の評価値は載せない）」指定に使う。 */
const STUDY_NO_LAYER_ID = "none";

/** 盤面を復元した棋譜ツリー（評価値・コメントは載せていない）と、復元できなかった枝の数。 */
export interface StudyStructureTree {
    tree: KifuTree;
    /** 開始局面から再生できず、表示できなかった枝の数。 */
    unrestoredCount: number;
}

/**
 * 文書のツリーの形（どの手がどの手の先にあるか）を表す文字列。
 * これが同じなら盤面の復元結果も同じなので、復元をやり直さなくてよい。
 */
export function studyStructureKey(doc: StudyDocument): string {
    return `${doc.startSfen}\n${studyStructureOf(doc.tree)}`;
}

const structureCache = new WeakMap<StudyDocument["tree"]["nodes"], string>();

function studyStructureOf(tree: StudyDocument["tree"]): string {
    const cached = structureCache.get(tree.nodes);
    if (cached !== undefined) return cached;
    const parts: string[] = [tree.rootId];
    for (const [nodeId, node] of Object.entries(tree.nodes)) {
        parts.push(`${nodeId}:${node.children.join(",")}`);
    }
    const key = parts.join("|");
    structureCache.set(tree.nodes, key);
    return key;
}

/**
 * 文書から、盤面を復元した棋譜ツリーを作る（重い。ツリーの形が変わったときだけ呼ぶ）。
 * 評価値は載せない（`applyStudyLayerToTree` で重ねる）。
 */
export function buildStudyStructureTree(doc: StudyDocument): StudyStructureTree {
    const restored = studyDocumentToKifuTree(doc, { layerId: STUDY_NO_LAYER_ID });
    return { tree: restored.tree, unrestoredCount: restored.errors.length };
}

export function applyStudyLayerToTree(
    structure: KifuTree,
    doc: StudyDocument,
    displayLayerId: string | null,
): KifuTree {
    const picked = studyDisplayResults(doc, displayLayerId, structure);
    if (picked.size === 0) return structure;
    const nodes = new Map(structure.nodes);
    for (const [nodeId, { result }] of picked) {
        const node = nodes.get(nodeId);
        if (!node) continue;
        const evals = studyResultToKifuEvals(result);
        if (!evals.eval) continue;
        nodes.set(nodeId, {
            ...node,
            eval: evals.eval,
            ...(evals.multiPvEvals ? { multiPvEvals: evals.multiPvEvals } : {}),
        });
    }
    return { ...structure, nodes };
}

/**
 * 文書から画面用の棋譜ツリーを作る（構造の復元 + 表示中のレイヤーの評価値）。
 * 画面では構造を使い回すので、これはテストと単発の用途向け。
 */
export function buildStudyViewTree(
    doc: StudyDocument,
    displayLayerId: string | null,
): StudyStructureTree {
    const structure = buildStudyStructureTree(doc);
    return {
        tree: applyStudyLayerToTree(structure.tree, doc, displayLayerId),
        unrestoredCount: structure.unrestoredCount,
    };
}

/** 対局時の評価値（`source`）による、手順の評価値の列（解析前の評価値グラフ用）。 */
export function studyLineSourceEvalHistory(
    doc: StudyDocument,
    tree: KifuTree,
    line: readonly string[],
): EvalHistory[] {
    return line.map((nodeId, index) => {
        const node = tree.nodes.get(nodeId);
        const mover = node ? studyNodeMover(tree, node) : null;
        const stored = Object.hasOwn(doc.tree.nodes, nodeId) ? doc.tree.nodes[nodeId] : undefined;
        const evalData = studyScoreToKifuEval(stored?.source?.score ?? null);
        return {
            ply: index,
            ...(mover ? { mover } : {}),
            evalCp: evalData?.scoreCp ?? null,
            evalMate: evalData?.scoreMate ?? null,
        };
    });
}

/** 評価値を画面の表記にする（例: `+120`、`☖詰み5手`）。欠測は空文字。 */
export function formatStudyScore(score: StudyScore | null | undefined): string {
    if (!score) return "";
    if (score.kind === "cp") return formatEval(score.value);
    if (score.plies !== null && !Number.isInteger(score.plies)) return "";
    return t("match.kifuEval.mateScore", {
        winner: score.winner,
        plies: score.plies === null ? "none" : String(score.plies),
    });
}

/** 評価値がどちらに傾いているか（色分け用。色だけに頼らず、数値と符号も必ず出す）。 */
export function studyScoreSide(score: StudyScore | null | undefined): Player | null {
    if (!score) return null;
    if (score.kind === "mate") return score.winner;
    if (score.value > 0) return "sente";
    if (score.value < 0) return "gote";
    return null;
}

/** ノードの手を指した側。ルートは null。 */
function studyNodeMover(tree: KifuTree, node: KifuNode): Player | null {
    if (node.parentId === null) return null;
    const parent = tree.nodes.get(node.parentId);
    if (!parent) return null;
    return parent.positionAfter.turn;
}

// 評価値だけが更新されても、棋譜・グラフ・振り返りで「右」「引」などの
// 判定に同じ盤を何度も走査しない。盤を手放せば表記も回収できる。
const moveLabels = new WeakMap<
    KifuNode["boardBefore"],
    {
        notation: MoveDisplayNotation;
        move: string;
        turn: Player;
        prevTo: Square | undefined;
        label: string;
    }
>();

/** ノードの手の表記（例: `☗7六歩(77)`）。ルートは「開始局面」。 */
export function studyMoveLabel(
    tree: KifuTree,
    nodeId: string,
    notation: MoveDisplayNotation = "japanese",
): string {
    const node = tree.nodes.get(nodeId);
    if (!node || node.usiMove === null || node.parentId === null)
        return t("study.position.startLabel");
    const parent = tree.nodes.get(node.parentId);
    if (!parent) return "";
    const prevTo: Square | undefined = parent.usiMove ? parseToSquare(parent.usiMove) : undefined;
    const turn = parent.positionAfter.turn;
    const { boardBefore, usiMove: move } = node;
    const cached = moveLabels.get(boardBefore);
    if (
        cached?.notation === notation &&
        cached.move === move &&
        cached.turn === turn &&
        cached.prevTo === prevTo
    ) {
        return cached.label;
    }
    const label = formatRecordMove(notation, move, turn, boardBefore, prevTo);
    moveLabels.set(boardBefore, { notation, move, turn, prevTo, label });
    return label;
}

/** ルートからノードまでの ID の列（ルートを含む）。ノードが無ければルートだけ。 */
export function studyPathTo(tree: KifuTree, nodeId: string): string[] {
    const path: string[] = [];
    let cursor: string | null = tree.nodes.has(nodeId) ? nodeId : tree.rootId;
    while (cursor !== null) {
        const node = tree.nodes.get(cursor);
        if (!node) break;
        path.push(cursor);
        cursor = node.parentId;
    }
    return path.reverse();
}

/**
 * 画面に出す 1 本の手順（ルートから末端まで）を決める。
 *
 * いま見ているノードを必ず通る。前に見ていた手順（`previous`）がそのノードを通っていれば、
 * その先も同じ手順を保つ（手を戻しても、見ていた変化の続きが消えないように）。
 * それ以外は、先頭の子（本譜）をたどって末端まで伸ばす。
 */
export function resolveStudyLine(
    tree: KifuTree,
    currentNodeId: string,
    previous: readonly string[] = [],
): string[] {
    const path = studyPathTo(tree, currentNodeId);
    const line = [...path];
    const currentIndex = path.length - 1;
    // 前の手順が同じ経路を通っていれば、その続きを使う。
    const sharesPath =
        previous.length > currentIndex && path.every((nodeId, index) => previous[index] === nodeId);
    if (sharesPath) {
        for (let index = currentIndex + 1; index < previous.length; index++) {
            const parent = tree.nodes.get(line[line.length - 1]);
            if (!parent?.children.includes(previous[index])) break;
            line.push(previous[index]);
        }
    }
    for (;;) {
        const tail = tree.nodes.get(line[line.length - 1]);
        const next = tail?.children[0];
        if (next === undefined || !tree.nodes.has(next)) break;
        line.push(next);
    }
    return line;
}

/** 対局の本譜（開始局面から先頭の子をたどった手順）にあるノードの ID。 */
export function studyMainLineIds(tree: StudyDocument["tree"]): Set<string> {
    const ids = new Set<string>();
    let cursor: string | undefined = tree.rootId;
    while (cursor !== undefined && !ids.has(cursor)) {
        const node: StudyDocument["tree"]["nodes"][string] = tree.nodes[cursor];
        if (!node) break;
        ids.add(cursor);
        cursor = node.children[0];
    }
    return ids;
}

/**
 * いま見ている手を消すときの対象（消える手順の、最初の手のノード）。
 *
 * 変化を見ているときは、ルートへさかのぼって直近の分岐点から先（変化の全体）。本譜を見ているときは、
 * 見ている手から先。開始局面は消せないので null。
 */
export function studyDeletableBranchHead(
    tree: StudyDocument["tree"],
    nodeId: string,
    mainLine: ReadonlySet<string> = studyMainLineIds(tree),
): string | null {
    let id = nodeId;
    while (true) {
        const parentId = tree.nodes[id]?.parentId;
        if (parentId == null) return null;
        const parent = tree.nodes[parentId];
        if (!parent) return null;
        if (parent.children.length > 1 || mainLine.has(id) || mainLine.has(parentId)) return id;
        id = parentId;
    }
}

/** ノードとその配下にある局面の数。 */
export function studySubtreeSize(tree: KifuTree, nodeId: string): number {
    let count = 0;
    const stack = [nodeId];
    while (stack.length > 0) {
        const node = tree.nodes.get(stack.pop() as string);
        if (!node) continue;
        count++;
        for (const childId of node.children) stack.push(childId);
    }
    return count;
}

/** 読み筋の最初の手の表記（その局面から指す手。例: `☗7六歩(77)`）。読み筋が無ければ null。 */
export function studyFirstMoveLabel(
    node: KifuNode,
    pv: readonly string[],
    notation: MoveDisplayNotation = "japanese",
): string | null {
    const move = pv[0];
    if (move === undefined) return null;
    const prevTo: Square | undefined = node.usiMove ? parseToSquare(node.usiMove) : undefined;
    return formatRecordMove(
        notation,
        move,
        node.positionAfter.turn,
        node.positionAfter.board,
        prevTo,
    );
}

/** 続けて並べる手の表記。先後の印と手の間の空白で行を折り返さない。 */
export const unbrokenMoveText = (move: { displayText: string }): string =>
    move.displayText.replace(" ", "\u00a0");

/** 全角に換算した字数。半角の表記（R-38 など）は、全角の約 6 割の幅で入る。 */
export const fullWidthCount = (text: string): number =>
    [...text].reduce((sum, char) => sum + (char <= "~" ? 0.6 : 1), 0);

/** 1 手を盤の矢印にする。パス・読めない手・移動元と移動先が同じ手は描けないので null。 */
export function studyMoveArrow(
    usi: string,
    side: Player,
    emphasis: ShogiBoardArrowEmphasis,
): ShogiBoardArrow | null {
    const drop = /^([PLNSGBR])\*([1-9][a-i])$/.exec(usi);
    if (drop) return { from: null, to: drop[2], side, emphasis, dropPiece: drop[1] as PieceType };
    const board = /^([1-9][a-i])([1-9][a-i])\+?$/.exec(usi);
    return board && board[1] !== board[2] ? { from: board[1], to: board[2], side, emphasis } : null;
}

/** 第一候補との差がこれ以上の候補は、矢印をさらに細く薄くする。 */
const FAR_CANDIDATE_GAP_CP = 300;

function candidateEmphasis(
    best: StudyScore | null,
    score: StudyScore | null,
): "secondary" | "faint" {
    if (best?.kind === "cp" && score?.kind === "cp") {
        return Math.abs(score.value - best.value) >= FAR_CANDIDATE_GAP_CP ? "faint" : "secondary";
    }
    // 詰みと評価値、勝つ側の違う詰みは、大きく離れた候補とみなす。
    const sameMate =
        best?.kind === "mate" && score?.kind === "mate" && best.winner === score.winner;
    return best && score && !sameMate ? "faint" : "secondary";
}

export type StudyBoardArrowKind = "verdict" | "candidates";

/**
 * 盤に出す矢印の種類。「指すべきだった手」と「次に指す手」を一緒に出すと、どちらの手番の話か分からなく
 * なるので、1 種類だけにする。悪手・疑問手の局面では指すべきだった手を出し、利用者が解析を入れて次の手を
 * 調べている間だけ候補手に替える（候補手の矢印を出さない設定なら替えない）。
 * 読みの進み具合では決めない（読み始めと結果が届くたびに矢印が入れ替わってしまう）。
 * 印と矢印の設定の片方を切っただけで、別の意味の矢印に入れ替わらないようにする。
 */
export function studyBoardArrowKind({
    isMistake,
    following,
    showsCandidates,
    showsMarks,
}: {
    /** 悪手・疑問手を指した局面か。 */
    isMistake: boolean;
    /** 「解析」を入れて、次の手を読んでいるか。 */
    following: boolean;
    /** 候補手の矢印を出す設定か。 */
    showsCandidates: boolean;
    /** 悪手・疑問手の印を出す設定か。 */
    showsMarks: boolean;
}): StudyBoardArrowKind | null {
    if (isMistake && !(following && showsCandidates)) {
        return showsCandidates || showsMarks ? "verdict" : null;
    }
    return showsCandidates ? "candidates" : null;
}

/**
 * 候補の上から `count` 個について、最初の手 (`usi`) を盤の矢印にする。描けない手は飛ばす。
 * 第一候補（順位が 1）には次の手だと分かる言葉を、ほかには候補の欄と同じ順位と評価値を札に付ける。
 * 前の深さのまま残っている候補は、値を比べられないので札を付けない。
 */
export function studyCandidateArrowPlan(
    node: KifuNode,
    candidates: readonly StudyCandidate[],
    count: number,
): Array<{ usi: string; arrow: ShogiBoardArrow }> {
    const side = node.positionAfter.turn;
    const top = candidates.find((candidate) => candidate.rank === 1) ?? candidates[0];
    const best = top?.score ?? null;
    const drawable = candidates.slice(0, count).flatMap((candidate, index) => {
        const usi: string | undefined = candidate.pv[0];
        const emphasis = index === 0 ? "primary" : candidateEmphasis(best, candidate.score);
        const arrow = usi ? studyMoveArrow(usi, side, emphasis) : null;
        return arrow ? [{ candidate, usi, arrow }] : [];
    });
    // 成と不成、同じマスへの別の駒打ちは絵が重なって読めないので、上の候補だけを描く。
    const plan = drawable.filter(
        ({ arrow }, index) =>
            !drawable
                .slice(0, index)
                .some((above) => above.arrow.from === arrow.from && above.arrow.to === arrow.to),
    );
    return plan.map(({ candidate, usi, arrow }) => {
        if (candidate === top) {
            return { usi, arrow: { ...arrow, label: t("study.boardArrow.nextLabel", { side }) } };
        }
        if (candidate.depth < top.depth || candidate.score?.kind !== "cp") return { usi, arrow };
        const label = t("study.boardArrow.rankLabel", {
            rank: String(candidate.rank),
            score: formatStudyScore(candidate.score),
        });
        return { usi, arrow: { ...arrow, label } };
    });
}

/** 手順の評価値の列（評価値グラフ用）。添字 0 が開始局面。 */
export function studyLineEvalHistory(tree: KifuTree, line: readonly string[]): EvalHistory[] {
    return line.map((nodeId, index) => {
        const node = tree.nodes.get(nodeId);
        const mover = node ? studyNodeMover(tree, node) : null;
        const evalData = node?.eval;
        return {
            ply: index,
            ...(mover ? { mover } : {}),
            evalCp: evalData?.scoreCp ?? null,
            evalMate: evalData?.scoreMate ?? null,
        };
    });
}

/** ノードからの変化の長さ（そのノードを含め、先頭の子をたどった手数）。 */
export function studyVariationLength(tree: KifuTree, nodeId: string): number {
    let length = 0;
    let cursor: string | undefined = nodeId;
    while (cursor !== undefined) {
        const node = tree.nodes.get(cursor);
        if (!node) break;
        length++;
        cursor = node.children[0];
    }
    return length;
}

export function isSameStudyAi(a: Pick<StudyLayer, "spec">, b: Pick<StudyLayer, "spec">): boolean {
    return studyAiKey(a) === studyAiKey(b);
}

interface StudyAiGroup {
    layers: StudyLayer[];
    nodeIds: Set<string>;
}

const aiGroupsCache = new WeakMap<StudyDocument, StudyAiGroup[]>();

function studyAiGroups(doc: StudyDocument): StudyAiGroup[] {
    const cached = aiGroupsCache.get(doc);
    if (cached) return cached;
    const groups = new Map<string, StudyAiGroup>();
    for (const layer of doc.layers) {
        const key = studyAiKey(layer);
        const group = groups.get(key) ?? { layers: [], nodeIds: new Set<string>() };
        if (layer.spec.version === 2) group.layers.unshift(layer);
        else group.layers.push(layer);
        for (const id of Object.keys(layer.results)) {
            if (Object.hasOwn(doc.tree.nodes, id)) group.nodeIds.add(id);
        }
        groups.set(key, group);
    }
    const ordered = [...groups.values()];
    aiGroupsCache.set(doc, ordered);
    return ordered;
}

export function studyComparisonLayers(
    doc: StudyDocument,
    displayLayerId: string | null,
    pendingKey = "pending",
) {
    const groups = studyAiGroups(doc);
    const available = groups.filter((group) => group.nodeIds.size > 0);
    if (available.length < 2) return [];
    const primary = groups.find((group) =>
        group.layers.some((layer) => layer.id === displayLayerId),
    );
    return [primary, ...available.filter((group) => group !== primary)].map((group, index) => {
        const layer = group?.layers[0];
        return {
            layer,
            key: layer ? studyAiKey(layer) : pendingKey,
            number: index + 1,
            count: group?.nodeIds.size ?? 0,
        };
    });
}

export function chooseStudyDisplayLayer(
    doc: StudyDocument,
    isSelected: (layer: Pick<StudyLayer, "spec" | "display">) => boolean,
    live?: { layer?: StudyLayerRef | null } | null,
    comparing: boolean | "unresolved" = false,
): string | null {
    const groups = studyAiGroups(doc);
    const ranked = groups
        .filter((group) => group.nodeIds.size > 0)
        .sort((a, b) => b.nodeIds.size - a.nodeIds.size);
    if (comparing && ranked.length >= 2) {
        if (comparing === "unresolved") return ranked[0].layers[0].id;
        return (
            groups.find((group) => group.layers.some(isSelected))?.layers[0].id ??
            (live?.layer && isSelected(live.layer) ? live.layer.layerId : null)
        );
    }
    const selected = ranked.find((group) => group.layers.some(isSelected));
    if (selected) return selected.layers[0].id;
    if (live && (!live.layer || isSelected(live.layer))) return live.layer?.layerId ?? null;
    return ranked[0]?.layers[0].id ?? null;
}

export interface StudyPositionResult {
    layer: StudyLayer;
    result: StudyAnalysisResult;
}

const mergedByDocument = new WeakMap<
    StudyDocument,
    Map<string, Map<string, StudyPositionResult>>
>();

/**
 * 表示中の AI の、局面ごとの解析結果。候補は、その局面で指せるものだけにする（`playableStudyResult`）。
 * `tree` は、文書の全部の局面を持つツリーを渡す（隠した変化を除いたツリーでは、確かめられない）。
 */
export function studyDisplayResults(
    doc: StudyDocument,
    displayLayerId: string | null,
    tree: KifuTree,
): ReadonlyMap<string, StudyPositionResult> {
    const display = doc.layers.find((layer) => layer.id === displayLayerId);
    const key = display ? studyAiKey(display) : "";
    const groups = mergedByDocument.get(doc) ?? new Map<string, Map<string, StudyPositionResult>>();
    const cached = groups.get(key);
    if (cached) return cached;
    const results = new Map<string, StudyPositionResult>();
    const priorities = new Map<string, StudyAnalysisResult>();
    for (const layer of doc.layers) {
        if (studyAiKey(layer) !== key) continue;
        const request =
            layer.spec.version === 1
                ? studyLegacyRequest(layer.spec, legacyStudyMode(layer))
                : null;
        for (const [nodeId, result] of Object.entries(layer.results)) {
            if (isStudyResultUnset(result)) continue;
            const priority = request ? { ...result, request } : result;
            const current = priorities.get(nodeId);
            if (!current || compareStudyAnalysisPriority(priority, current) > 0) {
                priorities.set(nodeId, priority);
                results.set(nodeId, { layer, result });
            }
        }
    }
    for (const [nodeId, picked] of results) {
        const result = playableStudyResult(tree, nodeId, picked.result);
        if (result !== picked.result) results.set(nodeId, { ...picked, result });
    }
    groups.set(key, results);
    mergedByDocument.set(doc, groups);
    return results;
}

/** 解析結果の 1 位の候補。無ければ null。 */
export function studyBestCandidate(result: StudyAnalysisResult): StudyCandidate | null {
    return (
        result.candidates.find((candidate) => candidate.rank === 1) ?? result.candidates[0] ?? null
    );
}

/** 詰みまで読み切った値か。そのあとは同じ結果のまま深さだけが上限まで進むので、深さの代わりに読み切りと出す。 */
export function isStudySolved(line: { score: StudyScore | null } | null | undefined): boolean {
    return line?.score?.kind === "mate";
}

/** 注目局面の見出し（例: `42手目 ☖8六歩(87)`）。グラフの印の説明に使う。 */
export function studyHighlightTitle(
    tree: KifuTree,
    highlight: StudyHighlight,
    notation?: MoveDisplayNotation,
): string {
    if (highlight.ply === 0) return t("study.position.startLabel");
    return t("study.position.moveLabel", {
        ply: highlight.ply,
        move: studyMoveLabel(tree, highlight.nodeId, notation),
    });
}

/** 元棋譜の種別の表示名。 */
export function studyOriginLabel(origin: StudyDocument["origin"]): string {
    switch (origin.kind) {
        case "rshogi_csa":
            return t("study.gameInfo.spectatedGameLabel");
        case "game_record":
            return t("study.gameInfo.personalGameLabel");
        case "paste":
            return t("study.gameInfo.importedGameLabel");
        default:
            return t("study.gameInfo.recordLabel");
    }
}

const OPENING_LABELS: Record<StudyOpening, SimpleMessageId> = {
    bishop_exchange: "study.opening.bishopExchange",
    double_wing: "study.opening.doubleWing",
    side_pawn: "study.opening.sidePawn",
    yagura: "study.opening.yagura",
    snowroof: "study.opening.snowroof",
    black_ranging: "study.opening.blackRanging",
    white_ranging: "study.opening.whiteRanging",
};

/** 本譜の手数と最初の手（「12 手 ☗7六歩 ☖3四歩 ☗2六歩」）。手の無いノートでは null。 */
export function studyFirstMovesLabel(
    preview: StudyPreview,
    notation: MoveDisplayNotation,
): string | null {
    if (preview.firstMoves.length === 0) return null;
    return t("studiesPage.list.openingMoves", {
        count: preview.plies,
        moves: convertPvToDisplay(preview.firstMoves, parseStudySfen(preview.startSfen), notation)
            .map((move) => pvMoveText(move.displayText))
            .join(" "),
    });
}

/** 戦型の表示（例: `角換わり`）。戦型が決まっていなければ null。 */
export function studyOpeningLabel(openings: readonly StudyOpening[]): string | null {
    if (openings.length === 0) return null;
    return openings.map((opening) => t(OPENING_LABELS[opening])).join(t("study.opening.separator"));
}

/** 一覧の縮図に描く盤（本譜の最後の局面）。局面が無い・読めなければ null。 */
export function studyPreviewBoard(preview: StudyPreview | null) {
    if (!preview) return null;
    try {
        return parseStudySfen(preview.finalSfen).board;
    } catch {
        return null;
    }
}

/** 表題が「先手 対 後手」（観戦・取り込みで付く既定の表題）で、対局者の表示と同じ名前か。 */
export function studyTitleRepeatsPlayers(title: string, meta: StudyDocument["meta"]): boolean {
    const black = meta.blackName?.trim();
    const white = meta.whiteName?.trim();
    return Boolean(black && white && title.trim() === `${black} 対 ${white}`);
}

/**
 * 一覧の行に出す元棋譜の種別。貼り付け・ファイルから作ったノート（`paste`）は、
 * どのノートにも当てはまる作り方で見分けの手掛かりにならないので出さない。
 */
export function studyListOriginLabel(origin: StudyDocument["origin"]): string | null {
    return origin.kind === "paste" ? null : studyOriginLabel(origin);
}

/** 対局者の表示（例: `☗RAMU 対 ☖Panda`）。どちらも無ければ null。 */
export function studyPlayersLabel(meta: StudyDocument["meta"]): string | null {
    const black = meta.blackName?.trim();
    const white = meta.whiteName?.trim();
    if (!black && !white) return null;
    return t("study.gameInfo.playersLabel", {
        sente: black || t("study.position.senteLabel"),
        gote: white || t("study.position.goteLabel"),
    });
}

/** 研究ノートの meta の項目名と、画面に出す見出し（並びもこの順）。 */
const STUDY_META_LABELS: ReadonlyArray<readonly [string, SimpleMessageId]> = [
    ["event", "study.gameInfo.eventLabel"],
    ["playedAt", "study.gameInfo.playedAtLabel"],
    ["finishedAt", "study.gameInfo.finishedAtLabel"],
    ["venue", "study.gameInfo.venueLabel"],
    ["result", "study.gameInfo.resultLabel"],
    ["termination", "study.gameInfo.terminationLabel"],
    ["timeControl", "study.gameInfo.timeControlLabel"],
    ["searchSettings", "study.gameInfo.searchSettingsLabel"],
    ["blackEngine", "study.gameInfo.senteEngineLabel"],
    ["whiteEngine", "study.gameInfo.goteEngineLabel"],
    ["engineOptionsDiff", "study.gameInfo.changedOptionsLabel"],
    ["engineOptions", "study.gameInfo.commonOptionsLabel"],
];

const STUDY_RESULT_LABELS: Readonly<Partial<Record<string, SimpleMessageId>>> = {
    WIN_BLACK: "study.gameInfo.senteWonLabel",
    WIN_WHITE: "study.gameInfo.goteWonLabel",
    引き分け: "study.gameInfo.drawLabel",
};

const SELFPLAY_END_REASONS: Record<SelfplayEndReason, SimpleMessageId> = {
    win: "study.gameInfo.declarationReason",
    timeout: "onlineGame.result.timeoutReason",
    sennichite: "onlineGame.result.repetitionReason",
    illegal_move: "onlineGame.result.illegalMoveReason",
    no_bestmove: "study.gameInfo.noBestmoveReason",
    max_moves: "study.gameInfo.moveLimitReason",
    adjudication_draw: "study.gameInfo.adjudicationDrawReason",
    game_time_limit: "study.gameInfo.gameTimeLimitReason",
    cancelled: "study.gameInfo.cancelledReason",
    watchdog: "study.gameInfo.noResponseReason",
};

type SelfplayEvent = NonNullable<ReturnType<typeof parseSelfplayEvent>>;

/** 連続対局の終局理由を表示言語で出す。出さない値 (投了・結果の記録なし) は null */
const formatSelfplayTermination = (value: string): string | null => {
    const reason = selfplayTerminationReason(value);
    if (reason === null) return null;
    const code = (Object.keys(SELFPLAY_END_REASON_LABELS) as SelfplayEndReason[]).find(
        (key) => SELFPLAY_END_REASON_LABELS[key] === reason,
    );
    return code ? t(SELFPLAY_END_REASONS[code]) : translateSavedGameEndReason(reason);
};

const formatSelfplayEvent = (selfplay: SelfplayEvent): string =>
    selfplay.source === null
        ? t("study.gameInfo.selfplayEventLabel", { game: selfplay.game })
        : t("study.gameInfo.selfplayEventWithSourceLabel", {
              game: selfplay.game,
              source: selfplay.source,
          });

const formatSelfplaySeconds = (seconds: string): string =>
    t("study.gameInfo.selfplaySeconds", { seconds });

const formatSelfplayClock = (clock: SelfplayClock): string => {
    const main = formatSelfplaySeconds(clock.main);
    const withIncrement =
        clock.increment === null
            ? main
            : t("study.gameInfo.selfplayIncrementClock", {
                  main,
                  increment: formatSelfplaySeconds(clock.increment),
              });
    if (clock.byoyomi === null) return withIncrement;
    return t("study.gameInfo.selfplayByoyomiClock", {
        clock: withIncrement,
        byoyomi: formatSelfplaySeconds(clock.byoyomi),
    });
};

const formatSelfplayTimeControl = (value: string): string => {
    const timeControl = parseSelfplayTimeControl(value);
    if (!timeControl) return value;
    if (timeControl.kind === "same") return formatSelfplayClock(timeControl.clock);
    return t("study.gameInfo.selfplayClockBySide", {
        black: formatSelfplayClock(timeControl.black),
        white: formatSelfplayClock(timeControl.white),
    });
};

const formatSelfplaySearchSetting = ({ kind, value }: SelfplaySearchSetting): string => {
    switch (kind) {
        case "nodes":
            return t("study.gameInfo.selfplayNodesSetting", {
                count: Number(value.replaceAll(",", "")),
                nodes: value,
            });
        case "depth":
            return t("study.gameInfo.selfplayDepthSetting", { depth: value });
        case "threads":
            return t("study.gameInfo.selfplayThreadsSetting", {
                count: Number(value),
                threads: value,
            });
        case "hashMb":
            return t("study.gameInfo.selfplayHashSetting", { megabytes: value });
        case "maxMoves":
            return t("study.gameInfo.selfplayMaxMovesSetting", {
                count: Number(value),
                moves: value,
            });
    }
};

const formatSelfplaySearchSettings = (value: string): string => {
    const settings = parseSelfplaySearchSettings(value);
    if (!settings) return value;
    return settings
        .map(formatSelfplaySearchSetting)
        .join(t("study.gameInfo.selfplaySettingsSeparator"));
};

const formatSelfplayOptionsDiff = (value: string, meta: StudyDocument["meta"]): string => {
    const diff = parseSelfplayOptionsDiff(value, meta.blackName, meta.whiteName);
    if (!diff || !meta.blackName || !meta.whiteName) return value;
    if (diff.kind === "none") return t("study.gameInfo.selfplayNoOptionsDiff");
    const none = t("study.gameInfo.selfplayNoOptions");
    return t("study.gameInfo.selfplayOptionsDiff", {
        black: meta.blackName,
        blackOptions: diff.black ?? none,
        white: meta.whiteName,
        whiteOptions: diff.white ?? none,
    });
};

const pad2 = (n: number): string => n.toString().padStart(2, "0");

/** 数字だけの日時 (言語によらず同じ書き方。一覧の幅を言語で変えない)。ローカル時刻 */
const formatPlayedAt = (value: string): string => {
    const time = new Date(value);
    if (Number.isNaN(time.getTime())) return value;
    return `${time.getFullYear()}/${pad2(time.getMonth() + 1)}/${pad2(time.getDate())} ${pad2(time.getHours())}:${pad2(time.getMinutes())}:${pad2(time.getSeconds())}`;
};

const formatMetaValue = (
    key: string,
    value: string,
    originKind: StudyDocument["origin"]["kind"],
    selfplay: SelfplayEvent | null,
    meta: StudyDocument["meta"],
): string | null => {
    if (key === "venue" && originKind === "rshogi_csa")
        return resolveRshogiVenue(value)?.label ?? value;
    if (key === "result" && Object.hasOwn(STUDY_RESULT_LABELS, value)) {
        const id = STUDY_RESULT_LABELS[value];
        return id ? t(id) : value;
    }
    if (key === "termination") {
        return selfplay ? formatSelfplayTermination(value) : translateSavedGameEndReason(value);
    }
    if (selfplay) {
        if (key === "event") return formatSelfplayEvent(selfplay);
        if (key === "timeControl") return formatSelfplayTimeControl(value);
        if (key === "searchSettings") return formatSelfplaySearchSettings(value);
        if (key === "engineOptionsDiff") return formatSelfplayOptionsDiff(value, meta);
    }
    if (key === "playedAt" || key === "finishedAt") {
        return /^\d{4}-\d{2}-\d{2}T/.test(value) ? formatPlayedAt(value) : value;
    }
    return value;
};

/**
 * 研究ノートの meta のうち、対局者名のほかに画面に出す項目（見出しと値）。
 * 既知の項目を決まった順に並べ、知らない項目は項目名のまま後ろに付ける。
 */
export function studyMetaEntries(
    meta: StudyDocument["meta"],
    originKind: StudyDocument["origin"]["kind"],
): Array<{ key: string; label: string; value: string }> {
    const entries: Array<{ key: string; label: string; value: string }> = [];
    const known = new Set(["blackName", "whiteName", "kifEndingNodeId", "kifEndingText"]);
    // 連続対局のノートは出どころを別に記録していない。取り込みは「入力・取り込み」の種別で
    // 棋戦を必ず決まった形で書くので、その組み合わせで見分ける。
    const selfplay = originKind === "paste" ? parseSelfplayEvent(meta.event?.trim() ?? "") : null;
    for (const [key, label] of STUDY_META_LABELS) {
        known.add(key);
        const value = meta[key]?.trim();
        const shown = value ? formatMetaValue(key, value, originKind, selfplay, meta) : null;
        if (!shown) continue;
        entries.push({ key, label: t(label), value: shown });
    }
    for (const [key, raw] of Object.entries(meta)) {
        const value = raw.trim();
        if (known.has(key) || !value) continue;
        entries.push({ key, label: key, value });
    }
    return entries;
}
