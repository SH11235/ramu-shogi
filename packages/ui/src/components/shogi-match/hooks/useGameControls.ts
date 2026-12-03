import type { EngineOption, SideSetting } from "@shogi/app-controller";
import {
    cloneBoard,
    getPositionService,
    type NnueSelection,
    type PieceType,
    type Player,
    type PositionState,
    type Square,
} from "@shogi/app-core";
import type { MutableRefObject } from "react";
import { useEffect, useRef } from "react";
import type { Message, PassRightsSettings } from "../types";
import { cloneHandsState, missingKingReason } from "../utils/boardUtils";
import { whenDocumentVisible } from "../utils/documentVisibility";
import type { UseKifuNavigationResult } from "./useKifuNavigation";

/** PositionState を深くコピーする */
const clonePositionState = (pos: PositionState): PositionState => ({
    board: cloneBoard(pos.board),
    hands: cloneHandsState(pos.hands),
    turn: pos.turn,
    ply: pos.ply,
    passRights: pos.passRights
        ? { sente: pos.passRights.sente, gote: pos.passRights.gote }
        : undefined,
});

/** 外部エンジンは内蔵AIの評価関数を使わない。未指定IDは既定エンジンに合わせる。 */
export function getMatchNnueSelections(
    sides: Record<Player, SideSetting>,
    engineOptions: Pick<EngineOption, "id" | "kind">[],
    selections: Record<Player, NnueSelection>,
): NnueSelection[] {
    return (["sente", "gote"] as const).flatMap((side) => {
        const setting = sides[side];
        if (setting.role !== "engine") return [];
        const engine =
            engineOptions.find((option) => option.id === setting.engineId) ?? engineOptions[0];
        return engine && engine.kind !== "external" ? [selections[side]] : [];
    });
}

/**
 * useGameControls の props
 */
interface UseGameControlsProps {
    /** 局面状態 */
    position: PositionState;
    /** 局面状態の ref */
    positionRef: MutableRefObject<PositionState>;
    /** 棋譜ナビゲーション */
    navigation: UseKifuNavigationResult;
    /** 対局中かどうか */
    isMatchRunning: boolean;
    /** 一時停止中かどうか */
    isPaused: boolean;
    /** 編集モードかどうか */
    isEditMode: boolean;
    /** 局面準備完了かどうか */
    positionReady: boolean;
    /** 開始局面のSFEN */
    startSfen: string;
    /** パス権設定 */
    passRightsSettings: PassRightsSettings;
    /** 対局者設定 */
    sides: Record<Player, SideSetting>;
    /** 利用できるエンジン（外部エンジンをNNUE確認から除外する） */
    engineOptions: EngineOption[];
    /** 先手NNUE選択 */
    senteNnueSelection: NnueSelection;
    /** 後手NNUE選択 */
    goteNnueSelection: NnueSelection;
    /** 対局終了フラグの ref */
    matchEndedRef: MutableRefObject<boolean>;
    /** ターン開始時刻の ref */
    turnStartTimeRef: MutableRefObject<number>;
    /** 時計を停止する */
    stopTicking: () => void;
    /** 時計を開始する */
    startTicking: (side: Player) => void;
    /** 時計をリセットする */
    resetClocks: (startTicking: boolean) => void;
    /** 全エンジンを停止する */
    stopAllEngines: () => Promise<void>;
    /** 両サイドのエンジンを初期化して探索可能な状態にする。全サイド成功で true */
    prepareEngines: () => Promise<boolean>;
    /** 必要なAIを確認し、未取得ならダウンロード承認を待つ */
    ensureMatchNnue: (selections: NnueSelection[]) => Promise<boolean>;
    /** 合法手キャッシュをクリアする */
    clearLegalCache: () => void;
    /** SFENを更新する */
    refreshStartSfen: (pos: PositionState) => Promise<string>;
    /** 対局中フラグを設定する */
    setIsMatchRunning: (value: boolean) => void;
    /** 一時停止フラグを設定する */
    setIsPaused: (value: boolean) => void;
    /** 編集モードを設定する */
    setIsEditMode: (value: boolean) => void;
    /** 局面を設定する */
    setPosition: (position: PositionState) => void;
    /** 基準局面を設定する */
    setBasePosition: (position: PositionState) => void;
    /** 初期盤面を設定する */
    setInitialBoard: (board: PositionState["board"]) => void;
    /** 開始局面のSFENを設定する */
    setStartSfen: (sfen: string) => void;
    /** 局面準備完了を設定する */
    setPositionReady: (ready: boolean) => void;
    /** 最後の手を設定する */
    setLastMove: (lastMove: undefined) => void;
    /** 選択を解除する */
    setSelection: (selection: null) => void;
    /** メッセージを設定する */
    setMessage: (message: Message | null) => void;
    /** 最後に追加された分岐情報を設定する */
    setLastAddedBranchInfo: (info: null) => void;
    /** 勝敗結果を設定する */
    setGameResult: (result: null) => void;
    /** 勝敗ダイアログ表示を設定する */
    setShowResultDialog: (show: boolean) => void;
    /** 編集モードの移動元マスを設定する */
    setEditFromSquare: (square: Square | null) => void;
    /** 編集ツールを設定する */
    setEditTool: (tool: "place" | "erase") => void;
    /** 編集駒の成り状態を設定する */
    setEditPromoted: (promoted: boolean) => void;
    /** 編集駒の所有者を設定する */
    setEditOwner: (owner: Player) => void;
    /** 編集駒の種類を設定する */
    setEditPieceType: (pieceType: PieceType | null) => void;
}

/**
 * useGameControls の返り値
 */
interface UseGameControlsReturn {
    /** 対局を一時停止する */
    pauseAutoPlay: () => Promise<void>;
    /** 一時停止中から編集モードに移行する */
    enterEditModeFromPaused: () => void;
    /** 対局を開始/再開する */
    resumeAutoPlay: () => Promise<void>;
    /** 検討モードを開始する */
    handleStartReview: () => Promise<void>;
    /** 編集済み局面を確定する */
    finalizeEditedPosition: () => Promise<void>;
    /** 検討モードから編集モードに移行する */
    handleEnterEditMode: () => Promise<void>;
    /** 平手初期局面にリセットする */
    handleResetToStartpos: () => Promise<void>;
}

/**
 * 対局制御を管理するカスタムフック
 *
 * 対局状態遷移（editing → playing → paused → reviewing）を制御する
 */
export function useGameControls({
    position,
    positionRef,
    navigation,
    isMatchRunning,
    isPaused,
    isEditMode,
    positionReady,
    startSfen,
    passRightsSettings,
    sides,
    engineOptions,
    senteNnueSelection,
    goteNnueSelection,
    matchEndedRef,
    turnStartTimeRef,
    stopTicking,
    startTicking,
    resetClocks,
    stopAllEngines,
    prepareEngines,
    ensureMatchNnue,
    clearLegalCache,
    refreshStartSfen,
    setIsMatchRunning,
    setIsPaused,
    setIsEditMode,
    setPosition,
    setBasePosition,
    setInitialBoard,
    setStartSfen,
    setPositionReady,
    setLastMove,
    setSelection,
    setMessage,
    setLastAddedBranchInfo,
    setGameResult,
    setShowResultDialog,
    setEditFromSquare,
    setEditTool,
    setEditPromoted,
    setEditOwner,
    setEditPieceType,
}: UseGameControlsProps): UseGameControlsReturn {
    // 非同期処理の二重実行防止用フラグ
    const isTransitioningRef = useRef(false);
    // 開始を表に戻るまで待っている間に、一時停止・画面を離れたら、その待ちを打ち切る。
    const visibilityWaitRef = useRef<AbortController | null>(null);
    useEffect(() => () => visibilityWaitRef.current?.abort(), []);
    /** タブが表に戻るまで待つ。待つ間に打ち切られたら false（対局を始めない）。 */
    const waitUntilVisible = async (): Promise<boolean> => {
        const controller = new AbortController();
        visibilityWaitRef.current = controller;
        const visible = await whenDocumentVisible(controller.signal);
        if (visibilityWaitRef.current === controller) visibilityWaitRef.current = null;
        return visible;
    };

    /**
     * 編集済み局面を確定する
     */
    const finalizeEditedPosition = async () => {
        if (isMatchRunning) return;
        const current = positionRef.current;
        setBasePosition(clonePositionState(current));
        setInitialBoard(cloneBoard(current.board));
        // SFENを取得して棋譜ツリーをリセット（編集した持ち駒情報を反映）
        try {
            const newSfen = await refreshStartSfen(current);
            navigation.reset(current, newSfen);
            clearLegalCache();
            setIsEditMode(false);
        } catch {
            setMessage({ text: "局面の確定に失敗しました。", type: "error" });
        }
    };

    /**
     * 対局を一時停止する
     */
    const pauseAutoPlay = async () => {
        visibilityWaitRef.current?.abort();
        setIsMatchRunning(false);
        setIsPaused(true);
        stopTicking();
        await stopAllEngines();
    };

    /**
     * 一時停止中から編集モードに移行する
     */
    const enterEditModeFromPaused = () => {
        setIsPaused(false);
        setIsEditMode(true);
    };

    /**
     * 対局を開始/再開する
     */
    const resumeAutoPlay = async () => {
        if (isTransitioningRef.current) {
            console.warn("Already transitioning, ignoring duplicate resumeAutoPlay call");
            return;
        }

        isTransitioningRef.current = true;
        try {
            if (!positionReady) return;
            // 玉の無い側がある局面（SFEN・棋譜の読み込みで作れる）では、勝ち負けが決まらない
            // （準備を待つ間にも局面を読み込めるので、対局を動かす直前にもう一度確かめる）
            const refuseKingless = (): boolean => {
                const reason = missingKingReason(positionRef.current);
                if (reason) setMessage({ text: reason, type: "warning" });
                return reason !== null;
            };
            if (refuseKingless()) return;

            // 承認待ち・ダウンロード中には局面や棋譜、時計を変更しない。
            const selections = getMatchNnueSelections(sides, engineOptions, {
                sente: senteNnueSelection,
                gote: goteNnueSelection,
            });
            if (!(await ensureMatchNnue(selections))) return;
            matchEndedRef.current = false;

            // 一時停止からの再開：棋譜を保持したまま再開
            if (isPaused) {
                // 一時停止時にエンジンは破棄されているため、時計を動かす前に再初期化する
                // （初期化時間が秒読みから差し引かれるのを防ぐ）
                if (!(await prepareEngines())) {
                    setMessage({ text: "エンジンの初期化に失敗しました。", type: "error" });
                    return;
                }
                if (!(await waitUntilVisible())) return;
                if (refuseKingless()) return;
                setIsPaused(false);
                setIsMatchRunning(true);
                turnStartTimeRef.current = Date.now();
                startTicking(position.turn);
                return;
            }

            // 編集モードからの再開：棋譜をリセットして新しい対局を開始
            if (isEditMode) {
                await finalizeEditedPosition();
                setIsEditMode(false);
            }

            // パス権が有効な場合、対局開始時に初期化
            // ナビゲーションのルートノードにもパス権を反映するため、navigation.resetを呼び直す
            if (passRightsSettings?.enabled && !positionRef.current.passRights) {
                const updatedPosition = {
                    ...positionRef.current,
                    passRights: {
                        sente: passRightsSettings.senteInitialCount,
                        gote: passRightsSettings.goteInitialCount,
                    },
                };
                setPosition(updatedPosition);
                positionRef.current = updatedPosition;
                // ナビゲーションのルートノードをパス権付きの局面で更新する。
                // 棋譜の途中の局面から始めるとき（読み込んだ・引き継いだ棋譜）は、いまの局面を
                // 新しい開始局面にする。開始局面を元のままにすると、棋譜の手順を捨てたあとの
                // ルート（いまの局面）と食い違い、合法手の判定が元の開始局面から行われてしまう。
                const rootSfen =
                    navigation.state.currentPly > 0
                        ? await refreshStartSfen(updatedPosition)
                        : startSfen;
                navigation.reset(updatedPosition, rootSfen);
            }

            // 時計を動かす前にエンジンを初期化しておく
            // （WASM init / NNUE ロードの時間が初手番の秒読みから差し引かれるのを防ぐ）
            if (!(await prepareEngines())) {
                setMessage({ text: "エンジンの初期化に失敗しました。", type: "error" });
                return;
            }
            // 準備の間にタブが隠れたら、表に戻るまで時計を動かさない（見ていない間に持ち時間を減らさない）。
            if (!(await waitUntilVisible())) return;
            if (refuseKingless()) return;

            setIsMatchRunning(true);
            turnStartTimeRef.current = Date.now();
            startTicking(position.turn);
        } finally {
            isTransitioningRef.current = false;
        }
    };

    /**
     * 検討モードを開始する
     */
    const handleStartReview = async () => {
        if (!positionReady) return;
        if (isEditMode) {
            await finalizeEditedPosition();
            setIsEditMode(false);
        }
        // isMatchRunningはfalseのままでisReviewModeになる
    };

    /**
     * 検討モードから編集モードに移行する
     */
    const handleEnterEditMode = async () => {
        if (isMatchRunning) return;
        if (isTransitioningRef.current) {
            console.warn("Already transitioning, ignoring duplicate handleEnterEditMode call");
            return;
        }

        isTransitioningRef.current = true;
        try {
            const current = positionRef.current;
            // 現在局面を編集開始局面として設定
            setBasePosition(clonePositionState(current));
            setInitialBoard(cloneBoard(current.board));
            // 先にSFENを取得してから棋譜ナビゲーションをリセット
            try {
                const newSfen = await refreshStartSfen(current);
                navigation.reset(current, newSfen);
                setLastMove(undefined);
                setSelection(null);
                setMessage(null);
                setLastAddedBranchInfo(null);
                clearLegalCache();
                // 編集モードに移行
                setIsEditMode(true);
            } catch {
                setMessage({ text: "編集モードへの移行に失敗しました。", type: "error" });
            }
        } finally {
            isTransitioningRef.current = false;
        }
    };

    /**
     * 平手初期局面にリセットする
     */
    const handleResetToStartpos = async () => {
        if (isTransitioningRef.current) {
            console.warn("Already transitioning, ignoring duplicate handleResetToStartpos call");
            return;
        }

        isTransitioningRef.current = true;
        try {
            matchEndedRef.current = false;
            setGameResult(null);
            setShowResultDialog(false);
            await stopAllEngines();

            const service = getPositionService();
            try {
                const pos = await service.getInitialBoard();
                const next = clonePositionState(pos);
                setPosition(next);
                positionRef.current = next;
                setInitialBoard(cloneBoard(next.board));
                setBasePosition(clonePositionState(next));
                setStartSfen("startpos");
                setPositionReady(true);

                navigation.reset(next, "startpos");
                setLastMove(undefined);
                setSelection(null);
                setMessage(null);
                setLastAddedBranchInfo(null);
                resetClocks(false);

                setIsMatchRunning(false);
                setIsEditMode(true);
                setEditFromSquare(null);
                setEditTool("place");
                setEditPromoted(false);
                setEditOwner("sente");
                setEditPieceType(null);
                clearLegalCache();
                turnStartTimeRef.current = Date.now();
            } catch (error) {
                setMessage({ text: `平手初期化に失敗しました: ${String(error)}`, type: "error" });
            }
        } finally {
            isTransitioningRef.current = false;
        }
    };

    return {
        pauseAutoPlay,
        enterEditModeFromPaused,
        resumeAutoPlay,
        handleStartReview,
        finalizeEditedPosition,
        handleEnterEditMode,
        handleResetToStartpos,
    };
}
