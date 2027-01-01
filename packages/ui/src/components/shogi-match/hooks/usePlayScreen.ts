import type { GameResult, KifuTree, NnueSelection, Player, PositionState } from "@shogi/app-core";
import { isKingInCheck, isStudyUsiMove } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import type { ReactNode } from "react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useScreenWakeLock } from "../../../hooks/useScreenWakeLock";
import { useUsageTracker } from "../../../providers/UsageContext";
import type { PlayRecord } from "../../../record/playRecord";
import { findStartPosition, isHirateStart } from "../play/startPositions";
import type { PlayPhase, PlayScreenConfig, StudyPositionEditing } from "../ShogiMatchContext";
import type { EngineOption, SideSetting } from "../types";
import { matchStartEvent } from "../usageEvents";
import { missingNnueSelectionOption } from "../utils/nnueSelectionUtils";
import type { useBoardState } from "./useBoardState";
import type { ClockSettings } from "./useClockManager";
import type { useGameControls } from "./useGameControls";
import type { UseKifuNavigationResult } from "./useKifuNavigation";
import type { useNnueManager } from "./useNnueManager";
import type { usePlayHintSearch } from "./usePlayHintSearch";
import { type PlayRecorder, usePlayRecording } from "./usePlayRecording";

type NnueManager = ReturnType<typeof useNnueManager>;
type BoardState = ReturnType<typeof useBoardState>;

interface UsePlayScreenOptions
    extends Pick<
        BoardState,
        | "message"
        | "setMessage"
        | "setSelection"
        | "setPromotionSelection"
        | "position"
        | "positionReady"
        | "startSfen"
        | "gameResult"
        | "setGameResult"
        | "showResultDialog"
        | "setShowResultDialog"
    > {
    isPlayScreen: boolean;
    /** 研究ノートの局面を並べるために開いた編集。設定・対局には進まず、いつも編集の画面を出す */
    studyPosition?: StudyPositionEditing;
    playPhase: PlayPhase;
    onPlayPhaseChange?: (phase: PlayPhase) => void;
    onPlayReady?: () => void;
    /** 盤の準備ができたら、開始局面の編集を開くか */
    openEditorOnReady?: OpenEditorOnReady;
    /** 設定中・編集中の開始局面を知らせる。平手は null。対局の設定では、選択肢にある駒落ちも null */
    onPlayStartEdited?: (start: EditedStart | null) => void;
    /** 利用者がこの画面で開始局面を選び直すか編集するまで、onPlayStartEdited で知らせない */
    reportStartAfterChoice?: boolean;
    playSetupFooter?: ReactNode;
    liveSearch: PlayScreenConfig["liveSearch"];
    positionRef: { current: PositionState };
    moves: string[];
    navigation: UseKifuNavigationResult;
    isMatchRunning: boolean;
    isPaused: boolean;
    setIsPaused: (paused: boolean) => void;
    isEditMode: boolean;
    editAllowed: boolean;
    setPositionEditOpen: (open: boolean) => void;
    matchStartPly: number;
    setMatchStartPly: (ply: number) => void;
    matchEndedRef: { current: boolean };
    sides: { sente: SideSetting; gote: SideSetting };
    timeSettings: ClockSettings;
    engineOptions: EngineOption[];
    senteNnueSelection: NnueSelection;
    goteNnueSelection: NnueSelection;
    presetConfigs: NnueManager["presetConfigs"];
    isPresetsLoading: boolean;
    nnueList: NnueManager["nnueList"];
    playHint: ReturnType<typeof usePlayHintSearch>;
    hintMultiPv: number;
    setHintMultiPv: (multiPv: number) => void;
    stopAllEngines: () => Promise<void>;
    resumeAutoPlay: ReturnType<typeof useGameControls>["resumeAutoPlay"];
    cancelPendingStart: () => Promise<void>;
    handleResetToStartpos: () => Promise<void>;
    handleEnterEditMode: () => Promise<void>;
    handleStartReview: ReturnType<typeof useGameControls>["handleStartReview"];
    applyEditedPosition: (next: PositionState) => Promise<void>;
    /** 編集を始めたときの局面（変わっていなければ null） */
    editOriginal: PositionState | null;
    importSfen: (sfen: string, moves: string[]) => Promise<void>;
    /** 対局の記録を残す・続きから始めるのに使うもの */
    recorder: PlayRecorder;
    onOpenAsStudy?: (tree: KifuTree, info: { players?: { sente?: string; gote?: string } }) => void;
    /** 手番に「振り駒」を選んでいれば、先後を引いて設定に書き、自分の手番を返す。選んでいなければ null */
    drawRandomSide?: () => Player | null;
}

/** 振り駒で決まった自分の手番を伝える文。 */
export const randomSideNotice = (side: Player): string =>
    t("match.setup.randomSideResult", {
        side: t(side === "sente" ? "common.senteLabel" : "common.goteLabel"),
    });

const fitsStudy = (tree: KifuTree): boolean =>
    [...tree.nodes.values()].every((node) => node.usiMove === null || isStudyUsiMove(node.usiMove));

/** 開始局面の編集を開いて始める理由。控えた編集の続きか、利用者が編集を選んだか。 */
export type OpenEditorOnReady = "restored" | "requested";

/** 利用者がこの画面で選んだ（編集している途中の）対局の始まり。 */
export interface EditedStart {
    sfen: string;
    /** `sfen` から、対局を始める局面までの手順 */
    moves: string[];
    /** 編集の欄を開いているか */
    editing: boolean;
}

/**
 * 対局画面（`screen="play"`）の進み具合（設定 → 対局 → 終局）と、その画面の操作。
 * 対局画面でなければ null を返す（状態と effect は持つが、何もしない）。
 */
export function usePlayScreen({
    isPlayScreen,
    studyPosition,
    playPhase,
    onPlayPhaseChange,
    onPlayReady,
    openEditorOnReady,
    onPlayStartEdited,
    reportStartAfterChoice = false,
    playSetupFooter,
    liveSearch,
    message,
    setMessage,
    setSelection,
    setPromotionSelection,
    position,
    positionRef,
    positionReady,
    startSfen,
    moves,
    navigation,
    isMatchRunning,
    isPaused,
    setIsPaused,
    isEditMode,
    editAllowed,
    setPositionEditOpen,
    matchStartPly,
    setMatchStartPly,
    gameResult,
    setGameResult,
    showResultDialog,
    setShowResultDialog,
    matchEndedRef,
    sides,
    timeSettings,
    engineOptions,
    senteNnueSelection,
    goteNnueSelection,
    presetConfigs,
    isPresetsLoading,
    nnueList,
    playHint,
    hintMultiPv,
    setHintMultiPv,
    stopAllEngines,
    resumeAutoPlay,
    cancelPendingStart,
    handleResetToStartpos,
    handleEnterEditMode,
    handleStartReview,
    applyEditedPosition,
    editOriginal,
    importSfen,
    recorder,
    onOpenAsStudy,
    drawRandomSide,
}: UsePlayScreenOptions): Omit<PlayScreenConfig, "pieceBox" | "undoEdit"> | null {
    const [hintCount, setHintCount] = useState(0);
    // 閉じたあとに開き直した結果（判子は終局の知らせなので、開き直しでは押し直さない）。
    const [reopenedResult, setReopenedResult] = useState<GameResult | null>(null);
    const [quitConfirmOpen, setQuitConfirmState] = useState(false);
    const quitConfirmationRef = useRef<AbortController | null>(null);
    const setQuitConfirmOpen = (open: boolean) => {
        if (open) {
            quitConfirmationRef.current ??= new AbortController();
        } else {
            quitConfirmationRef.current?.abort();
            quitConfirmationRef.current = null;
        }
        setQuitConfirmState(open);
    };
    const waitForQuitConfirmation = (signal: AbortSignal) => {
        const closed = quitConfirmationRef.current?.signal;
        if (!closed || signal.aborted) return;

        return new Promise<void>((resolve) => {
            const finish = () => {
                closed.removeEventListener("abort", finish);
                signal.removeEventListener("abort", finish);
                resolve();
            };
            closed.addEventListener("abort", finish, { once: true });
            signal.addEventListener("abort", finish, { once: true });
        });
    };
    const [pendingOpenStudy, setPendingOpenStudy] = useState(false);
    const [isFinalizingStudy, setIsFinalizingStudy] = useState(false);
    const isCreatingStudy =
        studyPosition !== undefined &&
        (studyPosition.creating || isFinalizingStudy || pendingOpenStudy);
    // 「もう一局」の進み具合: 盤を戻している → 戻し終えた → 先後を決めた → 対局を始めている。
    const [rematch, setRematch] = useState<"resetting" | "ready" | "drawn" | "starting" | null>(
        null,
    );
    const pendingRematch = rematch !== null && rematch !== "starting";
    // 終局後・一時停止から設定の画面へ戻している最中か（戻し終えるまで、対局を始めさせない）。
    const [isPlayResetting, setIsPlayResetting] = useState(false);
    // 戻している最中のうち、利用者が開始局面を選び直したもの（開始ボタンに「読み込んでいます」と出す）。
    const [isPlayLoadingStart, setIsPlayLoadingStart] = useState(false);
    // 対局を始める準備（評価関数の確認・エンジンの初期化）をしている最中か。その間は、設定や開始局面を
    // 変えさせない（準備の途中で局面が変わると、始まった対局の手番と時計が食い違う）。
    const [isPlayStarting, setIsPlayStarting] = useState(false);
    // 対局の始めに 1 度だけ出す知らせ（振り駒の結果など）。
    const [playStartNotice, setPlayStartNotice] = useState<string | null>(null);
    // この対局の始まりの局面（開始局面と、そこまでの手順）。別のページから引き継いだ棋譜の途中から
    // 始めた対局では、手順が空でない。「もう一局」「設定を変える」で戻す先と、待ったで戻せる範囲に使う。
    const playStartRef = useRef<{ sfen: string; moves: string[] } | null>(null);
    // 新しい対局を始めようとしている（始まったら、その時点の開始局面と手順を控える）。
    const [pendingPlayStartCapture, setPendingPlayStartCapture] = useState(false);
    // AI の考慮中や持ち時間の間に画面が消えないようにする（一時停止中は止めない）。
    useScreenWakeLock(isPlayScreen && playPhase === "playing");
    const notifyPlayPhase = useEffectEvent((phase: PlayPhase) => onPlayPhaseChange?.(phase));
    const clearPreviousPlaySelection = useEffectEvent(() => {
        setSelection(null);
        setPromotionSelection(null);
        // 消すのは「指せない」の知らせだけ（進み具合の変化と同じ更新で出たエラーは残す）。
        if (message?.code) setMessage(null);
    });
    // 進み具合が変わったら、前の段階の選択とメッセージを持ち越さない
    // （「合法手ではありません」や駒の選択の枠が、一時停止中・終局後まで残らないようにする）。
    useEffect(() => {
        notifyPlayPhase(playPhase);
        if (!isPlayScreen) return;
        clearPreviousPlaySelection();
    }, [isPlayScreen, playPhase]);
    // 指せない手を選んだ・パスできない知らせは、しばらくしたら消す（次の手を考える邪魔にしない）。
    // 選んでいた駒の枠は、すぐ外す（知らせだけが先に消えて、枠が残るのを避ける）。
    // 依存は知らせそのもの（続けてもう一度指せない手を選んだときも、枠を外して数え直す）。
    useEffect(() => {
        if (!isPlayScreen || !message?.code) return;
        if (message.code === "illegalMove") setSelection(null);
        const timer = setTimeout(() => setMessage(null), 2500);
        return () => clearTimeout(timer);
    }, [isPlayScreen, message, setMessage, setSelection]);
    const isHirateStartPosition = isHirateStart(startSfen);
    const playerNameFor = (side: Player, forRecord = false): string => {
        const setting = sides[side];
        if (setting.role === "human") {
            // 人 対 人では、どちらも「あなた」にならないよう、先手・後手で呼ぶ。
            const bothHumans = sides.sente.role === "human" && sides.gote.role === "human";
            if (forRecord) return bothHumans ? (side === "sente" ? "先手" : "後手") : "あなた";
            return bothHumans
                ? t(side === "sente" ? "common.senteLabel" : "common.goteLabel")
                : t("match.matchConditions.youLabel");
        }
        const engine = engineOptions.find((option) => option.id === setting.engineId);
        if (engine?.kind === "external") return engine.label;
        const selection = side === "sente" ? senteNnueSelection : goteNnueSelection;
        const preset = presetConfigs.find((config) => config.presetKey === selection.presetKey);
        if (preset) return preset.displayName;
        if (!forRecord && playPhase === "setup") {
            const missing = missingNnueSelectionOption(selection, {
                presetKeys: presetConfigs.map((config) => config.presetKey),
                nnueList,
                isPresetsLoading,
            });
            if (missing) return missing.label;
        }
        const custom = nnueList.find((nnue) => nnue.id === selection.nnueId);
        return (
            custom?.displayName ?? (forRecord ? "簡易AI" : t("match.playerBar.lightweightAiLabel"))
        );
    };
    const recordPlayerNames = () => ({
        sente: playerNameFor("sente", true),
        gote: playerNameFor("gote", true),
    });
    const recording = usePlayRecording({
        ...recorder,
        enabled: isPlayScreen,
        phase: playPhase,
        tree: navigation.tree,
        moves,
        startPly: matchStartPly,
        startSfen,
        gameResult,
        sides,
        players: recordPlayerNames,
        nnue: { sente: senteNnueSelection, gote: goteNnueSelection },
        timeSettings,
        hintCount,
    });
    const openStudyNow = (tree = navigation.tree) => {
        onOpenAsStudy?.(tree, {
            // 対局者の名前を付けるのは、指した対局だけ（局面だけのノートは「取り込んだ局面」として作る）。
            ...(tree.nodes.size > 1 && { players: recordPlayerNames() }),
        });
    };
    const openStudyAfterEdit = useEffectEvent(() => {
        openStudyNow();
        // ノートを作れなかったとき、開いたままの編集の欄で続きを直せるようにする。
        void handleEnterEditMode();
    });
    // 局面の編集中は、棋譜のツリーが編集前の局面のまま。確定（編集モードを抜ける）を待ってから開く。
    useEffect(() => {
        if (!pendingOpenStudy || isEditMode) return;
        setPendingOpenStudy(false);
        openStudyAfterEdit();
    }, [pendingOpenStudy, isEditMode]);
    const [startChosen, setStartChosen] = useState(false);
    // 終局後・一時停止から、同じ開始局面の設定の画面に戻す。
    const resetForNewGame = async () => {
        if (isPlayResetting) return;
        setIsPlayResetting(true);
        try {
            await resetForNewGameUnguarded();
        } finally {
            setIsPlayResetting(false);
        }
    };
    const resetForNewGameUnguarded = async () => {
        // 画面はすぐ設定へ切り替える（エンジンの初期化が応答しなくても、やめたことが分かるように）。
        // 開始ボタンは isPlayResetting で、古いエンジンを止めて盤を戻し終えるまで押せない。
        matchEndedRef.current = false;
        setGameResult(null);
        setShowResultDialog(false);
        setHintCount(0);
        playHint.reset();
        setIsPaused(false);
        setPositionEditOpen(false);
        setPlayStartNotice(null);
        recording.finish();
        // 一時停止から再開しかけていたら、その再開に戻した盤を元の棋譜で動かされないよう、先に止め切る。
        const cancelled = cancelPendingStart();
        setQuitConfirmOpen(false);
        await stopAllEngines();
        await cancelled;
        const start = playStartRef.current ?? { sfen: startSfen, moves: [] };
        if (isHirateStart(start.sfen) && start.moves.length === 0) {
            await handleResetToStartpos();
        } else {
            // 編集した局面・引き継いだ棋譜の途中から始めた対局は、同じ始まりの局面に戻す。
            await importSfen(start.sfen, start.moves);
        }
    };
    // 「もう一局」は、設定の画面に戻ったのを待ってから始める（戻す処理が行き渡ってから）。
    const startPlayMatch = async () => {
        if (isPlayStarting) return;
        setIsPlayStarting(true);
        // 前に出ていた知らせ（前回の開始の失敗など）を、始め直すときに持ち越さない。
        setMessage(null);
        try {
            await resumeAutoPlay(waitForQuitConfirmation);
        } finally {
            setIsPlayStarting(false);
        }
    };
    // 始める準備をやめる。取得やエンジンの初期化が応答しなくても、選んだ局面と設定のまま設定の画面に戻す。
    const cancelStart = async () => {
        const cancelled = cancelPendingStart();
        await stopAllEngines();
        await cancelled;
        setMessage({
            text: t("match.setup.startCancelledMessage"),
            type: "warning",
            aiUnavailable: true,
        });
    };
    const startRematch = useEffectEvent(() => {
        void startPlayMatch();
    });
    const drawRematchSide = useEffectEvent(() => {
        const side = drawRandomSide?.() ?? null;
        if (side !== null) setPlayStartNotice(randomSideNotice(side));
    });
    useEffect(() => {
        if (rematch !== "ready" || isPlayResetting) return;
        // 設定の画面へ戻せなかった（開始局面の取得に失敗した）ときは、始めない。
        if (playPhase !== "setup" || moves.length !== (playStartRef.current?.moves.length ?? 0)) {
            setRematch(null);
            return;
        }
        // 引いた先後が設定に行き渡ってから始める。
        setRematch("drawn");
        drawRematchSide();
    }, [rematch, isPlayResetting, playPhase, moves.length]);
    useEffect(() => {
        if (rematch !== "drawn") return;
        setRematch("starting");
        // 「もう一局」も新しい対局の始まりとして控える（startMatch を通らないため）
        setPendingPlayStartCapture(true);
        startRematch();
    }, [rematch]);
    // 始まったら対局の画面を続け、始められなかった・取り消したら設定の画面へ戻す。
    useEffect(() => {
        if (rematch === "starting" && (isMatchRunning || !isPlayStarting)) setRematch(null);
    }, [rematch, isMatchRunning, isPlayStarting]);
    // 開いたときに結果の画面へ戻す、終えた対局。戻し終えるまで、設定の画面を挟まない。
    const [restoringFinished, setRestoringFinished] = useState(() =>
        isPlayScreen && recorder.saves?.finished?.result ? recorder.saves.finished : null,
    );
    const keepRecordedStart = (record: PlayRecord) => {
        playStartRef.current = {
            sfen: record.startSfen,
            moves: record.moves.slice(0, record.startPly).map((move) => move.usi),
        };
        setMatchStartPly(record.startPly);
    };
    // 指しかけの対局を読み込む。設定と棋譜が行き渡ってから、残り時間を戻して一時停止からの再開と同じ道を通す。
    const [pendingResume, setPendingResume] = useState<PlayRecord | null>(null);
    const resumeSaved = async () => {
        if (!positionReady || isPlayResetting || isPlayStarting) return;
        setIsPlayResetting(true);
        setIsPlayLoadingStart(true);
        try {
            setPositionEditOpen(false);
            const record = await recording.load();
            if (!record) {
                setMessage({ text: t("match.savedMatch.resumeError"), type: "error" });
                return;
            }
            matchEndedRef.current = false;
            setPlayStartNotice(null);
            playHint.reset();
            setHintCount(record.hintCount);
            keepRecordedStart(record);
            setIsPaused(true);
            setPendingResume(record);
        } finally {
            setIsPlayResetting(false);
            setIsPlayLoadingStart(false);
        }
    };
    const continueResume = useEffectEvent((record: PlayRecord) => {
        recording.resume(record);
        startRematch();
    });
    useEffect(() => {
        if (!pendingResume || isPlayResetting || playPhase !== "paused") return;
        setPendingResume(null);
        continueResume(pendingResume);
    }, [pendingResume, isPlayResetting, playPhase]);
    const notifyPlayReady = useEffectEvent(() => onPlayReady?.());
    const isPlayReady = isPlayScreen && positionReady;
    useEffect(() => {
        if (isPlayReady) notifyPlayReady();
    }, [isPlayReady]);
    // 編集に入ると棋譜はいまの局面から始まるものに作り直されるので、何も変えずに終えたときに戻す元の棋譜。
    const [beforeEdit, setBeforeEdit] = useState<{
        tree: KifuTree;
        startSfen: string;
        moves: string[];
        entered: Promise<void>;
    } | null>(null);
    const openPositionEditor = () => {
        setPositionEditOpen(true);
        setBeforeEdit(
            isEditMode
                ? null
                : { tree: navigation.tree, startSfen, moves, entered: handleEnterEditMode() },
        );
    };
    const closeEditor = (restore: boolean) => {
        setBeforeEdit(null);
        if (restore && beforeEdit) void restoreBeforeEdit(beforeEdit);
        else if (restore && editOriginal) void applyEditedPosition(editOriginal);
        setMessage(null);
        setPositionEditOpen(false);
    };
    const restoreBeforeEdit = async ({
        tree,
        entered,
    }: {
        tree: KifuTree;
        entered: Promise<void>;
    }) => {
        const original = editOriginal ?? positionRef.current;
        setIsPlayResetting(true);
        try {
            await entered;
            // 変換の途中の編集が、戻した棋譜をあとから置き換えないよう、先に打ち切る。
            await applyEditedPosition(original);
            recorder.importTree(tree);
        } finally {
            setIsPlayResetting(false);
        }
    };
    const openEditorNow = useEffectEvent(() => {
        // 控えた局面を読めずに平手で始まったときは、設定から始める。
        const unreadable = isHirateStartPosition && moves.length === 0;
        if (openEditorOnReady === "requested" || (openEditorOnReady && !unreadable)) {
            openPositionEditor();
        }
    });
    useEffect(() => {
        if (isPlayReady) openEditorNow();
    }, [isPlayReady]);
    const isEditingStart = playPhase === "editing";
    if (isEditingStart && editOriginal !== null && !startChosen) setStartChosen(true);
    // 編集の欄で何も変えていないうちは、作り直される前の棋譜が対局の始まりになる。
    const untouchedStart = isEditingStart && editOriginal === null ? beforeEdit : null;
    const shownStart = untouchedStart ?? { startSfen, moves };
    // 平手と駒落ちは設定で選び直せるので、控えなくてよい。
    const isPresetStart =
        shownStart.moves.length === 0 &&
        (isHirateStart(shownStart.startSfen) ||
            (!isEditingStart &&
                !studyPosition &&
                findStartPosition(shownStart.startSfen) !== undefined));
    const editedStart: EditedStart | null = isPresetStart
        ? null
        : { sfen: shownStart.startSfen, moves: shownStart.moves, editing: isEditingStart };
    const editedStartKey = JSON.stringify(editedStart);
    const reportEditedStart = useEffectEvent((start: EditedStart | null) =>
        onPlayStartEdited?.(start),
    );
    const canReportStart =
        isPlayReady &&
        (startChosen || !reportStartAfterChoice) &&
        !isPlayResetting &&
        !restoringFinished &&
        rematch === null &&
        (isEditingStart || playPhase === "setup");
    useEffect(() => {
        if (canReportStart) reportEditedStart(JSON.parse(editedStartKey) as EditedStart | null);
    }, [canReportStart, editedStartKey]);
    const restoreFinished = useEffectEvent(async (record: PlayRecord) => {
        const result = record.result && {
            ...record.result,
            startSfen: record.startSfen,
            moves: record.moves.map((move) => move.usi),
        };
        setIsPlayResetting(true);
        setIsPlayLoadingStart(true);
        try {
            await recording.loadRecord(record);
            matchEndedRef.current = true;
            setHintCount(record.hintCount);
            keepRecordedStart(record);
            setGameResult(result);
            // 結果は一度見ているので、判子とダイアログは出し直さない。
            setReopenedResult(result);
            setShowResultDialog(false);
        } catch (error) {
            console.error("終えた対局を読み込めませんでした", error);
        } finally {
            setRestoringFinished(null);
            setIsPlayResetting(false);
            setIsPlayLoadingStart(false);
        }
    });
    useEffect(() => {
        if (isPlayReady && restoringFinished) void restoreFinished(restoringFinished);
    }, [isPlayReady, restoringFinished]);
    const autoResume = useEffectEvent(() => void resumeSaved());
    const shouldAutoResume = isPlayReady && recording.autoResume;
    useEffect(() => {
        if (shouldAutoResume) autoResume();
    }, [shouldAutoResume]);

    const track = useUsageTracker();
    const reportMatchStart = useEffectEvent(() => {
        recording.begin();
        track(
            "match_start",
            matchStartEvent({
                sides,
                selections: { sente: senteNnueSelection, gote: goteNnueSelection },
                timeSettings,
                startSfen,
                movesBeforeStart: moves.length,
            }),
        );
    });
    // 対局が実際に始まった時点の開始局面と手順を、この対局の始まりとして控える
    // （「もう一局」で戻す先と、待ったで戻せる範囲に使う）。
    useEffect(() => {
        if (!pendingPlayStartCapture || !isMatchRunning) return;
        setPendingPlayStartCapture(false);
        playStartRef.current = { sfen: startSfen, moves: [...moves] };
        reportMatchStart();
    }, [pendingPlayStartCapture, isMatchRunning, startSfen, moves]);
    // 始められなかった・取り消した開始を残すと、次に動き出した対局（続きから指す対局）を
    // 新しい対局として記録してしまう。
    useEffect(() => {
        if (pendingPlayStartCapture && !isPlayStarting && !isMatchRunning) {
            setPendingPlayStartCapture(false);
        }
    }, [pendingPlayStartCapture, isPlayStarting, isMatchRunning]);
    return isPlayScreen
        ? {
              phase: studyPosition
                  ? "editing"
                  : rematch
                    ? "playing"
                    : restoringFinished
                      ? "finished"
                      : playPhase,
              studyPosition: studyPosition ? { ...studyPosition, creating: isCreatingStudy } : null,
              preparingRematch: rematch !== null && !isMatchRunning,
              liveSearch,
              isCustomStart: !isHirateStartPosition || (playPhase === "setup" && moves.length > 0),
              busy: !positionReady || isPlayResetting || pendingRematch || isPlayStarting,
              busyReason: isPlayStarting
                  ? "starting"
                  : isPlayLoadingStart
                    ? "loading"
                    : isPlayResetting || pendingRematch
                      ? "resetting"
                      : !positionReady
                        ? "loading"
                        : null,
              startNotice:
                  playPhase === "playing" && moves.length - matchStartPly < 2
                      ? playStartNotice
                      : null,
              startPly: matchStartPly,
              // 開始の試みが決着したら（始まった・始められなかった）解決する。
              startMatch: async (notice?: string) => {
                  if (!positionReady || isPlayResetting || isPlayStarting) return;
                  setPositionEditOpen(false);
                  if (!isPaused) {
                      // 新しい対局の始まり。始まりの局面は、実際に始まった時点で控える
                      // （開始の処理が、編集した局面の確定やパス権の初期化で開始局面・手順を
                      // 作り直すことがあるので、押した時点の値は使わない）。
                      setPendingPlayStartCapture(true);
                      setPlayStartNotice(notice ?? null);
                      setHintCount(0);
                      playHint.reset();
                  }
                  await startPlayMatch();
              },
              cancelStart: () => void cancelStart(),
              openPositionEditor,
              closePositionEditor: () => {
                  setStartChosen(true);
                  closeEditor(editOriginal === null);
              },
              cancelPositionEditor: () => {
                  if (studyPosition) studyPosition.onCancel(editedStart !== null);
                  else closeEditor(true);
              },
              // 研究ノートの局面は、読み直した後の編集でも、平手から並べた分が失われる。
              hasEdits: studyPosition ? editedStart !== null : editOriginal !== null,
              resetToStartpos: () => {
                  if (!positionReady || isPlayResetting || isPlayStarting) return;
                  setStartChosen(true);
                  void (async () => {
                      setIsPlayResetting(true);
                      setIsPlayLoadingStart(true);
                      try {
                          await handleResetToStartpos();
                      } finally {
                          setIsPlayResetting(false);
                          setIsPlayLoadingStart(false);
                      }
                  })();
              },
              startSfen,
              loadStartPosition: (sfen: string) => {
                  if (!positionReady || isPlayResetting || isPlayStarting) return;
                  setStartChosen(true);
                  void (async () => {
                      // 読み込みが済むまで、対局を始めさせない（読み込みがあとから完了すると、
                      // 始まった対局の局面を置き換えて止めてしまう）。
                      setIsPlayResetting(true);
                      setIsPlayLoadingStart(true);
                      try {
                          setPositionEditOpen(false);
                          await importSfen(sfen, []);
                      } finally {
                          setIsPlayResetting(false);
                          setIsPlayLoadingStart(false);
                      }
                  })();
              },
              playerNames: { sente: playerNameFor("sente"), gote: playerNameFor("gote") },
              recordPlayerNames: recordPlayerNames(),
              editTurn: position.turn,
              setEditTurn: (turn: Player) => {
                  if (!editAllowed || isCreatingStudy || turn === positionRef.current.turn) return;
                  void applyEditedPosition({ ...positionRef.current, turn });
              },
              inCheck: isMatchRunning && isKingInCheck(position),
              newGame: () => {
                  void resetForNewGame();
              },
              quitConfirmOpen: playPhase === "paused" && quitConfirmOpen,
              setQuitConfirmOpen,
              saved: recording.saved,
              resumable: recording.resumable,
              resumeSaved: () => void resumeSaved(),
              rematch: () => {
                  if (isPlayResetting) return;
                  setRematch("resetting");
                  void resetForNewGame().then(
                      () => setRematch((stage) => (stage === "resetting" ? "ready" : stage)),
                      (error: unknown) => {
                          setRematch(null);
                          throw error;
                      },
                  );
              },
              cancelRematch: () => {
                  setRematch(null);
                  // 始める準備をしていれば打ち切って盤を戻す。盤を戻している最中なら、そのまま設定で終わる。
                  void resetForNewGame();
              },
              openStudy:
                  onOpenAsStudy === undefined || isMatchRunning || !fitsStudy(navigation.tree)
                      ? null
                      : () => {
                            // 研究ノートから戻ったときに、いま出している対局の始まりへ戻せるようにする。
                            if (untouchedStart) {
                                onPlayStartEdited?.(
                                    editedStart && { ...editedStart, editing: false },
                                );
                            }
                            if (untouchedStart && fitsStudy(untouchedStart.tree)) {
                                openStudyNow(untouchedStart.tree);
                            } else if (isEditMode) {
                                // 局面の準備が済んでいなければ、確定できない（待ちだけが残るのを避ける）。
                                if (!positionReady) return;
                                setIsFinalizingStudy(true);
                                void handleStartReview()
                                    .then((finalized) => {
                                        if (finalized) setPendingOpenStudy(true);
                                    })
                                    .finally(() => setIsFinalizingStudy(false));
                            } else {
                                openStudyNow();
                            }
                        },
              requestHint: () => {
                  if (playHint.status.phase === "preparing") return;
                  setHintCount((count) => count + 1);
                  playHint.request();
                  track("hint_request", {});
              },
              stopHint: playHint.stop,
              resumeHint: playHint.resume,
              hintStatus: playHint.status,
              hintMultiPv,
              setHintMultiPv,
              hintCount,
              hintPly: playHint.status.ply,
              setupFooter: playSetupFooter ?? null,
              gameResult,
              resultDialogOpen: showResultDialog,
              resultReopened: gameResult !== null && reopenedResult === gameResult,
              openResultDialog: () => {
                  setReopenedResult(gameResult);
                  setShowResultDialog(true);
              },
              closeResultDialog: () => setShowResultDialog(false),
          }
        : null;
}
