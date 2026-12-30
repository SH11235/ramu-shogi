import {
    cloneBoard,
    type Piece,
    type PieceType,
    type Player,
    type PositionState,
    type Square,
} from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { type MutableRefObject, useRef } from "react";
import { applyDrop } from "../dnd/dropLogic";
import type { DragOrigin } from "../dnd/types";
import type { Message } from "../types";
import {
    addToHand,
    consumeFromHand,
    countTotalPieces,
    pieceCapMessage,
    validateEditedPosition,
} from "../utils/boardUtils";
import { isPromotable, PIECE_CAP, PIECE_LABELS } from "../utils/constants";
import type { UseKifuNavigationResult } from "./useKifuNavigation";

/**
 * useEditModeActions の props
 */
interface UseEditModeActionsProps {
    /** 局面状態の ref */
    positionRef: MutableRefObject<PositionState>;
    /** 編集バージョンの ref */
    editVersionRef: MutableRefObject<number>;
    /** 棋譜ナビゲーション */
    navigation: UseKifuNavigationResult;
    /** 編集モードかどうか */
    isEditMode: boolean;
    /** 対局中かどうか */
    isMatchRunning: boolean;
    /** 対局終了フラグの ref */
    matchEndedRef: MutableRefObject<boolean>;
    /** 合法手キャッシュをクリアする */
    clearLegalCache: () => void;
    /** 時計を停止する */
    stopTicking: () => void;
    /** SFENを更新する */
    refreshStartSfen: (pos: PositionState) => Promise<string>;
    /** 局面を設定する */
    setPosition: (position: PositionState) => void;
    /** 初期盤面を設定する */
    setInitialBoard: (board: PositionState["board"]) => void;
    /** 最後の手を設定する */
    setLastMove: (lastMove: undefined) => void;
    /** 選択を解除する */
    setSelection: (selection: null) => void;
    /** メッセージを設定する */
    setMessage: (message: Message | null) => void;
    /** 最後に追加された分岐情報を設定する */
    setLastAddedBranchInfo: (info: null) => void;
    /** 編集モードの移動元マスを設定する */
    setEditFromSquare: (square: Square | null) => void;
    /** 対局中フラグを設定する */
    setIsMatchRunning: (value: boolean) => void;
}

/**
 * useEditModeActions の返り値
 */
interface UseEditModeActionsReturn {
    /** 編集後の局面を適用する */
    applyEditedPosition: (nextPosition: PositionState) => Promise<void>;
    /** 駒の成りを設定する */
    setPiecePromotion: (square: Square, promote: boolean) => void;
    /** 駒を配置する */
    placePieceAt: (
        square: Square,
        piece: Piece,
        options?: { fromSquare?: Square; fromBox?: boolean },
    ) => boolean;
    /** 持ち駒を増やす */
    handleIncrementHand: (owner: Player, pieceType: PieceType) => void;
    /** 持ち駒を減らす */
    handleDecrementHand: (owner: Player, pieceType: PieceType) => void;
}

/**
 * 編集モードのアクションを管理するカスタムフック
 *
 * - 局面の適用
 * - 駒の成り設定
 * - 駒の配置
 * - 持ち駒の増減
 */
export function useEditModeActions({
    positionRef,
    editVersionRef,
    navigation,
    isEditMode,
    isMatchRunning,
    matchEndedRef,
    clearLegalCache,
    stopTicking,
    refreshStartSfen,
    setPosition,
    setInitialBoard,
    setLastMove,
    setSelection,
    setMessage,
    setLastAddedBranchInfo,
    setEditFromSquare,
    setIsMatchRunning,
}: UseEditModeActionsProps): UseEditModeActionsReturn {
    // SFEN 変換に失敗したときに戻す先（変換を通った最後の局面）。
    // 変換待ちの編集が無いときは null で、次の編集がその時点の局面を控える。
    const rollbackPositionRef = useRef<PositionState | null>(null);

    /**
     * 編集後の局面を適用する
     *
     * 局面として成り立たないもの（駒の枚数が一組を超える、玉が盤上に無い等）は、
     * 盤へ反映する前に弾いて理由を表示する。
     */
    const applyEditedPosition = async (nextPosition: PositionState) => {
        const invalidReason = validateEditedPosition(nextPosition);
        if (invalidReason) {
            setMessage({ text: invalidReason, type: "warning" });
            return;
        }

        // バージョンをインクリメントして現在の操作IDを取得
        editVersionRef.current += 1;
        const currentVersion = editVersionRef.current;

        const rollbackPosition = rollbackPositionRef.current ?? positionRef.current;
        rollbackPositionRef.current = rollbackPosition;

        setPosition(nextPosition);
        positionRef.current = nextPosition;
        setInitialBoard(cloneBoard(nextPosition.board));

        // 先にSFENを取得してから棋譜ナビゲーションをリセット
        let newSfen: string;
        try {
            newSfen = await refreshStartSfen(nextPosition);
        } catch (error) {
            // 古い操作のエラーは無視
            if (editVersionRef.current !== currentVersion) {
                return;
            }
            // 事前の検証を通ったのに変換できなかった局面を盤に残さない。
            // 盤だけ変わって開始局面（SFEN）と食い違う状態になるので、元の局面へ戻す。
            rollbackPositionRef.current = null;
            setPosition(rollbackPosition);
            positionRef.current = rollbackPosition;
            setInitialBoard(cloneBoard(rollbackPosition.board));
            setMessage({
                text: t("match.positionEditor.rolledBackError", { error: String(error) }),
                type: "error",
            });
            return;
        }

        // 古い操作の結果は無視（より新しい編集が既に開始されている場合）
        if (editVersionRef.current !== currentVersion) {
            return;
        }
        rollbackPositionRef.current = null;

        try {
            navigation.reset(nextPosition, newSfen);

            setLastMove(undefined);
            setSelection(null);
            setMessage(null);
            setLastAddedBranchInfo(null);
            setEditFromSquare(null);

            clearLegalCache();
            stopTicking();
            matchEndedRef.current = false;
            setIsMatchRunning(false);
        } catch {
            setMessage({ text: t("match.positionEditor.applyPositionError"), type: "error" });
        }
    };

    /**
     * 駒の成りを設定する
     */
    const setPiecePromotion = (square: Square, promote: boolean) => {
        if (!isEditMode) return;
        const current = positionRef.current;
        const piece = current.board[square];
        if (!piece) return;
        if (!isPromotable(piece.type)) {
            setMessage({
                text: t("match.positionEditor.promotionError", { piece: PIECE_LABELS[piece.type] }),
                type: "error",
            });
            return;
        }

        const nextBoard = cloneBoard(current.board);
        nextBoard[square] = promote
            ? { ...piece, promoted: true }
            : { ...piece, promoted: undefined };
        void applyEditedPosition({ ...current, board: nextBoard });
    };

    /**
     * 盤の駒・駒箱の駒・持ち駒を、押して選んだマスへ置く。取った駒の行き先と断る条件は、ドラッグと同じ規則に従う。
     */
    const placePieceAt = (
        square: Square,
        piece: Piece,
        options?: { fromSquare?: Square; fromBox?: boolean },
    ): boolean => {
        const { owner, type: pieceType } = piece;
        const origin: DragOrigin = options?.fromSquare
            ? { type: "board", square: options.fromSquare }
            : { type: options?.fromBox ? "stock" : "hand", owner, pieceType };
        const result = applyDrop(
            origin,
            { owner, pieceType, isPromoted: piece.promoted === true },
            { type: "board", square },
            positionRef.current,
        );
        if (!result.ok) {
            setMessage(result.error ? { text: result.error, type: "warning" } : null);
            return false;
        }
        void applyEditedPosition(result.next);
        return true;
    };

    const applyHands = (hands: PositionState["hands"]) =>
        void applyEditedPosition({ ...positionRef.current, hands });

    /**
     * 持ち駒を増やす
     */
    const handleIncrementHand = (owner: Player, pieceType: PieceType) => {
        if (isMatchRunning) return;
        const { current } = positionRef;
        // 上限は一組の駒の枚数なので、先手・後手の盤上と持ち駒を合わせた数で比べる
        if (countTotalPieces(current)[pieceType] >= PIECE_CAP[pieceType]) {
            setMessage({ text: pieceCapMessage(pieceType), type: "warning" });
            return;
        }
        applyHands(addToHand(current.hands, owner, pieceType));
    };

    /**
     * 持ち駒を減らす
     */
    const handleDecrementHand = (owner: Player, pieceType: PieceType) => {
        if (isMatchRunning) return;
        const nextHands = consumeFromHand(positionRef.current.hands, owner, pieceType);
        if (nextHands) applyHands(nextHands);
    };

    return {
        applyEditedPosition,
        setPiecePromotion,
        placePieceAt,
        handleIncrementHand,
        handleDecrementHand,
    };
}
