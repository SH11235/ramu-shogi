import {
    applyMoveWithState,
    applyStudyMoveWithState,
    getPositionService,
    isStudyPassMove,
    isStudyUsiMove,
    type KifuTree,
    STUDY_LIMITS,
    STUDY_MAX_PASSES_PER_SIDE,
    STUDY_PASS_MOVE,
    type StudyDocument,
    type StudyOp,
    studyChildNodeId,
    studyLineFitsPassLimit,
    studyPassRightsForLine,
} from "@shogi/app-core";
import { t } from "@shogi/i18n";
import type { Dispatch, SetStateAction } from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
    type UseMoveExecutionReturn,
    useMoveExecution,
} from "../shogi-match/hooks/useMoveExecution";
import type { Message } from "../shogi-match/types";
import { LegalMoveCache } from "../shogi-match/utils/legalMoveCache";
import type { StudyPvRequest } from "./StudyCandidatesPanel";
import { visibleStudyPv } from "./studyPassVisibility";
import { studyPathTo } from "./studyView";
import type { StudyApplyOpsResult } from "./useStudyAnalysis";
import type { useStudyNodeNavigation } from "./useStudyNodeNavigation";

export type StudyFetchLegalMoves = (
    sfen: string,
    moves: string[],
    options?: { passRights?: { sente: number; gote: number } },
) => Promise<string[]>;

/** 手順の局面の合法手。`fetchLegalMoves` を渡さなければ共通の PositionService に聞く。 */
export async function fetchStudyLegalMoves(
    startSfen: string,
    moves: string[],
    fetchLegalMoves: StudyFetchLegalMoves | undefined,
): Promise<string[]> {
    const passRights = studyPassRightsForLine(startSfen, moves);
    const options = passRights ? { passRights } : undefined;
    return fetchLegalMoves
        ? fetchLegalMoves(startSfen, moves, options)
        : getPositionService().getLegalMoves(startSfen, moves, options);
}

const noop = (): void => {};

/**
 * 手順を足す編集（盤での指し手・パス・読み筋を変化として追加）と、見ている手順を本譜にする編集。
 * 盤上の操作は既存の検討モードと同じフックを、検討モードとして使う。
 */
export function useStudyMoveEditing({
    doc,
    tree,
    visibleMainLine,
    nav,
    locked,
    readOnly,
    fetchLegalMoves,
    onApplyOps,
    onMessageChange,
    solving,
}: {
    doc: StudyDocument;
    tree: KifuTree;
    visibleMainLine: ReadonlySet<string> | null;
    nav: ReturnType<typeof useStudyNodeNavigation>;
    locked: boolean;
    readOnly: boolean;
    fetchLegalMoves: StudyFetchLegalMoves | undefined;
    onApplyOps: (ops: StudyOp[]) => StudyApplyOpsResult;
    onMessageChange: Dispatch<SetStateAction<Message | null>>;
    /**
     * 盤で答える問題を出している間の受け口。盤で指した手をノートに足さずに渡す。`accepting` が false の
     * 間は盤の操作を受け付けない。`key` は問題ごとに変える（問題が替わったら、前の問題で指した手を捨てる）。
     */
    solving?: { key: string; accepting: boolean; onMove: (usiMove: string) => void };
}) {
    const { currentNodeId, currentNode, movesToCurrent, line, navigateTo, trackAddedNodes } = nav;
    const legalCacheRef = useRef<LegalMoveCache | null>(null);
    if (!legalCacheRef.current) legalCacheRef.current = new LegalMoveCache();
    const legalCache = legalCacheRef.current;
    const turnStartTimeRef = useRef(0);
    // 「パスを指す」が、パスできるかを確かめている間に変わりうるもの（いまの局面・編集できるか）。
    const passPendingRef = useRef(false);
    const latestPassGuardRef = useRef({ nodeId: currentNodeId, locked });
    useEffect(() => {
        latestPassGuardRef.current = { nodeId: currentNodeId, locked };
    }, [currentNodeId, locked]);
    const moveProcessingRef = useRef(false);
    const boardNoticeRef = useRef<Message | null>(null);
    // 合法手を調べている間に局面・手の受け口・編集できるかが替わったら、調べ終えた手と成りの選択は捨てる。
    // 元に戻っていても捨てられるよう、替わった回数を、指した時の描画と今とで比べる。
    const boardTarget = JSON.stringify([currentNodeId, locked, solving?.key, solving?.accepting]);
    const [boardTurn, setBoardTurn] = useState({ target: boardTarget, count: 0 });
    if (boardTurn.target !== boardTarget) {
        setBoardTurn({ target: boardTarget, count: boardTurn.count + 1 });
    }
    const boardTurnCount = boardTurn.count;
    const latestBoardTurnRef = useRef(boardTurnCount);
    const { setSelection, setPromotionSelection } = nav;
    useLayoutEffect(() => {
        if (latestBoardTurnRef.current === boardTurnCount) return;
        latestBoardTurnRef.current = boardTurnCount;
        // 別の画面の変更で問題が消えたときも、選びかけの成り・不成の確定を通常の編集にしない。
        setSelection(null);
        setPromotionSelection(null);
    }, [boardTurnCount, setSelection, setPromotionSelection]);
    const isBoardUnchanged = (): boolean => latestBoardTurnRef.current === boardTurnCount;

    /**
     * いまの局面から手を足す（既にある手なら、その手へ移るだけ）。足せなかったときは `added: false`。
     * `saved` は足した操作を保存層が受け付けたか（待てるときは Promise。既にある手なら undefined）。
     */
    const addMoveWithOutcome = (
        usiMove: string,
    ): { added: false } | { added: true; saved: StudyApplyOpsResult } => {
        const rejected = { added: false } as const;
        if (readOnly) return rejected;
        if (!isStudyUsiMove(usiMove)) {
            onMessageChange({ text: t("study.moveEditing.invalidMoveError"), type: "error" });
            return rejected;
        }
        const childId = studyChildNodeId(currentNodeId, usiMove);
        if (!Object.hasOwn(doc.tree.nodes, childId)) {
            if (Object.keys(doc.tree.nodes).length >= STUDY_LIMITS.nodesPerStudy) {
                onMessageChange({
                    text: t("study.moveEditing.nodeLimitError", {
                        count: STUDY_LIMITS.nodesPerStudy,
                    }),
                    type: "error",
                });
                return rejected;
            }
            if (currentNode.ply + 1 > STUDY_LIMITS.lineLength) {
                onMessageChange({
                    text: t("study.moveEditing.lineLimitError", { count: STUDY_LIMITS.lineLength }),
                    type: "error",
                });
                return rejected;
            }
            const saved = onApplyOps([
                { type: "addMoves", parentId: currentNodeId, moves: [usiMove] },
            ]);
            trackAddedNodes(currentNodeId, [usiMove], saved);
            const hiddenPass =
                visibleMainLine &&
                isStudyPassMove(usiMove) &&
                (!visibleMainLine.has(currentNodeId) ||
                    doc.tree.nodes[currentNodeId].children.length > 0);
            navigateTo(hiddenPass ? currentNodeId : childId);
            return { added: true, saved };
        }
        navigateTo(childId);
        return { added: true, saved: undefined };
    };
    const addMoveFromCurrent = (usiMove: string): boolean => addMoveWithOutcome(usiMove).added;

    /**
     * いまの局面でパスを指す。パスできない局面（王手がかかっている）と、エンジンが読み込めない
     * 回数（1 つの手順で各側 `STUDY_MAX_PASSES_PER_SIDE` 回まで）は断る。パスの局面へ移ったら、
     * その局面のノード ID で解決する（断ったときは null）。`isWanted` が false を返したら（確かめている
     * 間に取りやめられた）、足さない。
     */
    const passFromCurrent = async (isWanted?: () => boolean): Promise<string | null> => {
        // 確かめている間の押し直しは受け付けない。
        if (readOnly || passPendingRef.current) return null;
        const nodeId = currentNodeId;
        const moves = [...movesToCurrent, STUDY_PASS_MOVE];
        if (!tree.nodes.has(studyChildNodeId(currentNodeId, STUDY_PASS_MOVE))) {
            if (!studyLineFitsPassLimit(tree.startSfen, moves)) {
                onMessageChange({
                    text: t("study.moveEditing.passLimitError", {
                        count: STUDY_MAX_PASSES_PER_SIDE,
                    }),
                    type: "error",
                });
                return null;
            }
            // パスが合法手にあるかで確かめる（パスを足したあとの手順と同じパス権で調べる）。
            const passRights = studyPassRightsForLine(tree.startSfen, moves);
            const options = passRights ? { passRights } : undefined;
            let canPass = false;
            passPendingRef.current = true;
            try {
                const legal = fetchLegalMoves
                    ? await fetchLegalMoves(tree.startSfen, movesToCurrent, options)
                    : await getPositionService().getLegalMoves(
                          tree.startSfen,
                          movesToCurrent,
                          options,
                      );
                canPass = legal.includes(STUDY_PASS_MOVE);
            } catch {
                onMessageChange({
                    text: t("study.moveEditing.passCheckError"),
                    type: "error",
                });
                return null;
            } finally {
                passPendingRef.current = false;
            }
            // 確かめている間に、別の局面へ移った・編集できなくなったときは、足さない。
            if (latestPassGuardRef.current.nodeId !== nodeId || latestPassGuardRef.current.locked) {
                return null;
            }
            if (!canPass) {
                onMessageChange({
                    text: t("study.moveEditing.illegalPassError"),
                    type: "error",
                });
                return null;
            }
        }
        if (isWanted && !isWanted()) return null;
        const outcome = addMoveWithOutcome(STUDY_PASS_MOVE);
        if (!outcome.added) return null;
        // 保存層が受け付けなかったパスは残らないので、足せなかったことにする（呼び出し側が読み方を変えない）。
        if (outcome.saved instanceof Promise && !(await outcome.saved)) return null;
        return studyChildNodeId(nodeId, STUDY_PASS_MOVE);
    };

    const board: UseMoveExecutionReturn = useMoveExecution({
        position: currentNode.positionAfter,
        navigation: {
            addMove: (usiMove) => {
                if (!isBoardUnchanged()) return false;
                return solving ? solving.onMove(usiMove) : addMoveFromCurrent(usiMove);
            },
            tree: { ...tree, currentNodeId },
        },
        isEditMode: false,
        isReviewMode: true,
        isPaused: false,
        positionReady: solving ? solving.accepting : !readOnly,
        fetchLegalMoves,
        startSfen: tree.startSfen,
        moves: movesToCurrent,
        legalCache,
        clearLegalCache: () => legalCache.clear(),
        setCanPassLegal: noop,
        // パスを含む手順の合法手は、パス権を有効にしないと求められない。
        getPassRightsOption: () => {
            const passRights = studyPassRightsForLine(tree.startSfen, movesToCurrent);
            return passRights ? { passRights } : {};
        },
        updateClocksForNextTurn: noop,
        turnStartTimeRef,
        isEngineTurn: () => false,
        selection: nav.selection,
        setSelection: (next) => {
            if (isBoardUnchanged()) nav.setSelection(next);
        },
        promotionSelection: nav.promotionSelection,
        setPromotionSelection: (next) => {
            if (isBoardUnchanged()) nav.setPromotionSelection(next);
        },
        setLastMove: noop,
        // 既存のフックは手を指すたびに消す指示を出す。消すのはこのフックが出した知らせ（指せない手）
        // だけにし、ほかの通知（上限・保存など）は時間で消す。
        setMessage: (next) => {
            if (next) {
                if (!isBoardUnchanged()) return;
                boardNoticeRef.current = next;
                onMessageChange(next);
                return;
            }
            const shown = boardNoticeRef.current;
            boardNoticeRef.current = null;
            if (shown) onMessageChange((current) => (current === shown ? null : current));
        },
        setLastAddedBranchInfo: noop,
        editFromSquare: null,
        setEditFromSquare: noop,
        editTool: "place",
        editPieceType: null,
        setEditPieceType: noop,
        editOwner: "sente",
        editPromoted: false,
        placePieceAt: () => false,
        moveProcessingRef,
    });

    const addPvAsVariation = (request: StudyPvRequest): void => {
        if (readOnly) return;
        const baseNode = tree.nodes.get(request.nodeId);
        if (!baseNode) return;
        const moves: string[] = [];
        let cursor = baseNode.positionAfter;
        const room = STUDY_LIMITS.nodesPerStudy - Object.keys(doc.tree.nodes).length;
        let parentId = baseNode.id;
        let existing = 0;
        const pvLine = studyPathTo(tree, request.nodeId);
        const movesToBase = pvLine
            .map((nodeId) => tree.nodes.get(nodeId)?.usiMove ?? null)
            .filter((move): move is string => move !== null);
        for (const move of visibleStudyPv(baseNode.id, request.pv, visibleMainLine)) {
            if (baseNode.ply + moves.length >= STUDY_LIMITS.lineLength || !isStudyUsiMove(move))
                break;
            const childId = studyChildNodeId(pvLine[pvLine.length - 1], move);
            const saved = existing === moves.length && Object.hasOwn(doc.tree.nodes, childId);
            if (!saved && moves.length - existing >= room) break;
            // エンジンが読み込めない回数のパスになる手前で切る。
            if (
                isStudyPassMove(move) &&
                !studyLineFitsPassLimit(tree.startSfen, [...movesToBase, ...moves, move])
            ) {
                break;
            }
            const applied = isStudyPassMove(move)
                ? applyStudyMoveWithState(cursor, move)
                : applyMoveWithState(cursor, move, { validateTurn: false });
            if (!applied.ok) break;
            if (saved) {
                existing++;
                parentId = childId;
            }
            pvLine.push(childId);
            moves.push(move);
            cursor = applied.next;
        }
        if (moves.length === 0) {
            onMessageChange({ text: t("study.moveEditing.invalidPvError"), type: "error" });
            return;
        }
        const added = moves.slice(existing);
        if (added.length > 0) {
            trackAddedNodes(
                parentId,
                added,
                onApplyOps([{ type: "addMoves", parentId, moves: added }]),
            );
        }
        navigateTo(studyChildNodeId(baseNode.id, moves[0]), pvLine);
        if (added.length === 0) return;
        onMessageChange({
            text: t("study.moveEditing.addedPvNotice", { count: moves.length }),
            type: "success",
        });
    };

    const promoteLineToMain = (): void => {
        if (locked) return;
        // いま見ている手順の各手を、その親の先頭の子にする（先頭の子をたどった手順が本譜）。
        // 並べ替えは保存されている子の並びに対して行う（盤面を再現できず表示していない
        // 変化も、並びには含まれているため）。
        const ops: StudyOp[] = [];
        for (let index = 1; index < line.length; index++) {
            const parentId = line[index - 1];
            const childId = line[index];
            if (!Object.hasOwn(doc.tree.nodes, parentId)) return;
            const children = doc.tree.nodes[parentId].children;
            if (children[0] === childId || !children.includes(childId)) continue;
            ops.push({
                type: "reorderChildren",
                parentId,
                value: [childId, ...children.filter((id) => id !== childId)],
            });
        }
        if (ops.length === 0) return;
        void onApplyOps(ops);
        onMessageChange({
            text: t("study.moveEditing.promotedVariationNotice"),
            type: "success",
        });
    };

    return {
        /** 盤・持ち駒の操作（`useMoveExecution` の結果）。 */
        board,
        passFromCurrent,
        /** いまの局面から手を指す（ノートに無い手なら足してから、その手へ移る）。 */
        playMove: addMoveFromCurrent,
        addPvAsVariation,
        promoteLineToMain,
    };
}
