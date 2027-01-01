import {
    applyMoveWithState,
    deriveLastMove,
    getPositionService,
    type PieceType,
    type Player,
    type PositionState,
    type Square,
} from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type {
    AiSupportSettings,
    ErrorCode,
    GameResult,
    RoomClient,
    Seat,
    SnapshotPayload,
} from "@shogi/match-client";
import type { ReactElement } from "react";
import { useEffect, useEffectEvent, useReducer, useRef, useState } from "react";
import { useScreenWakeLock } from "../hooks/useScreenWakeLock";
import { useShogiSound } from "../hooks/useShogiSound";
import { Button } from "./button";
import { NnueLibraryDialog } from "./nnue-library/NnueLibraryDialog";
import type { NnueAccountStore } from "./nnue-library/types";
import {
    clockStop,
    exportGameKif,
    isUnlimitedTimeControl,
    matchingMoveElapsedMs,
} from "./online-game-state";
import { AnalysisSummaryBar } from "./online-game-view/AnalysisSummaryBar";
import { GameEndDialog } from "./online-game-view/GameEndDialog";
import { OnlineAiPanel } from "./online-game-view/OnlineAiPanel";
import { OnlineBoardNavigation } from "./online-game-view/OnlineBoardNavigation";
import { OnlineGameActions } from "./online-game-view/OnlineGameActions";
import { OnlineKifuList } from "./online-game-view/OnlineKifuList";
import { OnlineNoticeSlot } from "./online-game-view/OnlineNoticeSlot";
import type { OnlineAnalysis } from "./online-game-view/onlineAnalysis";
import { INITIAL_UI_STATE, uiReducer } from "./online-game-view/onlineGameUiState";
import { PlayerHeader, SpectatorCount } from "./online-game-view/PlayerHeader";
import { TakebackApprovalDialog } from "./online-game-view/TakebackPrompts";
import { useOnlineAiAnalysis } from "./online-game-view/useOnlineAiAnalysis";
import { useOnlineClock } from "./online-game-view/useOnlineClock";
import { useOnlineGameRoom } from "./online-game-view/useOnlineGameRoom";
import { BottomSheet, focusSheet } from "./shogi-match/components/BottomSheet";
import { KIFU_NAV_STEP_TEN } from "./shogi-match/components/KifuNavigationToolbar";
import { type HandInfo, MobileBoardSection } from "./shogi-match/components/MobileBoardSection";
import { PCBoardContent } from "./shogi-match/components/PCBoardContent";
import { PvPreviewDialog } from "./shogi-match/components/PvPreviewDialog";
import { TabHeader } from "./shogi-match/components/TabHeader";
import { readStoredShowMoveTargets } from "./shogi-match/displaySettingsFields";
import { DISPLAY_SETTINGS_STORAGE_KEY } from "./shogi-match/hooks/useBoardPattern";
import { useStoredString } from "./shogi-match/hooks/useLocalStorage";
import {
    ONLINE_TALL_QUERY,
    ONLINE_THREE_COLUMNS_QUERY,
    ONLINE_TWO_COLUMNS_QUERY,
    useMediaQuery,
} from "./shogi-match/hooks/useMediaQuery";
import { useMoveDrag } from "./shogi-match/hooks/useMoveDrag";
import { useMoveDisplayNotation } from "./shogi-match/hooks/useMoveNotation";
import { useStableBoardMaxWidth } from "./shogi-match/play/useStableBoardMaxWidth";
import type { PromotionSelection, Selection } from "./shogi-match/types";
import { formatRecordMove, normalizeEngineMateScore } from "./shogi-match/utils/kifFormat";
import { computeMoveShadow } from "./shogi-match/utils/moveShadow";
import { boardToGrid } from "./shogi-match/utils/positionUtils";
import { determinePromotion } from "./shogi-match/utils/promotionLogic";

const BOARD_DISPLAY_SETTINGS = {
    highlightLastMove: true,
    squareNotation: "none" as const,
    showBoardLabels: true,
};

/** 盤・持ち駒の列と、盤の左右の段・筋のラベルと枠の高さ */
const BOARD_HEIGHT_CLASS = "h-[calc(var(--shogi-cell-size)*9+43px)]";
const MIN_BOARD_HEIGHT_CLASS = "min-h-[calc(var(--shogi-cell-size)*9+43px)]";
const BOARD_WIDTH_CLASS = "w-[calc(var(--shogi-cell-size)*10.6+89px)]";
/** マスが端数の大きさだと、盤の線の太さがそろわない */
const CELL_SIZE_CLASS =
    "[--shogi-cell-size:var(--online-cell-fit)] supports-[width:round(down,1px,1px)]:[--shogi-cell-size:round(down,var(--online-cell-fit),1px)]";
/**
 * 盤の横に列を置く並び。盤が画面の高さと、残りの列を除いた幅に収まる大きさにする。100vw は縦の
 * スクロールバーを含むので、バーが場所を取らない横向きのスマホのほかは、その幅も引く
 */
const COLUMN_LAYOUTS = {
    three: {
        cell: "[--online-cell-fit:clamp(28px,min(calc((100svh-78px)/9),calc((100vw-665px)/10.6)),72px)]",
        actionGap: 8,
        header: "stacked",
    },
    two: {
        cell: "[--online-cell-fit:clamp(28px,min(calc((100svh-78px)/9),calc((100vw-328px)/10.6)),72px)] [@media(max-height:480px)]:[--online-cell-fit:clamp(28px,min(calc((100svh-78px)/9),calc((100vw-313px)/10.6)),72px)]",
        actionGap: 4,
        header: "stacked",
    },
} as const;
const ACTION_HEIGHT = 40;
/**
 * 縦向きのタブレット。盤と駒台を幅いっぱいに出し、対局者・知らせの枠・操作を上下に積む。
 * 263px は、その高さに余白と盤の座標の行を足したもの
 */
const TALL_CELL_CLASS =
    "[--online-cell-fit:clamp(28px,min(calc((100svh-263px)/9),calc((100vw-121px)/10.6)),72px)]";

/** 縦向きのスマホで、盤と持ち駒のほかに要る高さ（名前の行 2 つ・知らせの枠・操作の行・間と上の余白） */
const STACKED_FIXED_HEIGHT = 184;
const STACKED_MIN_CELL = 26;

/** 縦向きのスマホで、盤の幅から画面全体に要る高さを出す。持ち駒の段は駒の大きさに合わせて伸びる */
function stackedHeight(boardWidth: number): number {
    const cell = Math.floor((boardWidth - 33) / 9);
    return STACKED_FIXED_HEIGHT + 2 * Math.max(34, 0.8 * cell + 10) + 9 * cell + 30;
}

/** 待ったが期限で消えた知らせを出すまでの間。相手の着手で消えたときは、すぐ後に着手が届く */
const NO_RESPONSE_DELAY_MS = 300;
const NOTICE_DURATION_MS = 5000;

// サーバーに拒否された操作のうち、利用者がやり直せるものだけ案内する
function rejectedCommandNotice(code: ErrorCode, seat: Seat): string | null {
    if (code === "DESYNC") {
        return t("onlineGame.match.positionChangedError");
    }
    if (code === "ANALYSIS_LIMIT_EXCEEDED") {
        return t("onlineGame.room.analysisLimitError");
    }
    // 対局者の席でこのエラーになるのは、同じ席を後から開いた別の接続が操作している場合か、
    // この接続が席に結び付いていない場合。画面からはどちらか区別できないので断定しない
    if (code === "SPECTATOR_FORBIDDEN" && seat !== "s") {
        return t("onlineGame.notice.otherWindowMessage");
    }
    return null;
}

function focusOpener(event: Event, opener: HTMLButtonElement | null): void {
    event.preventDefault();
    opener?.focus({ preventScroll: true });
}

// ─── メインコンポーネント ──────────────────────────────────────────────────────

interface OnlineGameViewProps {
    client: RoomClient;
    snapshot: SnapshotPayload;
    seat: Seat;
    roomId: string;
    analysis?: OnlineAnalysis;
    manifestUrl?: string;
    nnueAccount?: NnueAccountStore;
    /** 配布 AI のアイコンが無いときに使う画像 */
    aiIconUrl?: string;
    onStartReview?: (data: {
        sfen: string;
        moves: string[];
        analysisMarkers: Array<{ seat: "b" | "w"; ply: number }>;
        gameRecordId: string | null;
        moveElapsedMs?: number[];
        playerNames: { b: string; w: string };
        result: GameResult;
    }) => void;
    onExit?: () => void;
    /** 参加した席のまま、サーバーが必ず snapshot を返す要求を送る。送る手段が無ければ false */
    requestFullSnapshot?: () => boolean;
}

export function OnlineGameView({
    client,
    snapshot,
    seat,
    roomId,
    analysis,
    manifestUrl,
    nnueAccount,
    aiIconUrl,
    onStartReview,
    onExit,
    requestFullSnapshot,
}: OnlineGameViewProps): ReactElement {
    const moveNotation = useMoveDisplayNotation();
    // ─── AI サポート設定 ─────────────────────────────────────────────────────
    const aiSupport = snapshot.settings.aiSupport as AiSupportSettings | null;
    const unlimitedClock = isUnlimitedTimeControl(snapshot.settings.timeControl);
    const myAiSettings = seat !== "s" && aiSupport ? aiSupport[seat === "b" ? "b" : "w"] : null;

    // ─── UI インタラクション状態（useReducer） ───────────────────────────────
    const [uiState, dispatchUI] = useReducer(uiReducer, INITIAL_UI_STATE);
    const {
        selectedSquare,
        selectedHand,
        legalMoves,
        promoteDialog,
        navIndex,
        aiSheetOpen,
        kifuSheetOpen,
        endDialogClosed,
    } = uiState;

    // ─── サーバーに拒否された操作の案内 ──────────────────────────────────────

    // 同じ案内が続いたときも表示時間を数え直せるよう、文言を毎回新しいオブジェクトで持つ
    const [commandNotice, setCommandNotice] = useState<{ text: string } | null>(null);

    // 詰みの申告を拒まれた局面の指し手。指せる手も無いまま止まらないよう、局面が変わるか
    // 終局するまで案内を出し続ける
    const [checkmateRejectedMoves, setCheckmateRejectedMoves] = useState<string | null>(null);
    // 詰みの申告を拒まれた局面の指し手。サーバーと食い違ったまま申告と拒否を繰り返さないよう、
    // その局面では申告し直さない。届かなかった申告は再接続後に送り直せるよう、送っただけでは記録しない
    const checkmateRejectedMovesRef = useRef<string | null>(null);
    // 「何回でも」の席の解析の届け出の番号
    const recordMsgIdRef = useRef<number | null>(null);
    const { playSound } = useShogiSound();

    // ─── ルームの購読と対局の状態 ────────────────────────────────────────────
    const {
        gameState,
        connection,
        loadFailed,
        startSfenRef,
        movesRef,
        gameRecordIdRef,
        appliedEventIdRef,
        connectionEpochRef,
        positionVersionRef,
        withdrawTakeback,
    } = useOnlineGameRoom({
        client,
        snapshot,
        seat,
        roomId,
        myAiSettings,
        requestFullSnapshot,
        onPositionReset: () => dispatchUI({ type: "resync_received" }),
        onMoveApplied: (usi, nextTurn) => {
            dispatchUI({ type: "move_received" });
            // 自分の席が着手後の手番 = 相手が指した
            const isOpponentMove = seat !== "s" && nextTurn === seat;
            if (usi === "pass") {
                playSound("pass");
            } else if (isOpponentMove || seat === "s") {
                playSound("move_opponent");
            } else {
                playSound("move_self");
            }
        },
        onCommandRejected: (code, appliedMovesKey, clientMsgId) => {
            // 手元の解析は届け出の答えを待たずに進むので、記録できなくても利用者にできることは無い
            if (clientMsgId !== undefined && clientMsgId === recordMsgIdRef.current) return;
            const text = rejectedCommandNotice(code, seat);
            if (text) {
                setCommandNotice({ text });
            }
            if (code === "CHECKMATE_NOT_CONFIRMED") {
                // 申告の判定と同じ指し手列で記録する。案内は描画中の usiMovesKey と比べるが、
                // どちらも適用し終えた指し手列から作るので一致する
                checkmateRejectedMovesRef.current = appliedMovesKey;
                setCheckmateRejectedMoves(usiMovesKey);
            }
        },
    });
    const {
        position,
        positionHistory,
        turn,
        clockState,
        gameResult,
        offlineSeats,
        spectators,
        passRights,
        myAnalysisRemaining,
        analysisLog,
        usiMoveLog,
        pendingTakeback,
        takebackOutcome,
    } = gameState;

    // 相手の知らないところで解析を使えないよう、「AI サポート」なしの部屋の対局者には終局まで出さない
    const canUseAnalysis =
        Boolean(aiSupport || analysis) && (seat === "s" || gameResult !== null || !!aiSupport);
    const [rightTab, setRightTab] = useState<"kifu" | "ai">(
        aiSupport || (analysis && seat === "s") ? "ai" : "kifu",
    );

    // 待ったが成立しなかったことは、少しの間だけ知らせる
    const [shownOutcome, setShownOutcome] = useState<typeof takebackOutcome>(null);
    useEffect(() => {
        if (!takebackOutcome) return;
        const showTimerId = setTimeout(
            () => setShownOutcome(takebackOutcome),
            takebackOutcome.kind === "noResponse" ? NO_RESPONSE_DELAY_MS : 0,
        );
        const hideTimerId = setTimeout(() => setShownOutcome(null), NOTICE_DURATION_MS);
        return () => {
            clearTimeout(showTimerId);
            clearTimeout(hideTimerId);
        };
    }, [takebackOutcome]);

    // 自分の手番か
    const myPlayer: Player | null = seat === "b" ? "sente" : seat === "w" ? "gote" : null;
    const isMyTurn =
        myPlayer !== null &&
        ((turn === "b" && myPlayer === "sente") || (turn === "w" && myPlayer === "gote"));
    const isSpectator = seat === "s";
    // つながっていない間に送った操作は RoomClient が捨てる。再接続した直後も、サーバーの
    // 局面を反映し終えるまでは古い局面を見て選んだ操作になるので受け付けない
    const canSend = connection.state === "connected";
    // 接続の知らせに譲っている間は数えない。見せる前に消えると、指し手が届いていないと分からない
    const commandNoticeCovered = !canSend && gameResult === null;
    useEffect(() => {
        if (!commandNotice || commandNoticeCovered) return;
        const timerId = setTimeout(() => setCommandNotice(null), NOTICE_DURATION_MS);
        return () => clearTimeout(timerId);
    }, [commandNotice, commandNoticeCovered]);

    // 対局中（観戦中も）は、相手の手を待つ間に画面が消えてロックされないようにする。つながり直せない
    // （再読み込みやトップへ戻る案内を出している）間は、消灯を止めない。
    useScreenWakeLock(
        !gameResult && (connection.state === "connected" || connection.state === "reconnecting"),
    );
    const canPlay = isMyTurn && canSend;

    const totalPly = Math.max(0, positionHistory.length - 1);
    // 対局中は自分の手番が来たら最新の盤面を見せる。
    const effectiveNavIndex = !gameResult && isMyTurn ? null : navIndex;
    const isRewound = effectiveNavIndex !== null;
    const currentPly = isRewound ? effectiveNavIndex : totalPly;
    // 表示用局面: 巻き戻し中は履歴局面、それ以外はライブ局面
    const displayPosition = isRewound ? (positionHistory[effectiveNavIndex] ?? null) : position;

    const usiMovesKey = usiMoveLog.map((entry) => entry.usi).join(" ");
    const showsCheckmateRejected = !gameResult && checkmateRejectedMoves === usiMovesKey;

    // ─── 合法手の取得 ────────────────────────────────────────────────────────

    // 指し手列は取りに行く時点で反映し終えたものを読む
    const fetchLegalMoves = useEffectEvent(
        (options: { passRights?: { sente: number; gote: number } }): Promise<string[]> =>
            getPositionService().getLegalMoves(startSfenRef.current, movesRef.current, options),
    );
    const declareCheckmateIfNoMoves = useEffectEvent((moves: string[]): void => {
        // 合法手が0 = 自分が詰まされている → サーバーに通知
        const movesKey = movesRef.current.join(" ");
        if (moves.length === 0 && checkmateRejectedMovesRef.current !== movesKey) {
            client.checkmate({ eventId: appliedEventIdRef.current });
        }
    });

    useEffect(() => {
        // 巻き戻し中は合法手を表示しない
        // passRightsOption は try/catch の外で計算する（React Compiler の制約）
        // エンジンは渡したパス権を開始時の回数として棋譜を再生し、その中のパスで減らすので、
        // 残り回数ではなく部屋の初期値を渡す。残り回数を渡すと使ったパスを二重に引く
        const initialPassRights = passRights
            ? snapshot.settings.passRights?.initialCount
            : undefined;
        const passRightsOption =
            initialPassRights !== undefined
                ? { passRights: { sente: initialPassRights, gote: initialPassRights } }
                : {};
        let cancelled = false;
        void (async () => {
            // position に依存させる: 手番が変わらないまま局面だけ変わる再同期でも、
            // 反映し終えた局面の合法手を取り直す
            if (position && canPlay && !gameResult && !isRewound) {
                try {
                    const moves = await fetchLegalMoves(passRightsOption);
                    if (cancelled) return;
                    dispatchUI({ type: "set_legal_moves", moves });
                    declareCheckmateIfNoMoves(moves);
                } catch {
                    if (!cancelled) {
                        dispatchUI({ type: "set_legal_moves", moves: [] });
                    }
                }
            } else {
                dispatchUI({ type: "set_legal_moves", moves: [] });
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [canPlay, gameResult, isRewound, passRights, position, snapshot.settings.passRights]);

    // 選びかけた手は、終局した後に選び終えても指せない
    const isGameOver = gameResult !== null;
    useEffect(() => {
        if (isGameOver) dispatchUI({ type: "game_ended" });
    }, [isGameOver]);

    // ─── 棋譜ナビゲーションハンドラ ───────────────────────────────────────────

    const handleNavBack = () => {
        const cur = navIndex !== null ? navIndex : positionHistory.length - 1;
        dispatchUI({ type: "set_nav_index", index: Math.max(0, cur - 1) });
    };

    const handleNavForward = () => {
        if (navIndex === null) return;
        const next = navIndex + 1;
        // 最新局面に追いついたらライブ追従モードに戻す
        dispatchUI({
            type: "set_nav_index",
            index: next >= positionHistory.length - 1 ? null : next,
        });
    };

    const handleNavBackTen = () => {
        const cur = navIndex !== null ? navIndex : positionHistory.length - 1;
        dispatchUI({ type: "set_nav_index", index: Math.max(0, cur - KIFU_NAV_STEP_TEN) });
    };

    const handleNavForwardTen = () => {
        if (navIndex === null) return;
        const next = navIndex + KIFU_NAV_STEP_TEN;
        // 最新局面に追いついたらライブ追従モードに戻す
        dispatchUI({
            type: "set_nav_index",
            index: next >= positionHistory.length - 1 ? null : next,
        });
    };

    const handleNavStart = () => dispatchUI({ type: "set_nav_index", index: 0 });
    const handleNavEnd = () => dispatchUI({ type: "set_nav_index", index: null });

    // ─── 指し手送信 ──────────────────────────────────────────────────────────

    const sendMove = async (usi: string): Promise<void> => {
        dispatchUI({ type: "clear_selection" });
        if (!position || !canSend || gameResult) return;
        const positionVersion = positionVersionRef.current;
        const epoch = connectionEpochRef.current;
        // パス手は局面変化なし（手番のみ交代）。PositionState に passRights がないため
        // applyMoveWithState は使わず、手番を反転した局面の SFEN を生成する
        const nextPos =
            usi === "pass"
                ? {
                      ...position,
                      turn: (position.turn === "sente" ? "gote" : "sente") as "sente" | "gote",
                  }
                : applyMoveWithState(position, usi).next;
        const nextSfen = await getPositionService().boardToSfen(nextPos);
        // 変換を待つ間に切断や局面の更新があると、古い局面の SFEN を送ることになる
        if (connectionEpochRef.current !== epoch) {
            setCommandNotice({ text: t("onlineGame.match.moveSendError") });
            return;
        }
        if (positionVersionRef.current !== positionVersion) {
            setCommandNotice({ text: t("onlineGame.match.positionChangedError") });
            return;
        }
        // 局面が変わっていなければ、その間に進んだイベント番号で送っても同じ局面を指す
        client.move({ eventId: appliedEventIdRef.current, usi, sfen: nextSfen });
    };

    // ─── 盤面クリック処理 ────────────────────────────────────────────────────

    const selection: Selection | null = selectedSquare
        ? { kind: "square", square: selectedSquare }
        : selectedHand
          ? { kind: "hand", piece: selectedHand }
          : null;

    function handleBoardSelect(squareId: string, shiftKey = false, picked = selection): void {
        if (!canPlay || gameResult || !position) return;

        // 成り・不成の札の外を押したら、選びかけた手をやめるだけにする
        if (promoteDialog) {
            dispatchUI({ type: "clear_selection" });
            return;
        }

        // 持ち駒を選択中の場合 → ドロップ
        if (picked?.kind === "hand") {
            // 合法手は小文字 USI 形式（例: "P*7f"）。squareId は小文字
            const usi = `${picked.piece}*${squareId}`;
            if (legalMoves.includes(usi)) {
                void sendMove(usi);
            } else {
                dispatchUI({ type: "clear_selection" });
            }
            return;
        }

        // 盤上の駒を選択中の場合 → 移動
        if (picked) {
            const from = picked.square;
            if (from === squareId) {
                dispatchUI({ type: "select_square", squareId: null });
                return;
            }
            // 合法手は小文字 USI 形式（例: "7g7f", "7g7f+"）
            // from / squareId はマス ID（小文字）なのでそのまま使用
            const to = squareId;
            const usiBase = `${from}${to}`;
            const usiPromote = `${usiBase}+`;

            const canMove = legalMoves.some((m) => m === usiBase || m === usiPromote);
            if (!canMove) {
                // 別の自分の駒を選択
                const piece = position.board[squareId as keyof typeof position.board];
                if (
                    piece &&
                    ((piece.owner === "sente" && myPlayer === "sente") ||
                        (piece.owner === "gote" && myPlayer === "gote"))
                ) {
                    dispatchUI({ type: "select_square", squareId });
                } else {
                    dispatchUI({ type: "select_square", squareId: null });
                }
                return;
            }

            const promotion = determinePromotion(new Set(legalMoves), from, to);

            if (promotion === "forced" || (promotion === "optional" && shiftKey)) {
                void sendMove(usiPromote);
            } else if (promotion === "optional") {
                dispatchUI({
                    type: "open_promote_dialog",
                    dialog: { from, to: squareId, usi: usiBase },
                });
            } else {
                void sendMove(usiBase);
            }
            return;
        }

        // 新たに駒を選択
        const piece = position?.board[squareId as keyof typeof position.board];
        if (
            piece &&
            ((piece.owner === "sente" && myPlayer === "sente") ||
                (piece.owner === "gote" && myPlayer === "gote"))
        ) {
            dispatchUI({ type: "select_square", squareId });
        }
    }

    function handleHandSelect(pieceType: PieceType): void {
        if (!canPlay || gameResult || isRewound) return;
        dispatchUI({
            type: "select_hand",
            pieceType: selectedHand === pieceType ? null : pieceType,
        });
        dispatchUI({ type: "select_square", squareId: null });
    }

    // ─── 投了 ────────────────────────────────────────────────────────────────

    function handleResign(): void {
        if (!canPlay || !position) return;
        client.resign({ eventId: appliedEventIdRef.current });
    }

    // ─── 待った ───────────────────────────────────────────────────────────────

    function handleTakebackRequest(): void {
        client.takebackRequest({ eventId: appliedEventIdRef.current });
    }

    function handleTakebackResponse(accept: boolean): void {
        client.takebackResponse({ eventId: appliedEventIdRef.current, accept });
    }

    // ─── AI 解析 ─────────────────────────────────────────────────────────────

    const {
        analysisNeedsServer,
        awaitingUse,
        requestAnalysis,
        analyzedPosition,
        isAnalysisCurrent,
        pvPreviewMove,
        setPvPreviewMove,
        nnueSelection,
        setNnueSelection,
    } = useOnlineAiAnalysis({
        analysis,
        client,
        seat,
        myAiSettings,
        remaining: myAnalysisRemaining,
        isGameOver: gameResult !== null,
        canSend,
        viewed: {
            position: displayPosition,
            turn: isRewound ? (displayPosition?.turn === "gote" ? "w" : "b") : turn,
            rewoundPly: effectiveNavIndex,
            movesKey: isRewound
                ? usiMoveLog
                      .slice(0, effectiveNavIndex)
                      .map((entry) => entry.usi)
                      .join(" ")
                : usiMovesKey,
        },
        startSfenRef,
        movesRef,
        appliedEventIdRef,
        onUseRefused: (reason) => {
            if (reason === "lost") {
                setCommandNotice({ text: t("onlineGame.match.analysisNotStartedError") });
            }
            // わけは盤の下の知らせの枠に出るので、上に重なるシートを閉じて見せる
            dispatchUI({ type: "set_ai_sheet_open", open: false });
        },
    });
    // 答えを待つ間も押したことが分かるよう、解析中と同じ見せ方にする。前の候補は残す
    const isAnalyzing = awaitingUse || (analysis?.isAnalyzing ?? false);
    const analysisSign = analyzedPosition?.turn === "w" ? -1 : 1;
    const topMoves = (analysis?.topMoves ?? []).map((move) => ({
        ...move,
        cp: move.cp === undefined ? undefined : move.cp * analysisSign,
        mate: normalizeEngineMateScore(move.mate, analysisSign),
    }));
    const [nnueManagerOpen, setNnueManagerOpen] = useState(false);
    const threeColumns = useMediaQuery(ONLINE_THREE_COLUMNS_QUERY);
    const twoColumns = useMediaQuery(ONLINE_TWO_COLUMNS_QUERY);
    const tall = useMediaQuery(ONLINE_TALL_QUERY);
    const columns = threeColumns ? COLUMN_LAYOUTS.three : twoColumns ? COLUMN_LAYOUTS.two : null;
    const { maxWidth: stackedBoardMaxWidth } = useStableBoardMaxWidth(stackedHeight);
    // 行き先の印は、AI 対局・研究ノートの表示設定で切ったものをこの盤にも効かせる
    const storedDisplaySettings = useStoredString(DISPLAY_SETTINGS_STORAGE_KEY);
    const boardDisplaySettings = {
        ...BOARD_DISPLAY_SETTINGS,
        showMoveTargets: readStoredShowMoveTargets(storedDisplaySettings),
    };

    // ─── AI 手の盤面適用 ──────────────────────────────────────────────────────

    function handleApplyAiMove(usiMove: string): void {
        if (!position || !canPlay || gameResult) return;
        void sendMove(usiMove);
    }

    // 右の列に棋譜と解析を出せる幅になったら、同じ中身のシートは閉じる
    useEffect(() => {
        if (!threeColumns) return;
        dispatchUI({ type: "set_ai_sheet_open", open: false });
        dispatchUI({ type: "set_kifu_sheet_open", open: false });
    }, [threeColumns]);

    // ─── KIF ダウンロード ─────────────────────────────────────────────────────

    function handleDownloadKifu(): void {
        if (!generatedKif) return;
        const blob = new Blob([generatedKif], { type: "text/plain;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `game-${roomId}.kif`;
        a.click();
        URL.revokeObjectURL(url);
    }

    // ─── レンダリング ─────────────────────────────────────────────────────────

    const flipBoard = seat === "w";
    // 表示用盤面（巻き戻し中は履歴局面を使用、後手視点は反転）
    const grid = (() => {
        if (!displayPosition) return [];
        const g = boardToGrid(displayPosition.board);
        return flipBoard ? [...g].reverse().map((row) => [...row].reverse()) : g;
    })();
    const { timeControl } = snapshot.settings;
    const timeLimit = {
        mainMs: timeControl.initialMs,
        byoyomiMs: timeControl.type === "byoyomi" ? (timeControl.byoyomiMs ?? 0) : 0,
    };
    const clocks = useOnlineClock(clockState, timeLimit.byoyomiMs, clockStop(gameState));

    // 最後の指し手（ハイライト用）
    const lastMoveUsi = isRewound
        ? usiMoveLog[(effectiveNavIndex ?? 0) - 1]?.usi
        : usiMoveLog.at(-1)?.usi;
    const lastMove = deriveLastMove(lastMoveUsi);

    // モバイル用 ref（MobileBoardSection の必須 props のため）
    const boardSectionRef = useRef<HTMLDivElement | null>(null);

    // 成り選択状態（MobileBoardSection へ渡す用）
    const promotionSelection: PromotionSelection | null = (() => {
        if (!promoteDialog || !displayPosition || !canSend || gameResult) return null;
        if (!displayPosition.board[promoteDialog.from as Square]) return null;
        return { from: promoteDialog.from as Square, to: promoteDialog.to as Square };
    })();

    // 上下の持ち駒情報（MobileBoardSection へ渡す用）
    const topOwner: Player = flipBoard ? "sente" : "gote";
    const bottomOwner: Player = flipBoard ? "gote" : "sente";
    const topHand: HandInfo = {
        owner: topOwner,
        hand: displayPosition?.hands[topOwner] ?? ({} as PositionState["hands"]["sente"]),
        isActive: !isRewound && canPlay && myPlayer === topOwner,
        isAI: false,
    };
    const bottomHand: HandInfo = {
        owner: bottomOwner,
        hand: displayPosition?.hands[bottomOwner] ?? ({} as PositionState["hands"]["sente"]),
        isActive: !isRewound && canPlay && myPlayer === bottomOwner,
        isAI: false,
    };
    const onSquareSelect = !isRewound && canPlay && !isSpectator ? handleBoardSelect : () => {};
    const onCancelSelection =
        selectedSquare || selectedHand || promoteDialog
            ? () => dispatchUI({ type: "clear_selection" })
            : undefined;
    const onPromotionChoiceForMobile = (promote: boolean) => {
        if (!promoteDialog) return;
        void sendMove(promote ? `${promoteDialog.usi}+` : promoteDialog.usi);
    };

    // 成り・不成を選ぶ間も、動かす駒を選んだままに見せる（選択の札は、この駒の絵を使う）。
    const boardSelection =
        selection ??
        (promotionSelection
            ? ({ kind: "square", square: promotionSelection.from } as const)
            : null);
    // 選んでいる駒の影（マウスを乗せた行き先に出す）。合法手は自分の手番のあいだ既に持っている
    const moveShadow =
        displayPosition && !isRewound && canPlay && !isSpectator
            ? computeMoveShadow({
                  selection,
                  grid,
                  turn: displayPosition.turn,
                  legalMoves,
              })
            : null;

    const playerNames = {
        b: snapshot.players.b?.name ?? t("common.senteLabel"),
        w: snapshot.players.w?.name ?? t("common.goteLabel"),
    };

    // KIF テキスト（対局終了後のダウンロード・コピー用）
    const recordPlayerNames = {
        b: snapshot.players.b?.name ?? "先手",
        w: snapshot.players.w?.name ?? "後手",
    };
    const generatedKif = exportGameKif(gameState, snapshot.settings.startSfen, recordPlayerNames);

    // 答えるまで盤も案内も押せなくなるので、つながっていない間は出さない（再読み込みを押せるように）
    const showTakebackApproval =
        pendingTakeback !== null &&
        pendingTakeback.seat !== seat &&
        !isSpectator &&
        !gameResult &&
        canSend;
    const moveDrag = useMoveDrag({
        enabled:
            canPlay &&
            !gameResult &&
            !isRewound &&
            promotionSelection === null &&
            !showTakebackApproval,
        position,
        positionKey: usiMovesKey,
        setSelection: (picked) => {
            dispatchUI({
                type: "select_hand",
                pieceType: picked?.kind === "hand" ? picked.piece : null,
            });
            dispatchUI({
                type: "select_square",
                squareId: picked?.kind === "square" ? picked.square : null,
            });
        },
        onSquareSelect: handleBoardSelect,
        flipBoard,
    });
    const lastMoveEntry = usiMoveLog.at(-1);
    const positionBeforeLastMove = positionHistory.at(-2);
    const takebackMove =
        lastMoveEntry && positionBeforeLastMove
            ? formatRecordMove(
                  moveNotation,
                  lastMoveEntry.usi,
                  positionBeforeLastMove.turn,
                  positionBeforeLastMove.board,
              )
            : "";

    // ─── AI 解析の欄（右の列と BottomSheet で共通） ──────────────────────────
    const analysisRemaining =
        !gameResult && myAiSettings?.mode === "limited" ? (myAnalysisRemaining ?? 0) : null;
    const canAnalyzeNow =
        !isAnalyzing &&
        analysisRemaining !== 0 &&
        (gameResult !== null || ((isMyTurn || isSpectator) && (canSend || !analysisNeedsServer)));
    const handleAnalyze = (): void => {
        recordMsgIdRef.current = requestAnalysis();
    };
    const analyzeHintText =
        !gameResult && !isMyTurn && !isSpectator
            ? t("onlineGame.match.analysisWrongTurnHint")
            : !gameResult && !canSend && analysisNeedsServer
              ? t("onlineGame.match.analysisOfflineHint")
              : t("onlineGame.match.analysisHint");
    const analysisHeading = !analyzedPosition
        ? null
        : isAnalysisCurrent
          ? t("onlineGame.analysis.currentPositionHeading")
          : t("onlineGame.analysis.moveHeading", { ply: analyzedPosition.ply });
    const aiPanelContent = canUseAnalysis ? (
        <OnlineAiPanel
            remaining={analysisRemaining}
            isAnalyzing={isAnalyzing}
            topMoves={topMoves}
            canAnalyze={canAnalyzeNow}
            analyzeHint={analyzeHintText}
            onAnalyze={threeColumns ? handleAnalyze : undefined}
            resultHeading={analysisHeading}
            analysisBoard={analyzedPosition?.position.board ?? null}
            analysisTurn={analyzedPosition?.turn ?? "b"}
            nnueSelection={nnueSelection}
            onNnueSelectionChange={setNnueSelection}
            onOpenNnueManager={() => setNnueManagerOpen(true)}
            onApplyMove={
                canPlay && !gameResult && isAnalysisCurrent
                    ? (usiMove) => Promise.resolve(handleApplyAiMove(usiMove))
                    : undefined
            }
            onPreviewPv={analyzedPosition ? setPvPreviewMove : undefined}
        />
    ) : null;

    const kifuPanelContent = (
        <OnlineKifuList
            moveNotation={moveNotation}
            usiMoveLog={usiMoveLog}
            positionHistory={positionHistory}
            currentPly={currentPly}
            disabled={!gameResult && !isSpectator}
            onSelectPly={(index) => dispatchUI({ type: "set_nav_index", index })}
        />
    );

    // ─── 盤のまわりの部品（どの並びでも同じもの） ────────────────────────────
    const controlsRef = useRef<HTMLDivElement | null>(null);
    const kifuButtonRef = useRef<HTMLButtonElement | null>(null);
    const analysisButtonRef = useRef<HTMLButtonElement | null>(null);
    // 待ったに答える箱が上に重なるあいだ、箱の縁から文やボタンの端だけが見えないようにする
    const coveredControlsClass = showTakebackApproval && "invisible";
    const partLayout = columns ? "grid" : "row";

    const bottomSeat = flipBoard ? "w" : "b";
    const playerHeader = (side: "b" | "w"): ReactElement => (
        <PlayerHeader
            layout={columns ? "stacked" : "row"}
            name={playerNames[side]}
            seat={side}
            isActive={!gameResult && turn === side}
            // 時間切れで負けた側は、秒読みも使い切っている
            clock={
                gameResult?.reason === "timeout" && gameResult.winner !== side
                    ? { mainMs: 0, byoyomiMs: 0 }
                    : clocks[side]
            }
            timeLimit={timeLimit}
            unlimited={unlimitedClock}
            isOffline={offlineSeats.has(side)}
            passRightsCount={gameResult ? undefined : passRights?.[side]}
            outcome={
                gameResult
                    ? gameResult.winner === side
                        ? "won"
                        : gameResult.winner === null
                          ? "draw"
                          : undefined
                    : undefined
            }
            spectators={!threeColumns && side === bottomSeat ? spectators : undefined}
        />
    );
    const topHeader = playerHeader(flipBoard ? "b" : "w");
    const bottomHeader = playerHeader(bottomSeat);

    const boardProps = {
        grid,
        flipBoard,
        lastMove,
        selection: boardSelection,
        moveShadow,
        promotionSelection,
        displaySettings: boardDisplaySettings,
        isEditModeActive: false,
        isMatchRunning: !gameResult,
        hideEmptyHandPieces: true,
        editFromSquare: null,
        candidateNote: null,
        onCancelSelection,
        onSquareSelect,
        onPromotionChoice: onPromotionChoiceForMobile,
        onHandSelect: handleHandSelect,
        ...moveDrag.handlers,
        topHand,
        bottomHand,
        handFrame: "outline",
    } as const;
    const positionLoading = (
        <p className="text-wafuu-sumi-light">{t("onlineGame.match.positionLoadingMessage")}</p>
    );

    // 対局中の対局者は手を戻せないので、手送りは観戦中と終局後だけ出す
    const showsNavigation = (isSpectator || gameResult !== null) && positionHistory.length > 0;
    const showsAnalysisBar =
        !threeColumns && !showsNavigation && canUseAnalysis && isAnalysisCurrent;
    const noticeSlot = (
        <OnlineNoticeSlot
            layout={partLayout}
            className={columns ? "h-[clamp(40px,calc(100svh-264px),88px)]" : "h-10"}
            connection={connection}
            isGameOver={gameResult !== null}
            loadFailed={loadFailed}
            commandNotice={commandNotice?.text ?? null}
            checkmateRejected={showsCheckmateRejected}
            takebackPending={!gameResult && !isSpectator && pendingTakeback?.seat === seat}
            takebackOutcome={
                shownOutcome && shownOutcome === takebackOutcome && shownOutcome.seat === seat
                    ? shownOutcome.kind
                    : null
            }
            onCancelTakeback={withdrawTakeback}
            onExit={onExit}
        >
            {showsNavigation ? (
                <OnlineBoardNavigation
                    layout={partLayout}
                    currentPly={currentPly}
                    totalPly={totalPly}
                    isRewound={isRewound}
                    onBack={handleNavBack}
                    onForward={handleNavForward}
                    onToStart={handleNavStart}
                    onToEnd={handleNavEnd}
                    onBackTen={handleNavBackTen}
                    onForwardTen={handleNavForwardTen}
                />
            ) : (
                showsAnalysisBar &&
                topMoves.length > 0 && (
                    <div className="flex h-full items-end">
                        <AnalysisSummaryBar
                            evalCp={topMoves[0]?.cp}
                            evalMate={topMoves[0]?.mate}
                            onOpen={() => dispatchUI({ type: "set_ai_sheet_open", open: true })}
                        />
                    </div>
                )
            )}
        </OnlineNoticeSlot>
    );

    const { takeback: takebackAllowed } = snapshot.settings;
    const sheetButtonCount = threeColumns ? 0 : aiSupport ? 2 : 1;
    const inPlayCount = 1 + (takebackAllowed ? 1 : 0) + (passRights ? 1 : 0) + sheetButtonCount;
    // 観戦中と終局後は、1 段目を 1 つのボタンで使う
    const leadRows = threeColumns ? 1 : 2;
    const actionRows = isSpectator ? leadRows : Math.max(Math.ceil(inPlayCount / 2), leadRows);
    const actions = (
        <div
            // 終局でボタンの段が減っても、上の知らせの枠を動かさない
            style={
                columns
                    ? {
                          minHeight:
                              actionRows * ACTION_HEIGHT + (actionRows - 1) * columns.actionGap,
                      }
                    : undefined
            }
        >
            <OnlineGameActions
                layout={partLayout}
                className={threeColumns ? "gap-2" : "gap-1"}
                play={
                    isSpectator || gameResult
                        ? undefined
                        : {
                              resign: {
                                  disabled: !canSend,
                                  isMyTurn,
                                  canResign: canPlay && position !== null,
                                  onResign: handleResign,
                              },
                              takeback: takebackAllowed
                                  ? {
                                        disabled:
                                            !canSend ||
                                            isMyTurn ||
                                            usiMoveLog.length === 0 ||
                                            pendingTakeback !== null,
                                        onRequest: handleTakebackRequest,
                                    }
                                  : undefined,
                              pass: passRights
                                  ? {
                                        disabled: !canSend || !legalMoves.includes("pass"),
                                        onPass: () => void sendMove("pass"),
                                    }
                                  : undefined,
                          }
                }
                onStopWatching={isSpectator && !gameResult ? onExit : undefined}
                result={
                    gameResult
                        ? {
                              dialogClosed: endDialogClosed,
                              onReopen: () =>
                                  dispatchUI({ type: "set_end_dialog_closed", closed: false }),
                          }
                        : undefined
                }
                onOpenKifu={
                    threeColumns
                        ? undefined
                        : () => dispatchUI({ type: "set_kifu_sheet_open", open: true })
                }
                kifuButtonRef={kifuButtonRef}
                analysis={
                    !threeColumns && canUseAnalysis
                        ? {
                              remaining: analysisRemaining,
                              buttonRef: analysisButtonRef,
                              onOpen: () => dispatchUI({ type: "set_ai_sheet_open", open: true }),
                          }
                        : undefined
                }
            />
        </div>
    );

    // ─── 並び ────────────────────────────────────────────────────────────────

    const board =
        columns || tall ? (
            <div
                className={cn(
                    "flex shrink-0 items-center justify-center",
                    BOARD_HEIGHT_CLASS,
                    BOARD_WIDTH_CLASS,
                )}
            >
                {displayPosition ? (
                    <PCBoardContent {...boardProps} handPlacement="sides" handSize="medium" />
                ) : (
                    positionLoading
                )}
            </div>
        ) : (
            <div
                className="flex w-full justify-center self-center"
                style={{ maxWidth: stackedBoardMaxWidth }}
            >
                {displayPosition ? (
                    <MobileBoardSection
                        {...boardProps}
                        position={displayPosition}
                        boardSectionRef={boardSectionRef}
                        isDraggingPiece={false}
                        minCellSize={STACKED_MIN_CELL}
                        compactVertical
                    />
                ) : (
                    <div className="flex aspect-square w-full items-center justify-center">
                        {positionLoading}
                    </div>
                )}
            </div>
        );
    const controls = (
        <div
            className={cn(
                "flex min-w-0 flex-col gap-2",
                MIN_BOARD_HEIGHT_CLASS,
                threeColumns
                    ? "w-60 shrink-0"
                    : "min-w-44 max-w-64 flex-1 [@media(max-height:480px)]:h-[calc(100svh-16px)]",
            )}
        >
            {topHeader}
            <div className="mt-auto flex flex-col gap-2">
                <div ref={controlsRef} className={cn("flex flex-col gap-2", coveredControlsClass)}>
                    {noticeSlot}
                    {actions}
                </div>
                {bottomHeader}
            </div>
        </div>
    );

    return (
        <>
            {moveDrag.layer}
            {columns ? (
                <div
                    className={cn(
                        "flex min-h-[100svh] items-center justify-center gap-4 p-4",
                        columns.cell,
                        CELL_SIZE_CLASS,
                        // 横に倒したスマートフォン。左右のノッチを避け、列は画面の高さいっぱいまで使う
                        twoColumns &&
                            "[@media(max-height:480px)]:py-2 [@media(max-height:480px)]:pl-[max(env(safe-area-inset-left),16px)] [@media(max-height:480px)]:pr-[max(env(safe-area-inset-right),16px)]",
                    )}
                >
                    {threeColumns ? (
                        <>
                            {controls}
                            {board}
                            <div
                                className={cn(
                                    "flex w-64 shrink-0 flex-col gap-2",
                                    BOARD_HEIGHT_CLASS,
                                )}
                            >
                                <div className="flex items-center gap-2 border-b border-border">
                                    <TabHeader
                                        className="flex-1 border-b-0"
                                        tabs={[
                                            {
                                                id: "kifu" as const,
                                                label: t("onlineGame.match.kifuTab"),
                                            },
                                            ...(canUseAnalysis
                                                ? [
                                                      {
                                                          id: "ai" as const,
                                                          label: t("onlineGame.match.analysisTab"),
                                                      },
                                                  ]
                                                : []),
                                        ]}
                                        activeTab={rightTab}
                                        onChange={setRightTab}
                                    />
                                    <SpectatorCount count={spectators} />
                                </div>
                                <div
                                    className={cn(
                                        "min-h-0 flex-1",
                                        rightTab === "ai" && "overflow-y-auto",
                                    )}
                                >
                                    {rightTab === "ai" ? aiPanelContent : kifuPanelContent}
                                </div>
                            </div>
                        </>
                    ) : (
                        <>
                            {board}
                            {controls}
                        </>
                    )}
                </div>
            ) : (
                <div
                    className={cn(
                        "mx-auto flex min-h-[100svh] w-full flex-col",
                        tall
                            ? cn(
                                  "items-center justify-center gap-2 p-4 [&>*]:max-w-[calc(var(--shogi-cell-size)*10.6+89px)]",
                                  TALL_CELL_CLASS,
                                  CELL_SIZE_CLASS,
                              )
                            : "max-w-xl gap-1 px-2 pt-2",
                    )}
                >
                    {topHeader}
                    {board}
                    {bottomHeader}
                    <div
                        ref={controlsRef}
                        className={cn(
                            "flex flex-col gap-1",
                            coveredControlsClass,
                            tall
                                ? "w-full"
                                : "sticky bottom-0 z-10 mt-auto bg-background pb-[max(env(safe-area-inset-bottom),8px)]",
                        )}
                    >
                        {noticeSlot}
                        {actions}
                    </div>
                </div>
            )}

            <TakebackApprovalDialog
                open={showTakebackApproval}
                move={takebackMove}
                areaRef={controlsRef}
                compact={columns === null}
                onRespond={handleTakebackResponse}
            />

            {/* 対局結果ダイアログ */}
            {gameResult && (
                <GameEndDialog
                    open={!endDialogClosed}
                    result={gameResult}
                    kifu={generatedKif}
                    playerNames={playerNames}
                    onDownloadKifu={handleDownloadKifu}
                    analysisLog={analysisLog}
                    onStartReview={
                        onStartReview
                            ? () =>
                                  onStartReview({
                                      sfen: startSfenRef.current,
                                      moves: movesRef.current,
                                      moveElapsedMs: usiMoveLog.every(
                                          (entry, i) => entry.usi === movesRef.current[i],
                                      )
                                          ? matchingMoveElapsedMs(
                                                usiMoveLog.map((entry) => entry.elapsedMs),
                                                movesRef.current,
                                            )
                                          : undefined,
                                      analysisMarkers: analysisLog,
                                      gameRecordId: gameRecordIdRef.current,
                                      playerNames: recordPlayerNames,
                                      result: gameResult,
                                  })
                            : undefined
                    }
                    onExit={onExit}
                    onDismiss={() => dispatchUI({ type: "set_end_dialog_closed", closed: true })}
                />
            )}

            {/* 棋譜と解析。右の列が無い並びでは、盤を縮めずにシートで出す */}
            {!threeColumns && (
                <>
                    <BottomSheet
                        open={kifuSheetOpen}
                        onOpenChange={(open) => dispatchUI({ type: "set_kifu_sheet_open", open })}
                        title={t("onlineGame.match.kifuPanelTitle")}
                        height="half"
                        // 低い画面では、半分の高さだと一覧に数手しか入らない
                        className="[@media(max-height:700px)]:min-h-[85dvh]"
                        onOpenAutoFocus={focusSheet}
                        onCloseAutoFocus={(event) => focusOpener(event, kifuButtonRef.current)}
                    >
                        {kifuPanelContent}
                    </BottomSheet>
                    {canUseAnalysis && (
                        <BottomSheet
                            open={aiSheetOpen}
                            onOpenChange={(open) => dispatchUI({ type: "set_ai_sheet_open", open })}
                            title={
                                analysisRemaining === null
                                    ? t("onlineGame.analysis.panelTitle")
                                    : `${t("onlineGame.analysis.panelTitle")} (${t("onlineGame.analysis.remainingUsesLabel", { count: analysisRemaining })})`
                            }
                            height="auto"
                            onOpenAutoFocus={focusSheet}
                            // 評価値の帯から開いても、帯は手が進むと消えるので、いつもある解析のボタンへ戻す
                            onCloseAutoFocus={(event) =>
                                focusOpener(event, analysisButtonRef.current)
                            }
                            footer={
                                <Button
                                    type="button"
                                    onClick={handleAnalyze}
                                    disabled={!canAnalyzeNow}
                                >
                                    {t(
                                        isAnalyzing
                                            ? "match.aiHint.analyzingMessage"
                                            : "match.aiHint.analyzeButton",
                                    )}
                                </Button>
                            }
                        >
                            {aiPanelContent}
                        </BottomSheet>
                    )}
                </>
            )}

            {/* PVプレビューダイアログ */}
            {pvPreviewMove && analyzedPosition && (
                <PvPreviewDialog
                    onClose={() => setPvPreviewMove(null)}
                    pv={pvPreviewMove.pv ?? []}
                    startPosition={analyzedPosition.position}
                    ply={analyzedPosition.ply}
                    evalCp={pvPreviewMove.evalCp}
                    evalMate={pvPreviewMove.evalMate}
                    squareNotation={BOARD_DISPLAY_SETTINGS.squareNotation}
                    showBoardLabels={BOARD_DISPLAY_SETTINGS.showBoardLabels}
                    flipBoard={flipBoard}
                />
            )}

            {/* AI（評価関数）の一覧。対局中に部屋を離れると接続が切れるので、その場で開く */}
            {manifestUrl && (
                <NnueLibraryDialog
                    open={nnueManagerOpen}
                    onOpenChange={setNnueManagerOpen}
                    manifestUrl={manifestUrl}
                    fallbackIconUrl={aiIconUrl}
                    account={nnueAccount}
                    isMatchActive={!gameResult}
                />
            )}
        </>
    );
}
