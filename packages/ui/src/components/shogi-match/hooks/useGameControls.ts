import type { EngineOption, SideSetting } from "@shogi/app-controller";
import {
    cloneBoard,
    getPositionService,
    type NnueSelection,
    type PassRightsState,
    type PieceType,
    type Player,
    type PositionState,
    type Square,
} from "@shogi/app-core";
import { t } from "@shogi/i18n";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { useEffect, useRef } from "react";
import type { Message, PassRightsSettings } from "../types";
import { cloneHandsState, matchStartProblem } from "../utils/boardUtils";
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

const rootPassRights = ({ tree }: UseKifuNavigationResult) =>
    tree.nodes.get(tree.rootId)?.positionAfter.passRights;

const isSamePassRights = (a: PassRightsState | undefined, b: PassRightsState): boolean =>
    a?.sente === b.sente && a.gote === b.gote;

/** 内蔵AIの評価関数を使う側。外部エンジンは使わない。未指定IDは既定エンジンに合わせる。 */
function getBuiltinEngineSides(
    sides: Record<Player, SideSetting>,
    engineOptions: Pick<EngineOption, "id" | "kind">[],
): Player[] {
    return (["sente", "gote"] as const).filter((side) => {
        const setting = sides[side];
        if (setting.role !== "engine") return false;
        const engine =
            engineOptions.find((option) => option.id === setting.engineId) ?? engineOptions[0];
        return engine !== undefined && engine.kind !== "external";
    });
}

export function getMatchNnueSelections(
    sides: Record<Player, SideSetting>,
    engineOptions: Pick<EngineOption, "id" | "kind">[],
    selections: Record<Player, NnueSelection>,
): NnueSelection[] {
    return getBuiltinEngineSides(sides, engineOptions).map((side) => selections[side]);
}

/**
 * useGameControls の props
 */
interface UseGameControlsProps {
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
    /** 時計が成り立たず始められないときの理由 */
    startTimeProblem?: string | null;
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
    ensureMatchNnue: (selections: NnueSelection[], signal?: AbortSignal) => Promise<boolean>;
    /** 自動の AI の選択が決まるのを待つ。省略時はいまの選択を使う */
    waitForNnueSelection?: (
        targets: readonly Player[],
    ) => Promise<{ sente: NnueSelection; gote: NnueSelection }>;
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
    /** この対局を始めたときの手数を控える */
    setMatchStartPly: Dispatch<SetStateAction<number>>;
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
    resumeAutoPlay: (waitForQuitConfirmation?: QuitConfirmationWait) => Promise<void>;
    /** 進行中の開始を打ち切る。局面や棋譜を差し替えるときに呼ぶ */
    abortPendingStart: () => void;
    /** 進行中の開始を打ち切り、それが局面や時計を書き換えなくなるまで待つ */
    cancelPendingStart: () => Promise<void>;
    /** 検討モードを開始する */
    handleStartReview: () => Promise<boolean>;
    /** 編集済み局面を確定する */
    finalizeEditedPosition: () => Promise<boolean>;
    /** 検討モードから編集モードに移行する */
    handleEnterEditMode: () => Promise<void>;
    /** 平手初期局面にリセットする */
    handleResetToStartpos: () => Promise<void>;
}

type QuitConfirmationWait = (signal: AbortSignal) => Promise<void> | undefined;

/**
 * 対局制御を管理するカスタムフック
 *
 * 対局状態遷移（editing → playing → paused → reviewing）を制御する
 */
export function useGameControls({
    positionRef,
    navigation,
    isMatchRunning,
    isPaused,
    isEditMode,
    positionReady,
    startTimeProblem,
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
    waitForNnueSelection,
    clearLegalCache,
    refreshStartSfen,
    setIsMatchRunning,
    setIsPaused,
    setIsEditMode,
    setMatchStartPly,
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
    setEditPromoted,
    setEditOwner,
    setEditPieceType,
}: UseGameControlsProps): UseGameControlsReturn {
    // 非同期処理の二重実行防止用フラグ
    const isTransitioningRef = useRef(false);
    // 進行中の開始の試み。準備（評価関数の確認・エンジンの初期化・タブが表に戻るのを待つ）の途中で
    // 一時停止・対局をやめる・画面を離れると打ち切り、古い試みに局面や時計を動かさせない。
    const startAttemptRef = useRef<{ controller: AbortController; done: Promise<void> } | null>(
        null,
    );
    useEffect(() => () => startAttemptRef.current?.controller.abort(), []);
    /** 進行中の開始の試みを打ち切る（局面や棋譜を差し替える側が、待たずに呼ぶ）。 */
    const abortPendingStart = () => startAttemptRef.current?.controller.abort();
    // 準備を待つ間にも手送りやパス権の設定の変更ができるので、対局を動かす時点の値を見る。
    const { currentPly } = navigation.state;
    const rootRights = rootPassRights(navigation);
    const latestRef = useRef({ currentPly, rootRights, startSfen, passRightsSettings });
    useEffect(() => {
        latestRef.current = { currentPly, rootRights, startSfen, passRightsSettings };
    }, [currentPly, rootRights, startSfen, passRightsSettings]);

    /**
     * 編集済み局面を確定する
     */
    const finalizeEditedPosition = async (signal?: AbortSignal) => {
        if (isMatchRunning) return false;
        const current = positionRef.current;
        setBasePosition(clonePositionState(current));
        setInitialBoard(cloneBoard(current.board));
        // SFENを取得して棋譜ツリーをリセット（編集した持ち駒情報を反映）
        try {
            const newSfen = await refreshStartSfen(current);
            if (signal?.aborted) return false;
            navigation.reset(current, newSfen);
            // 続けて対局を始めるとき、画面への反映を待たずに新しい棋譜を見せる。
            latestRef.current = {
                ...latestRef.current,
                currentPly: 0,
                rootRights: current.passRights,
                startSfen: newSfen,
            };
            clearLegalCache();
            setIsEditMode(false);
            return true;
        } catch {
            setMessage({ text: t("match.matchControls.confirmPositionError"), type: "error" });
            return false;
        }
    };

    /**
     * 対局を一時停止する
     */
    const pauseAutoPlay = async () => {
        abortPendingStart();
        setIsMatchRunning(false);
        setIsPaused(true);
        stopTicking();
        await stopAllEngines();
    };

    /**
     * 一時停止中から編集モードに移行する
     */
    const enterEditModeFromPaused = () => {
        abortPendingStart();
        setIsPaused(false);
        setIsEditMode(true);
    };

    /** 進行中の開始の試みを打ち切り、それが局面や時計を書き換えなくなるまで待つ。 */
    const cancelPendingStart = async () => {
        const attempt = startAttemptRef.current;
        if (!attempt) return;
        attempt.controller.abort();
        await attempt.done;
    };

    /**
     * 対局を開始/再開する
     */
    const resumeAutoPlay = async (waitForQuitConfirmation?: QuitConfirmationWait) => {
        if (isTransitioningRef.current) {
            console.warn("Already transitioning, ignoring duplicate resumeAutoPlay call");
            return;
        }

        isTransitioningRef.current = true;
        const controller = new AbortController();
        const { signal } = controller;
        let finish = () => {};
        const done = new Promise<void>((resolve) => {
            finish = resolve;
        });
        const attempt = { controller, done };
        startAttemptRef.current = attempt;
        try {
            if (!positionReady) return;
            // 玉の無い側がある・二歩など、対局として成り立たない局面は編集や SFEN の読み込みで作れる
            // （準備を待つ間にも局面を読み込めるので、対局を動かす直前にもう一度確かめる）
            const refuseUnplayable = (): boolean => {
                const reason = matchStartProblem(positionRef.current)?.text ?? startTimeProblem;
                if (!reason) return false;
                setMessage({ text: reason, type: "warning" });
                return true;
            };
            if (refuseUnplayable()) return;

            // 承認待ち・ダウンロード中には局面や棋譜、時計を変更しない。
            // 一覧の取得中に押されても、内蔵AIを使う側は自動の選択が決まってから確かめる
            // （確かめた AI のままエンジンを準備する）。内蔵AIを使わない対局は待たない。
            // 待つ間に開始をやめたら、選択が決まるのを待たずに終える。
            const builtinSides = getBuiltinEngineSides(sides, engineOptions);
            const current = { sente: senteNnueSelection, gote: goteNnueSelection };
            const decided =
                builtinSides.length > 0 && waitForNnueSelection
                    ? await Promise.race([
                          waitForNnueSelection(builtinSides),
                          new Promise<null>((resolve) =>
                              signal.addEventListener("abort", () => resolve(null), {
                                  once: true,
                              }),
                          ),
                      ])
                    : current;
            if (!decided || signal.aborted) return;
            const selections = getMatchNnueSelections(sides, engineOptions, decided);
            if (!(await ensureMatchNnue(selections, signal)) || signal.aborted) return;
            matchEndedRef.current = false;

            // 編集モードからの再開：棋譜をリセットして新しい対局を開始
            if (isEditMode && !isPaused && !(await finalizeEditedPosition(signal))) return;
            if (signal.aborted) return;

            // 時計を動かす前にエンジンを初期化しておく（一時停止したときにエンジンは破棄されている）。
            // WASM init / NNUE ロードの時間を、手番の側の秒読みから差し引かせない。
            const prepared = await prepareEngines();
            if (signal.aborted) return;
            if (!prepared) {
                setMessage({ text: t("match.matchControls.engineInitError"), type: "error" });
                return;
            }
            // 隠れたタブでは利用者が盤を見ていないので、表に戻るまで持ち時間を減らし始めない。
            let confirmation: ReturnType<QuitConfirmationWait>;
            do {
                if (!(await whenDocumentVisible(signal)) || signal.aborted) return;
                confirmation = waitForQuitConfirmation?.(signal);
                if (confirmation) await confirmation;
            } while (confirmation);
            if (refuseUnplayable()) return;

            const latest = latestRef.current;
            if (isPaused) {
                setIsPaused(false);
                // 対局を始めた局面より前へ戻って再開したら、そこからの対局になる。
                setMatchStartPly((startPly) => Math.min(startPly, latest.currentPly));
            } else {
                let startPly = latest.currentPly;
                // パス権は、この対局の設定の回数で始める。局面に残った前の対局や前の設定の回数は使わない。
                // 始められなかったときに残さないよう、対局を動かす直前に入れる。
                const passRights = {
                    sente: latest.passRightsSettings.senteInitialCount,
                    gote: latest.passRightsSettings.goteInitialCount,
                };
                // 棋譜の途中から指し継ぐとき、その棋譜が同じ回数で始まっていれば、残りの回数ごと引き継ぐ。
                const continuesRecord = isSamePassRights(latest.rootRights, passRights);
                if (latest.passRightsSettings.enabled && !continuesRecord) {
                    const updatedPosition = { ...positionRef.current, passRights };
                    // ナビゲーションのルートノードをパス権付きの局面で更新する。
                    // 棋譜の途中の局面から始めるとき（読み込んだ・引き継いだ棋譜）は、いまの局面を
                    // 新しい開始局面にする。開始局面を元のままにすると、棋譜の手順を捨てたあとの
                    // ルート（いまの局面）と食い違い、合法手の判定が元の開始局面から行われてしまう。
                    const rootSfen =
                        startPly > 0 ? await refreshStartSfen(updatedPosition) : latest.startSfen;
                    if (signal.aborted) return;
                    setPosition(updatedPosition);
                    positionRef.current = updatedPosition;
                    navigation.reset(updatedPosition, rootSfen);
                    startPly = 0;
                }
                setMatchStartPly(startPly);
            }

            setIsMatchRunning(true);
            turnStartTimeRef.current = Date.now();
            startTicking(positionRef.current.turn);
        } finally {
            if (startAttemptRef.current === attempt) startAttemptRef.current = null;
            isTransitioningRef.current = false;
            finish();
        }
    };

    /**
     * 検討モードを開始する
     */
    const handleStartReview = async () => {
        if (!positionReady) return false;
        abortPendingStart();
        return !isEditMode || (await finalizeEditedPosition());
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
                setMessage({ text: t("match.matchControls.enterEditModeError"), type: "error" });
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
                setEditPromoted(false);
                setEditOwner("sente");
                setEditPieceType(null);
                clearLegalCache();
                turnStartTimeRef.current = Date.now();
            } catch (error) {
                setMessage({
                    text: t("match.positionEditor.resetError", { error: String(error) }),
                    type: "error",
                });
            }
        } finally {
            isTransitioningRef.current = false;
        }
    };

    return {
        pauseAutoPlay,
        enterEditModeFromPaused,
        resumeAutoPlay,
        abortPendingStart,
        cancelPendingStart,
        handleStartReview,
        finalizeEditedPosition,
        handleEnterEditMode,
        handleResetToStartpos,
    };
}
