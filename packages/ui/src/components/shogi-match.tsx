import type {
    BoardState,
    GameResult,
    KifuTree,
    NnueSelection,
    Player,
    PositionState,
    Square,
} from "@shogi/app-core";
import {
    createDefaultNnueSelection,
    createEmptyHands,
    DEFAULT_PRESET_KEY,
    getAllSquares,
    getPositionService,
    isStudyUsiMove,
} from "@shogi/app-core";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { NnueAccountStore } from "./nnue-library/types";
import { MatchNnueDownloadDialog } from "./shogi-match/components/MatchNnueDownloadDialog";
import { SearchInfoPanel } from "./shogi-match/components/SearchInfoPanel";
import {
    DEFAULT_BYOYOMI_MS,
    DEFAULT_MAX_LOGS,
    MATCH_LAYOUT_CLASSES,
    TOOLTIP_DELAY_DURATION_MS,
} from "./shogi-match/constants";
import {
    useInitialAnalysisEntries,
    useMatchSnapshotReports,
} from "./shogi-match/hooks/useAnalysisSnapshot";
import { useBoardState } from "./shogi-match/hooks/useBoardState";
import { useCountdownSound } from "./shogi-match/hooks/useCountdownSound";
import { useDialogs } from "./shogi-match/hooks/useDialogs";
import { useEditModeActions } from "./shogi-match/hooks/useEditModeActions";
import { useEngineManager } from "./shogi-match/hooks/useEngineManager";
import { useGameControls } from "./shogi-match/hooks/useGameControls";
import { useImportedKifuPlayers } from "./shogi-match/hooks/useImportedKifuPlayers";
import {
    type InitialReviewInput,
    useInitialReviewSync,
} from "./shogi-match/hooks/useInitialReviewSync";
import { useKifuImportExport } from "./shogi-match/hooks/useKifuImportExport";
import { useKifuKeyboardNavigation } from "./shogi-match/hooks/useKifuKeyboardNavigation";
import { useKifuNavigation } from "./shogi-match/hooks/useKifuNavigation";
import { useLegalMovePrefetch } from "./shogi-match/hooks/useLegalMovePrefetch";
import { useLiveSearchInfo } from "./shogi-match/hooks/useLiveSearchInfo";
import { useMatchAnalysis } from "./shogi-match/hooks/useMatchAnalysis";
import { useMatchClock } from "./shogi-match/hooks/useMatchClock";
import { useMatchEnd } from "./shogi-match/hooks/useMatchEnd";
import { useMatchMoves } from "./shogi-match/hooks/useMatchMoves";
import { useMatchNnueDownload } from "./shogi-match/hooks/useMatchNnueDownload";
import { useMatchPreferences } from "./shogi-match/hooks/useMatchPreferences";
import { useMatchSounds } from "./shogi-match/hooks/useMatchSounds";
import { useIsMobile, useViewerColumns } from "./shogi-match/hooks/useMediaQuery";
import { useMoveExecution } from "./shogi-match/hooks/useMoveExecution";
import { useMoveShadow } from "./shogi-match/hooks/useMoveShadow";
import { useNnueManager } from "./shogi-match/hooks/useNnueManager";
import { usePassRights } from "./shogi-match/hooks/usePassRights";
import { usePieceBox } from "./shogi-match/hooks/usePieceBox";
import { usePlayHintNnueSelection } from "./shogi-match/hooks/usePlayHintNnueSelection";
import { canDragPlayMove, usePlayMoveDnd } from "./shogi-match/hooks/usePlayMoveDnd";
import type { PlaySaves } from "./shogi-match/hooks/usePlayRecording";
import {
    type EditedStart,
    type OpenEditorOnReady,
    usePlayScreen,
} from "./shogi-match/hooks/usePlayScreen";
import { usePositionEditDnd } from "./shogi-match/hooks/usePositionEditDnd";
import { usePositionEditHistory } from "./shogi-match/hooks/usePositionEditHistory";
import { useUIState } from "./shogi-match/hooks/useUIState";
import { ShogiMatchLayout } from "./shogi-match/layouts/ShogiMatchLayout";
import { usePlaySetupFrom } from "./shogi-match/play/usePlaySetup";
import {
    type PlayPhase,
    ShogiMatchProvider,
    type StudyPositionEditing,
} from "./shogi-match/ShogiMatchContext";
import type {
    AnalysisSnapshotDraft,
    AnalysisSnapshotEntryDraft,
    EngineOption,
    GameMode,
    PassRightsSettings,
    SideSetting,
} from "./shogi-match/types";
import type {
    AnalysisProps,
    BoardHandlersProps,
    BoardStateProps,
    DialogStateProps,
    MatchSettingsProps,
    MobileSpecificProps,
    NavigationProps,
    PCSpecificProps,
} from "./shogi-match/types/layoutProps";
import type { KifMove } from "./shogi-match/utils/kifFormat";
import { buildLegalCacheKey, LegalMoveCache } from "./shogi-match/utils/legalMoveCache";
import {
    canEditPosition,
    resolveMoveDetail,
    shouldFlipBoardForSides,
} from "./shogi-match/utils/matchView";
import { isSameNnueSelection } from "./shogi-match/utils/nnueSelectionUtils";
import { boardToGrid } from "./shogi-match/utils/positionUtils";
import { matchTimeProblemText } from "./shogi-match/utils/searchLimits";
import { undoMoveCount } from "./shogi-match/utils/undoMoveCount";
import { TooltipProvider } from "./tooltip";

const EMPTY_ANALYSIS_MARKERS: Array<{ seat: "b" | "w"; ply: number }> = [];

const STUDY_POSITION_SIDES: { sente: SideSetting; gote: SideSetting } = {
    sente: { role: "human" },
    gote: { role: "human" },
};

interface ShogiMatchProps {
    engineOptions: EngineOption[];
    defaultSides?: { sente: SideSetting; gote: SideSetting };
    initialMainTimeMs?: number;
    initialByoyomiMs?: number;
    maxLogs?: number;
    fetchLegalMoves?: (
        sfen: string,
        moves: string[],
        options?: { passRights?: { sente: number; gote: number } },
    ) => Promise<string[]>;
    /** 開発者モード（エンジンログパネルなどを表示） */
    isDevMode?: boolean;
    /** NNUE プリセット manifest.json の URL（必須） */
    manifestUrl: string;
    /** Desktop 用: NNUE ファイル選択ダイアログを開いてパスを取得するコールバック */
    onRequestNnueFilePath?: () => Promise<string | null>;
    /** Web 用: ログインしたアカウントに保存した AI */
    nnueAccount?: NnueAccountStore;
    /** デフォルトの NNUE プリセットキー（未指定時は DEFAULT_PRESET_KEY） */
    defaultNnuePresetKey?: string;
    /** AIアイコンのURL（GitHub Pages等でbase pathが必要な場合に指定） */
    aiIconUrl?: string;
    /** CPU 戦の「犬」の音源を置いた URL（末尾 /）。未指定なら犬は選べず通常の駒音だけ */
    dogSoundBaseUrl?: string;
    /** 対局中でも解析を許可する（オンライン対戦の AI サポート用） */
    allowAnalysisDuringMatch?: boolean;
    /** 棋譜パネルに表示する AI 解析使用マーカー */
    analysisMarkers?: Array<{ seat: "b" | "w"; ply: number }>;
    /**
     * マウント時に読み込む棋譜（指定時は検討室モードで開始）。
     * `moveData` は `moves` と同じ index で対応する各手の評価値・消費時間
     * (先手視点)。ライブ観戦の評価値グラフ / 棋譜評価値カラム用。省略可 (後方互換)。
     */
    initialReview?: InitialReviewInput;
    /** 現在局面のスナップショットを通知。棋譜を見るだけの画面では、`initialReview` を取り込んでから知らせる。 */
    onPositionSnapshot?: (snapshot: { sfen: string; moves: string[]; label?: string }) => void;
    /** 現在の解析結果スナップショットを通知 */
    onAnalysisSnapshotChange?: (snapshot: AnalysisSnapshotDraft | null) => void;
    /** 初期表示時に適用する分析結果 */
    initialAnalysisEntries?: AnalysisSnapshotEntryDraft[] | null;
    /** 棋譜検討モード: 対局設定サイドバーを非表示にする */
    reviewMode?: boolean;
    /**
     * ライブ観戦モード。表示設定を対局用とは別 localStorage 名前空間で扱い、
     * 棋譜評価値カラム (`showKifuEval`) を既定 ON にする。対局モードのチート防止
     * 既定 (OFF) や、ユーザーが対局用に設定した表示設定を汚さない。観戦側で
     * 明示的にトグルした値は観戦用名前空間に永続化され尊重される。
     */
    spectateMode?: boolean;
    /**
     * 棋譜を見るだけの画面（棋譜ビューア・ライブ観戦・公開棋譜）。対局開始・対局再開・棋譜読込・
     * 局面編集・平手に戻すを出さない（PC・スマホとも）。盤は操作できず（駒を動かして変化を作れない）、
     * 解析もできない。できるのは、棋譜の再生、評価値グラフ、読み筋の再生、棋譜にある分岐の閲覧。
     * 調べたいときは研究ノートで開く。対局したいときは、ページ側が `onPositionSnapshot` で受けた
     * 局面を対局ページへ引き継ぐ。
     */
    viewerMode?: boolean;
    /**
     * 画面の種類。`"play"` は対局専用の画面（AI と指す）で、対局の設定 → 対局 → 終局の流れだけを
     * 出す。棋譜の読み込み・駒を動かす検討・棋譜の解析は出さず（研究ノートで行う）、対局中の解析は
     * いまの局面のヒントだけにする。省略時は、対局と検討を兼ねた画面。
     */
    screen?: "play";
    /**
     * `screen="play"` の盤と駒箱で、研究ノートの開始局面を並べる。編集の画面だけを出し、保存してある対局の
     * 設定（先後・相手）は使わず、書き換えもしない。並べた局面は `onOpenAsStudy` で受け取る。
     */
    studyPosition?: StudyPositionEditing;
    /** 対局の進み具合（設定・対局中・終局後など）が変わったときに呼ぶ。 */
    onPlayPhaseChange?: (phase: PlayPhase) => void;
    /** 対局画面の盤の準備ができ、`initialReview` があればその取り込みも終えたときに呼ぶ。 */
    onPlayReady?: () => void;
    /**
     * 対局画面で、盤の準備ができたら開始局面の編集を開いて始める。`"restored"` は控えた局面の編集の続きで、
     * 局面を読めずに平手で始まったときは開かない。`"requested"` は利用者が編集を選んだときで、いつも開く。
     */
    openEditorOnReady?: OpenEditorOnReady;
    /**
     * 対局画面の設定中・編集中に、対局の始まり（開始局面とそこまでの手順）が変わったときに呼ぶ。平手と、
     * 選択肢にある駒落ちを選んだときは null。控えて、画面を開き直したときに `initialReview` で戻すのに使う。
     * 研究ノートへ移るときにも、戻ったときの分として呼ぶ。
     */
    onPlayStartEdited?: (start: EditedStart | null) => void;
    /**
     * 利用者がこの画面で開始局面を選び直す・編集する・研究ノートへ移るのどれかをするまで、
     * `onPlayStartEdited` で知らせない。別の画面から引き継いだ局面を出しただけで、控えてある局面を失わない
     * ようにする。
     */
    reportStartAfterChoice?: boolean;
    /** 対局画面の対局を残し、続きから指せるようにする口。省略時は残さない。 */
    playSaves?: PlaySaves;
    /** 対局画面（`screen="play"`）の設定の欄の下に出す、ほかのページへの案内（研究ノートなど）。 */
    playSetupFooter?: React.ReactNode;
    /**
     * PC の盤のすぐ上（対局時計の位置）に、対局時計の代わりに出すコンテンツ
     * （棋譜ビューアの対局者名など）。スマホのレイアウトには出ない。
     */
    boardTopContent?: React.ReactNode;
    /**
     * スマホの盤の上の 1 行（手数・反転・サウンドの行）の左側に出すコンテンツ
     * （棋譜ビューアの対局者名など）。PC のレイアウトには出ない。
     */
    mobileHeaderContent?: React.ReactNode;
    /**
     * スマホの検討の画面で、評価値の行（「グラフ・読み筋」の隣）に足す操作（棋譜ビューアの
     * 「研究ノートで開く」など）。最初の画面に収まる位置なので、その画面の主な操作を置く。
     */
    mobileReviewActions?: React.ReactNode;
    /** 棋譜を見るだけの画面で、指し手が無いときに棋譜の欄へ出す内容（高さ 36px に収める） */
    reviewEmptyNote?: React.ReactNode;
    /**
     * 評価値グラフを常に出す（PC。折りたたみの操作を出さない）。棋譜ビューアのように、
     * 対局中ではなくグラフを隠す理由の無い画面で指定する。指定しない画面は、対局中だけ
     * 既定で閉じ、それ以外（対局前・検討・観戦）は既定で開く（どちらも利用者が開閉できる）。
     */
    evalGraphPinned?: boolean;
    /** 棋譜検討モード時に左サイドバー位置に表示するコンテンツ */
    reviewLeftContent?: React.ReactNode;
    /** 棋譜検討モードの主な操作（「研究ノートで開く」）。PC では対局情報の上か、狭い窓では盤の上の行に出す */
    reviewPrimaryAction?: React.ReactNode;
    /** 棋譜検討モードのほかの操作（「この局面から対局」など）。PC の対局情報の上に出す */
    reviewSecondaryActions?: React.ReactNode;
    /** 棋譜検討モード時に 3 カラムの上部へ全幅で表示するコンテンツ（観戦スコアボード等） */
    reviewTopContent?: React.ReactNode;
    /** 外部エンジン管理パネルを開くコールバック（Desktop用） */
    onOpenEngineManager?: (openNnueLibrary: () => void) => void;
    /** 起動中外部エンジン設定パネルを開くコールバック（Desktop用） */
    onOpenEngineSettings?: (info: {
        side: "sente" | "gote" | "analysis";
        engineId: string;
        sessionId: string | null;
    }) => void;
    /**
     * 読み込んだ棋譜を研究ノートにするコールバック。指定すると、棋譜読込の欄の下に
     * 「棋譜から研究ノートを作る」を出す（指し手があり、変則ルールでない棋譜のときだけ）。
     */
    onOpenAsStudy?: (
        tree: KifuTree,
        info: {
            /** 読み込んだ棋譜に書かれていた対局者名（いま開いている棋譜がその棋譜のままのとき）。 */
            players?: { sente?: string; gote?: string };
        },
    ) => void;
}

export function ShogiMatch({
    engineOptions,
    defaultSides = {
        sente: { role: "engine", engineId: engineOptions[0]?.id },
        gote: { role: "engine", engineId: engineOptions[0]?.id },
    },
    initialMainTimeMs = 0,
    initialByoyomiMs = DEFAULT_BYOYOMI_MS,
    maxLogs = DEFAULT_MAX_LOGS,
    fetchLegalMoves,
    isDevMode = false,
    manifestUrl,
    onRequestNnueFilePath,
    nnueAccount,
    defaultNnuePresetKey,
    aiIconUrl,
    dogSoundBaseUrl,
    allowAnalysisDuringMatch,
    analysisMarkers = EMPTY_ANALYSIS_MARKERS,
    initialReview,
    onPositionSnapshot,
    onAnalysisSnapshotChange,
    initialAnalysisEntries = null,
    reviewMode,
    spectateMode,
    viewerMode = false,
    screen,
    studyPosition,
    playSetupFooter,
    onPlayPhaseChange,
    onPlayReady,
    openEditorOnReady,
    onPlayStartEdited,
    reportStartAfterChoice,
    playSaves,
    boardTopContent,
    mobileHeaderContent,
    mobileReviewActions,
    reviewEmptyNote,
    evalGraphPinned = false,
    reviewLeftContent,
    reviewPrimaryAction,
    reviewSecondaryActions,
    reviewTopContent,
    onOpenEngineManager,
    onOpenEngineSettings,
    onOpenAsStudy,
}: ShogiMatchProps): ReactElement {
    // デフォルトの NNUE 選択（props のプリセットキーを使用、未指定時は DEFAULT_PRESET_KEY）
    const defaultNnueSelection = createDefaultNnueSelection(
        defaultNnuePresetKey ?? DEFAULT_PRESET_KEY,
    );
    const emptyBoard: BoardState = Object.fromEntries(
        getAllSquares().map((sq) => [sq, null]),
    ) as BoardState;
    const {
        sides: savedSides,
        setSides,
        timeSettings,
        setTimeSettings,
        hintMultiPv,
        setHintMultiPv,
        displaySettings,
        setDisplaySettings,
        analysisSettings,
        setAnalysisSettings,
        analysisEngineId,
        setAnalysisEngineId,
        passRightsSettings,
        setPassRightsSettings,
        engineThreads,
        setEngineThreads,
        engineSearchLimits,
        setEngineSearchLimits,
    } = useMatchPreferences({
        // 対局画面の設定は、初めて開いたときに既定値を書き込む。局面を並べるだけのときは触らせない。
        screen: studyPosition ? undefined : screen,
        keepSides: studyPosition !== undefined,
        spectateMode,
        defaultSides,
        initialMainTimeMs,
        initialByoyomiMs,
        engineOptions,
    });
    const sides = studyPosition ? STUDY_POSITION_SIDES : savedSides;

    // 盤面状態管理（統合フック）
    const {
        position,
        setPosition,
        positionReady,
        setPositionReady,
        setInitialBoard,
        setBasePosition,
        lastMove,
        setLastMove,
        selection,
        setSelection,
        promotionSelection,
        setPromotionSelection,
        message,
        setMessage,
        gameResult,
        setGameResult,
        showResultDialog,
        setShowResultDialog,
        editOwner,
        setEditOwner,
        editPieceType,
        setEditPieceType,
        editPromoted,
        setEditPromoted,
        editFromSquare,
        setEditFromSquare,
        startSfen,
        setStartSfen,
        initializeBoard,
    } = useBoardState({
        initialPosition: {
            board: emptyBoard,
            hands: createEmptyHands(),
            turn: "sente",
            ply: 1,
        },
    });
    const initializeBoardEvent = useEffectEvent(initializeBoard);
    const [isMatchRunning, setIsMatchRunning] = useState(false);
    const [isEditMode, setIsEditMode] = useState(!viewerMode);
    const isPlayScreen = screen === "play";
    // 対局画面では、利用者が「局面を変えて指す」を開いている間だけ盤を編集できる。
    const [positionEditOpen, setPositionEditOpen] = useState(false);
    const editAllowed =
        canEditPosition({ isEditMode, viewerMode }) && (!isPlayScreen || positionEditOpen);
    const [isPaused, setIsPaused] = useState(false);
    // 対局画面の進み具合。終局の結果があれば、一時停止より優先する（一時停止中に投了したときも
    // 結果の画面へ移る）。
    const playPhase: PlayPhase = isMatchRunning
        ? "playing"
        : gameResult
          ? "finished"
          : isPaused
            ? "paused"
            : positionEditOpen
              ? "editing"
              : "setup";
    // この対局で指し始めた手数（読み込んだ・引き継いだ棋譜の途中から始めた対局では 0 でない）。待ったで戻せる範囲に使う。
    const [matchStartPly, setMatchStartPly] = useState(0);
    const {
        liveSearchInfo,
        clearLiveSearchDisplay,
        recordSearchComplete,
        getPendingSearchStats,
        deletePendingSearchStats,
        pushLiveInfo,
    } = useLiveSearchInfo({ isMatchRunning });
    // モバイル判定
    const isMobileScreen = useIsMobile();
    const viewerColumns = useViewerColumns();
    const isMobile = viewerMode ? viewerColumns === "stacked" : isMobileScreen;
    // 検討モード: 編集モードでも対局中でも一時停止中でもない状態
    // 自由に棋譜を閲覧し、分岐を作成できる
    const isReviewMode = !isEditMode && !isMatchRunning && !isPaused;
    const isCpuGame = sides.sente.role === "engine" || sides.gote.role === "engine";
    const { playSound, playMoveSound, playMatchEndSound, playCountdownSound } = useMatchSounds({
        displaySettings,
        isCpuGame,
        dogSoundBaseUrl,
    });
    // UI状態管理（統合フック）
    const {
        flipBoard,
        setFlipBoard,
        kifuViewMode,
        setKifuViewMode,
        pvPreview,
        setPvPreview,
        selectedMoveDetailPly,
        setSelectedMoveDetailPly,
        selectedBranchNodeId,
        setSelectedBranchNodeId,
        lastAddedBranchInfo,
        setLastAddedBranchInfo,
        batchAnalysis,
        setBatchAnalysis,
    } = useUIState();

    // ダイアログ状態管理
    const {
        isImportDialogOpen,
        setIsImportDialogOpen,
        isNnueManagerOpen,
        nnueManagerOpenReason,
        openNnueManager,
        closeNnueManager,
        clearNnueManagerOpenReason,
        isDisplaySettingsOpen,
        setIsDisplaySettingsOpen,
        isAboutOpen,
        setIsAboutOpen,
    } = useDialogs();

    // エンジン再起動用のref（useNnueManagerで使用）
    const restartEngineForNnueRef = useRef<
        ((side: Player, selection?: NnueSelection) => Promise<void>) | null
    >(null);

    // NNUE管理（統合フック）
    const {
        senteNnueSelection,
        handleSenteNnueSelectionChange,
        goteNnueSelection,
        handleGoteNnueSelectionChange,
        analysisNnueSelection,
        setAnalysisNnueSelection,
        analysisNnueId,
        nnueList,
        isNnueListLoading,
        presets,
        isPresetsLoading,
        presetConfigs,
        resolveNnue,
        waitForNnueSelection,
    } = useNnueManager({
        defaultNnueSelection,
        manifestUrl,
        restartEngineForNnue: (side, selection) =>
            restartEngineForNnueRef.current?.(side, selection) ?? Promise.resolve(),
    });

    const effectiveAnalysisNnueSelection = usePlayHintNnueSelection({
        isPlayScreen,
        sides,
        engineOptions,
        senteNnueSelection,
        goteNnueSelection,
        analysisNnueSelection,
        resolveNnue,
        nnueCount: nnueList.length,
    });

    // 分析用 NNUE 変更時に一括解析をリセット（プール破棄に伴う UI 同期）
    const prevAnalysisNnueSelectionRef = useRef(analysisNnueSelection);
    useEffect(() => {
        const prev = prevAnalysisNnueSelectionRef.current;
        if (
            prev.presetKey !== analysisNnueSelection.presetKey ||
            prev.nnueId !== analysisNnueSelection.nnueId
        ) {
            prevAnalysisNnueSelectionRef.current = analysisNnueSelection;
            // 一括解析中なら UI をリセット
            setBatchAnalysis(null);
        }
    }, [analysisNnueSelection, setBatchAnalysis]);

    // positionRef を先に定義（コールバックで使用するため）
    const positionRef = useRef<PositionState>(position);
    // 編集操作のバージョンカウンター（非同期SFEN計算の競合状態を防止）
    const editVersionRef = useRef(0);

    // ナビゲーションからの局面変更コールバック
    const handleNavigationPositionChange = (
        newPosition: PositionState,
        lastMoveInfo?: { from?: string; to: string },
    ) => {
        setPosition(newPosition);
        positionRef.current = newPosition;
        // 選びかけの駒と成り・不成は、替わる前の局面のもの
        setSelection(null);
        setPromotionSelection(null);
        // ナビゲーションからのlastMove情報を反映
        if (lastMoveInfo) {
            setLastMove({
                from: (lastMoveInfo.from ?? null) as Square | null,
                to: lastMoveInfo.to as Square,
                promotes: false, // ナビゲーションでは成り情報を追跡しない
            });
        } else {
            setLastMove(undefined);
        }
    };

    // 棋譜ナビゲーション管理フック
    const navigation = useKifuNavigation({
        initialPosition: position,
        initialSfen: startSfen,
        onPositionChange: handleNavigationPositionChange,
    });

    // navigation.resetの参照をrefで保持（初期化useEffectで使用）
    // navigation オブジェクト全体は useKifuNavigation 内で再生成されるため、
    // reset メソッドのみを保持して不要な再実行を防ぐ
    const navigationResetRef = useRef(navigation.reset);
    navigationResetRef.current = navigation.reset;

    // 互換性用のmoves配列
    const moves = navigation.getMovesArray();

    // 棋譜＋評価値データ
    const {
        kifMoves,
        evalHistory,
        mainLineEvalHistory,
        boardHistory,
        positionHistory,
        branchMarkers,
        recordEvalByPly,
        recordEvalByNodeId,
        clearEvalByPly,
        clearEvalByNodeId,
        addPvAsBranch,
    } = navigation;

    // 評価値グラフ用: ビューモードに応じて本譜 or 分岐の評価履歴を選択
    // "main" モード時は本譜の評価値を表示
    // "branches" や "selectedBranch" モード時は現在の経路（分岐含む）の評価値を表示
    const displayEvalHistory = kifuViewMode === "main" ? mainLineEvalHistory : evalHistory;

    // 読み筋のウィンドウは PC の並びの列に置く。スマホの並びでは置き場所が無く、盤に重なり、指では動かせない。
    if (isMobile && selectedMoveDetailPly !== null) setSelectedMoveDetailPly(null);
    // 読み筋のウィンドウ（PC）に出す手。開いている間は、見ている手に追従する。
    const selectedMoveDetail = resolveMoveDetail({
        isOpen: selectedMoveDetailPly !== null,
        currentPly: navigation.state.currentPly,
        kifMoves,
        positionHistory,
    });

    // 後手が人間の場合は盤面を反転して手前側に表示
    useEffect(() => {
        setFlipBoard(
            shouldFlipBoardForSides({
                reviewMode: reviewMode === true,
                senteRole: sides.sente.role,
                goteRole: sides.gote.role,
            }),
        );
    }, [reviewMode, setFlipBoard, sides.gote.role, sides.sente.role]);

    // 持ち駒表示用のヘルパー関数（メモ化してMobileBoardSectionの再レンダリングを防ぐ）
    const getHandInfo = (pos: "top" | "bottom") => {
        const owner: Player =
            pos === "top" ? (flipBoard ? "sente" : "gote") : flipBoard ? "gote" : "sente";
        // 検討モードでは手番の持ち駒を選択可能（対局設定に関係なく）。ビューアでは選ばせない。
        const isActiveInReview = isReviewMode && !viewerMode && position.turn === owner;
        const isActiveInMatch =
            !isEditMode &&
            !isReviewMode &&
            position.turn === owner &&
            sides[owner].role === "human";
        return {
            owner,
            hand: owner === "sente" ? position.hands.sente : position.hands.gote,
            isActive: isActiveInReview || isActiveInMatch,
            isAI: !reviewMode && sides[owner].role === "engine",
        };
    };

    const legalCacheRef = useRef<LegalMoveCache | null>(null);
    if (!legalCacheRef.current) legalCacheRef.current = new LegalMoveCache();
    const legalCache = legalCacheRef.current;

    const matchEndedRef = useRef(false);
    const boardSectionRef = useRef<HTMLDivElement>(null);
    const settingsLocked = isMatchRunning;
    // 現在のターン開始時刻（消費時間計算用）
    const turnStartTimeRef = useRef<number>(Date.now());
    const lastPassAtRef = useRef(0);

    // endMatch のための ref（循環依存を回避）
    const endMatchRef = useRef<((result: GameResult) => Promise<void>) | null>(null);

    const stopAllEnginesRef = useRef<() => Promise<void>>(async () => {});
    const prepareEnginesRef = useRef<() => Promise<boolean>>(async () => true);
    const isPausedRef = useRef(isPaused);
    isPausedRef.current = isPaused;

    const {
        clocks,
        clocksRef,
        resetClocks,
        restoreClocks,
        updateClocksForNextTurn,
        stopTicking,
        startTicking,
        endIfFlaggedBeforeMove,
    } = useMatchClock({
        isPlayScreen,
        sides,
        timeSettings,
        engineSearchLimits,
        totalMoves: moves.length,
        isMatchRunning,
        isPaused,
        matchEndedRef,
        endMatchRef,
        setMessage,
    });
    const countdownSide =
        isPlayScreen &&
        isMatchRunning &&
        clocks.ticking !== null &&
        sides[clocks.ticking].role === "human" &&
        timeSettings[clocks.ticking].enabled
            ? clocks.ticking
            : null;
    useCountdownSound({
        side: countdownSide,
        remainingMs: countdownSide
            ? clocks[countdownSide].mainMs + clocks[countdownSide].byoyomiMs
            : 0,
        onCue: playCountdownSound,
    });

    // パス権管理フック
    const passRights = usePassRights({
        passRightsSettings,
        positionRef,
        isMatchRunning,
        moves,
        startSfen,
        legalCache,
        currentTurnRole: sides[position.turn]?.role ?? "human",
    });

    const clearLegalCache = () => {
        legalCache.clear();
        passRights.setCanPassLegal(false);
    };
    // パス権設定変更時にキャッシュもクリアするラッパー
    // （合法手にpassが含まれるかどうかが変わるため）
    const handlePassRightsSettingsChange = (newSettings: PassRightsSettings) => {
        setPassRightsSettings(newSettings);
        clearLegalCache();
    };

    const { endMatch, handleResign } = useMatchEnd({
        tree: navigation.tree,
        matchEndedRef,
        endMatchRef,
        stopAllEnginesRef,
        setGameResult,
        setShowResultDialog,
        playMatchEndSound,
        setIsMatchRunning,
        setIsPaused,
        stopTicking,
        setMessage,
        isPlayScreen,
        sides,
        positionRef,
        position,
        positionReady,
        isMatchRunning,
        startSfen,
        moves,
        fetchLegalMoves,
        passRights,
        legalCache,
    });

    // 手の処理中フラグ（待った・パス等の連打・競合防止用）
    const moveProcessingRef = useRef(false);

    const handleMoveFromEngineRef = useRef<(move: string) => void>(() => {});

    // 評価値更新コールバックのref（useBatchAnalysisで設定）
    const handleEvalUpdateRef = useRef<
        (ply: number, event: import("@shogi/engine-client").EngineInfoEvent) => void
    >(() => {});

    // エンジン管理フックを使用（明示API経由で制御）
    const {
        eventLogs,
        errorLogs,
        engineStatus,
        stopAllEngines,
        prepareEngines,
        isEngineTurn,
        logEngineError,
        isAnalyzing,
        analyzePosition,
        cancelAnalysis,
        engineErrorDetails,
        retryEngine,
        isRetrying,
        isEngineRestarting,
        disposeEngine,
        restartEngineForNnue,
        getClientForSide,
        getAnalysisClient,
    } = useEngineManager({
        sides,
        engineOptions,
        clocksRef,
        startSfen,
        moves,
        positionTurn: position.turn,
        isMatchRunning,
        positionReady,
        passRightsSettings,
        onMoveFromEngine: (move) => handleMoveFromEngineRef.current(move),
        onMatchEnd: endMatch,
        onEvalUpdate: (ply, event) => handleEvalUpdateRef.current(ply, event),
        onSearchComplete: recordSearchComplete,
        onLiveInfo: (side, event) => {
            // 対局停止後や fatal エラー後に flush された info が残留表示を再セットしないようにする
            if (!isMatchRunning || engineStatus[side] === "error") return;
            pushLiveInfo(side, event);
        },
        maxLogs,
        senteNnueSelection,
        goteNnueSelection,
        analysisNnueSelection: effectiveAnalysisNnueSelection,
        resolveNnue,
        allowAnalysisDuringMatch,
        engineThreads,
        engineSearchLimits,
        analysisEngineId,
    });
    stopAllEnginesRef.current = stopAllEngines;
    prepareEnginesRef.current = prepareEngines;

    // fatal なエンジンエラーは対局停止 (isMatchRunning=false) に遷移しないため、
    // error 状態を直接監視してライブ探索表示を消す
    const clearLiveSearchOnEngineError = useEffectEvent(() => clearLiveSearchDisplay());
    useEffect(() => {
        if (engineStatus.sente !== "error" && engineStatus.gote !== "error") return;
        clearLiveSearchOnEngineError();
    }, [engineStatus.sente, engineStatus.gote]);
    restartEngineForNnueRef.current = restartEngineForNnue;

    // role変更時にエンジンを破棄するラッパー
    const handleSidesChange = (newSides: { sente: SideSetting; gote: SideSetting }) => {
        // role が engine から human に変わった場合はエンジンを破棄
        for (const side of ["sente", "gote"] as const) {
            if (sides[side].role === "engine" && newSides[side].role !== "engine") {
                void disposeEngine(side);
            }
        }
        setSides(newSides);
    };

    const {
        analyzingState,
        handleAnalyzePly,
        handleAnalyzeHintPly,
        handleAnalyzeNode,
        handleStartBatchAnalysis,
        handleStartTreeBatchAnalysis,
        handleAnalyzeBranch,
        handleCancelBatchAnalysis,
        playHint,
    } = useMatchAnalysis({
        engineOptions,
        analysisEngineId,
        analysisSettings,
        analysisNnueId,
        analysisNnueSelection: effectiveAnalysisNnueSelection,
        resolveNnue,
        batchAnalysis,
        setBatchAnalysis,
        kifMoves,
        startSfen,
        moves,
        navigation,
        recordEvalByPly,
        recordEvalByNodeId,
        clearEvalByPly,
        clearEvalByNodeId,
        analyzePosition,
        isAnalyzing,
        cancelAnalysis,
        openNnueManager,
        setMessage,
        handleEvalUpdateRef,
        isPlayScreen,
        engineThreads,
        hintMultiPv,
        passRightsSettings,
        isMatchRunning,
        isPaused,
    });

    const { handleUndo, handlePassMove } = useMatchMoves({
        moveProcessingRef,
        matchEndedRef,
        positionRef,
        turnStartTimeRef,
        lastPassAtRef,
        stopAllEnginesRef,
        prepareEnginesRef,
        isPausedRef,
        handleMoveFromEngineRef,
        isPlayScreen,
        matchStartPly,
        sides,
        startSfen,
        moves,
        navigation,
        passRightsSettings,
        passRights,
        fetchLegalMoves,
        legalCache,
        clearLegalCache,
        stopTicking,
        updateClocksForNextTurn,
        endIfFlaggedBeforeMove,
        setIsMatchRunning,
        setIsPaused,
        setLastMove,
        setSelection,
        setPromotionSelection,
        setMessage,
        playMoveSound,
        getPendingSearchStats,
        deletePendingSearchStats,
        logEngineError,
    });

    // キーボード・ホイールナビゲーション用のgoForward（分岐対応）
    const handleKeyboardForward = () => {
        navigation.goForward(selectedBranchNodeId ?? undefined);
    };

    // キーボード・ホイールナビゲーション（対局中は無効）
    // selectedBranchNodeIdがある場合は、分岐に沿って進む
    useKifuKeyboardNavigation({
        onForward: handleKeyboardForward,
        onBack: navigation.goBack,
        onToStart: navigation.goToStart,
        onToEnd: navigation.goToEnd,
        // 対局画面では、終局後だけ棋譜を送れる（設定中・一時停止中に局面を動かさせない）。
        disabled: isMatchRunning || (isPlayScreen && playPhase !== "finished"),
        containerRef: boardSectionRef,
        enableWheelNavigation: displaySettings.enableWheelNavigation,
    });

    useEffect(() => {
        let cancelled = false;
        const service = getPositionService();

        const init = async () => {
            try {
                const pos = await service.getInitialBoard();
                if (cancelled) return;
                positionRef.current = pos;
                let sfen = "startpos";
                try {
                    sfen = await service.boardToSfen(pos);
                } catch (error) {
                    if (!cancelled) {
                        setMessage({
                            text: t("match.board.positionToSfenError", { error: String(error) }),
                            type: "error",
                        });
                    }
                }
                if (!cancelled) {
                    // 局面・initialBoard・basePosition・startSfen・positionReady を一括設定
                    initializeBoardEvent(pos, sfen);
                    navigationResetRef.current(pos, sfen);
                }
            } catch (error) {
                if (!cancelled) {
                    setMessage({
                        text: t("match.board.initialPositionError", { error: String(error) }),
                        type: "error",
                    });
                }
            }
        };

        void init();
        return () => {
            cancelled = true;
        };
    }, [setMessage]);

    const grid = (() => {
        const g = boardToGrid(position.board);
        return flipBoard ? [...g].reverse().map((row) => [...row].reverse()) : g;
    })();

    const refreshStartSfen = async (pos: PositionState): Promise<string> => {
        try {
            const sfen = await getPositionService().boardToSfen(pos);
            setStartSfen(sfen);
            return sfen;
        } catch (error) {
            setMessage({
                text: t("match.board.positionToSfenError", { error: String(error) }),
                type: "error",
            });
            throw error;
        }
    };

    const matchNnueDownload = useMatchNnueDownload({
        manifestUrl,
        resolveNnue,
        setMessage,
        // 対局画面では、ダウンロードを断っても知らせを出さない（自分でやめただけで、エラーではない）。
        silentOnDecline: isPlayScreen,
    });

    // 対局制御フック
    const {
        pauseAutoPlay,
        enterEditModeFromPaused,
        resumeAutoPlay,
        abortPendingStart,
        cancelPendingStart,
        handleStartReview,
        handleEnterEditMode,
        handleResetToStartpos,
    } = useGameControls({
        positionRef,
        navigation,
        isMatchRunning,
        isPaused,
        isEditMode,
        positionReady,
        // 対局画面の一時停止中は時間を直せないので、続きは止めない。
        startTimeProblem:
            isPlayScreen && isPaused
                ? null
                : matchTimeProblemText(timeSettings, sides, engineSearchLimits),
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
        ensureMatchNnue: matchNnueDownload.ensureMatchNnue,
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
    });

    /** 現在のゲームモードを計算 */
    const gameMode: GameMode = isEditMode
        ? "editing"
        : isMatchRunning
          ? "playing"
          : isPaused
            ? "paused"
            : "reviewing";
    // 持っていない駒（0 枚）を薄く出すのは、局面編集で駒台から駒を足すときだけ。それ以外では
    // 情報が無く、小さい盤では枚数の印が駒に重なって見づらいだけなので出さない。
    const hideEmptyHandPieces = gameMode !== "editing";

    // パス可否判定のため、キャッシュ未作成時は合法手をプリフェッチ
    useLegalMovePrefetch({
        isMatchRunning,
        positionReady,
        positionTurn: position.turn,
        sides,
        moves,
        legalCache,
        passRights,
        startSfen,
        fetchLegalMoves,
    });

    // 編集モードアクション管理フック
    const {
        applyEditedPosition,
        setPiecePromotion,
        placePieceAt,
        handleIncrementHand,
        handleDecrementHand,
    } = useEditModeActions({
        positionRef,
        editVersionRef,
        navigation,
        isEditMode: editAllowed,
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
    });

    const positionEditDnd = usePositionEditDnd({
        editAllowed,
        position,
        positionRef,
        setMessage,
        applyEditedPosition,
        setPiecePromotion,
    });

    const pieceBox = usePieceBox({
        editAllowed,
        position,
        positionRef,
        owner: editOwner,
        setOwner: setEditOwner,
        picked: editPieceType,
        setPicked: setEditPieceType,
        fromSquare: editFromSquare,
        setFromSquare: setEditFromSquare,
        applyEditedPosition,
        setPiecePromotion,
        showSenteSide: () => setFlipBoard(false),
    });
    const editHistory = usePositionEditHistory({
        editing: playPhase === "editing",
        position,
        applyEditedPosition: (next) => {
            // ドラッグ中 (動かし始める前も含む) の駒は戻した局面には無いことがあり、落とすと駒が増える。
            positionEditDnd.dndController.cleanup();
            return applyEditedPosition(next);
        },
    });

    // 指し手実行管理フック
    const {
        handleSquareSelect,
        handlePromotionChoice,
        handleHandSelect,
        applyUsiMove,
        getLegalSet,
    } = useMoveExecution({
        position,
        navigation,
        isEditMode,
        isReviewMode,
        isPaused,
        positionReady,
        fetchLegalMoves,
        startSfen,
        moves,
        legalCache,
        clearLegalCache,
        setCanPassLegal: passRights.setCanPassLegal,
        getPassRightsOption: passRights.getPassRightsOption,
        updateClocksForNextTurn,
        endIfFlaggedBeforeMove,
        turnStartTimeRef,
        isEngineTurn,
        selection,
        setSelection,
        promotionSelection,
        setPromotionSelection,
        setLastMove,
        setMessage: (message, code) => setMessage(message && code ? { ...message, code } : message),
        setLastAddedBranchInfo,
        editFromSquare,
        setEditFromSquare,
        editPieceType: pieceBox.picked,
        setEditPieceType,
        editOwner,
        editPromoted,
        placePieceAt,
        moveProcessingRef,
        // 人の手は applyMoveAndUpdateState を通らないので、駒音はここで鳴らす。
        onHumanMoveApplied: (move, before, after) => playMoveSound(move, before, after, "self"),
    });

    const draggingMoves =
        isPlayScreen &&
        canDragPlayMove({ isMatchRunning, sides, turn: position.turn, promotionSelection });
    const positionKey = buildLegalCacheKey(startSfen, moves, passRights.getPassRightsOption());
    const playMoveDnd = usePlayMoveDnd({
        enabled: draggingMoves,
        position,
        positionKey,
        setSelection,
        onSquareSelect: (square, shiftKey, picked) =>
            void handleSquareSelect(square, shiftKey, picked),
    });
    const activeDnd = draggingMoves ? playMoveDnd : positionEditDnd;

    // 選んでいる駒の影（マウスを乗せた行き先に出す）。局面編集中は選択の意味が違うので出さない
    // 手番の開始時に取得済みなら、駒の選択と同じ描画で合法手を示せる。
    const moveShadow = useMoveShadow({
        enabled: !isEditMode,
        selection,
        grid,
        turn: position.turn,
        positionKey,
        cachedLegal: selection && legalCache.isCached(positionKey) ? legalCache.getCached() : null,
        getLegalSet,
    });

    // 棋譜インポート・エクスポート管理フック
    const { handleCopyKif, importSfen, importKif, importTree } = useKifuImportExport({
        record: viewerMode ? (initialReview?.record ?? {}) : undefined,
        localResult: gameResult,
        navigation,
        passRightsSettings,
        clearLegalCache,
        resetClocks,
        kifMoves,
        boardHistory,
        sides,
        startSfen,
        setLastMove,
        setSelection,
        setMessage,
        setPositionReady,
        setBasePosition,
        setStartSfen,
        setInitialBoard,
        setLastAddedBranchInfo,
        setIsEditMode,
        setIsMatchRunning,
        setIsPaused,
        abortPendingStart,
    });

    // 棋譜読込で読んだ棋譜の対局者名を覚えておく（研究ノートにするときの表題に使う）。
    // 別の棋譜（KIF を含む）を読んだら忘れ、同じ棋譜のままかは開始局面と本譜の手順で見分ける。
    const { importSfenFromPanel, importKifFromPanel, playersFor } = useImportedKifuPlayers({
        importSfen,
        importKif,
    });

    // initialReview を取り込む。live 観戦では moves が逐次伸びた場合だけ importSfen で
    // 末尾まで再構築し、コメントだけが遅れて届いた場合は既存ノードへ差分適用する。
    const {
        ready: playPositionReady,
        loading: reviewLoading,
        imported: reviewImported,
    } = useInitialReviewSync({
        positionReady,
        initialReview,
        navigation,
        importSfen,
        onImportError: isPlayScreen
            ? () =>
                  setMessage({
                      text: t("match.studyLaunch.loadPositionError"),
                      type: "error",
                  })
            : undefined,
    });

    useMatchSnapshotReports({
        startSfen,
        moves,
        kifMoves,
        analysisSettings,
        positionLoaded: !viewerMode || !initialReview || reviewImported,
        onPositionSnapshot,
        onAnalysisSnapshotChange,
    });

    useInitialAnalysisEntries({
        positionReady,
        initialAnalysisEntries,
        clearEvalByPly,
        recordEvalByPly,
    });

    // 棋譜の手数選択コールバック（巻き戻し・リプレイ用）
    const handlePlySelect = (ply: number) => {
        // 対局中は自動進行を一時停止し、編集モードに戻す
        if (isMatchRunning) {
            setIsMatchRunning(false);
            setIsEditMode(true);
            stopTicking();
            void stopAllEngines();
        }
        // 指定手数に移動（lastMoveはonPositionChangeで自動設定される）
        navigation.goToPly(ply);
    };

    // PVを分岐として追加するコールバック（シグナル付き）
    const handleAddPvAsBranch = (ply: number, pv: string[]) => {
        // 分岐が実際に追加された場合、ply+firstMoveを記録
        addPvAsBranch(ply, pv, (info) => {
            setLastAddedBranchInfo(info);
        });
    };

    // PVプレビューを開くコールバック
    const handlePreviewPv = (
        ply: number,
        pv: string[],
        evalCp?: number,
        evalMate?: number,
        startPosition?: PositionState,
    ) => {
        // PVはply手目を指した後の局面から計算されている
        // positionHistory[ply-1] = ply手目を指した後の局面（0 手目の局面は持たないので、呼び出し側が渡す）
        const startPos = startPosition ?? positionHistory[ply - 1];
        if (!startPos) return;

        setPvPreview({
            ply,
            pv,
            startPosition: startPos,
            evalCp,
            evalMate,
        });
    };

    // 手の詳細を選択するコールバック（右パネル表示用）
    const handleMoveDetailSelect = (move: KifMove | null, pos: PositionState | null) => {
        if (move && pos) {
            setSelectedMoveDetailPly({ ply: move.ply, position: pos });
        } else {
            setSelectedMoveDetailPly(null);
        }
    };

    // 棋譜を見るだけの画面では、読み込み中の文を棋譜の欄に出す（盤には重ねない）。
    const candidateNote =
        positionReady || viewerMode ? null : t("match.studyLaunch.loadingPositionMessage");
    const isDraggingPiece =
        (editAllowed || draggingMoves) && activeDnd.dndController.state.isDragging;
    // 棋譜を見るだけの画面（ビューア）は、盤を操作させない。局面の編集も、駒を動かして変化を
    // 作ることもできない（調べたいときは、研究ノートで開く）。
    // 対局画面も、設定中（局面編集を開いていないとき）と終局後は盤を操作させない
    // （駒を動かして調べるのは研究ノート）。
    const boardLockedInViewer =
        viewerMode || (isPlayScreen && (playPhase === "setup" || playPhase === "finished"));
    const internalEngineId = engineOptions[0]?.id ?? "wasm";

    // Props グループ化: 対局設定
    const matchSettings: MatchSettingsProps = {
        sides,
        handleSidesChange,
        analysisEngineId,
        setAnalysisEngineId,
        timeSettings,
        setTimeSettings,
        passRightsSettings,
        handlePassRightsSettingsChange,
        settingsLocked,
        isDevMode,
        engineThreads,
        setEngineThreads,
        engineSearchLimits,
        setEngineSearchLimits,
        senteNnueSelection,
        handleSenteNnueSelectionChange,
        goteNnueSelection,
        handleGoteNnueSelectionChange,
        nnueList,
        presets,
        isPresetsLoading,
        internalEngineId,
        engineOptions,
        onOpenEngineManager: onOpenEngineManager
            ? () => onOpenEngineManager(openNnueManager)
            : undefined,
        onOpenEngineSettings: onOpenEngineSettings
            ? (side: "sente" | "gote" | "analysis") => {
                  let engineId: string | undefined;
                  let client = null;
                  if (side === "analysis") {
                      engineId = analysisEngineId;
                      client = getAnalysisClient();
                  } else {
                      const setting = sides[side];
                      engineId = setting.role === "engine" ? setting.engineId : undefined;
                      client = getClientForSide(side);
                  }
                  if (!engineId) return false;
                  const sessionId = client?.getSessionId?.() ?? null;
                  onOpenEngineSettings({ side, engineId, sessionId });
                  return sessionId !== null;
              }
            : undefined,
        setIsDisplaySettingsOpen,
    };

    // Props グループ化: 盤面状態
    const boardState: BoardStateProps = {
        position,
        clocks,
        grid,
        gameMode,
        message,
        selection,
        moveShadow,
        promotionSelection,
        lastMove,
        moves,
        canUndo: undoMoveCount(sides, position.turn, moves.length - matchStartPly) > 0,
        editFromSquare,
        flipBoard,
        displaySettings,
        setDisplaySettings,
        onFlipBoardChange: setFlipBoard,
    };

    // Props グループ化: ダイアログ状態
    const dialogState: DialogStateProps = {
        gameResult,
        showResultDialog,
        setShowResultDialog,
        pvPreview,
        setPvPreview,
        isNnueManagerOpen,
        openNnueManager,
        closeNnueManager,
        nnueManagerOpenReason,
        clearNnueManagerOpenReason,
        manifestUrl,
        onRequestNnueFilePath,
        nnueAccount,
        selectedMoveDetail,
        setSelectedMoveDetailPly,
        isAboutOpen,
        setIsAboutOpen,
    };

    // Props グループ化: 解析機能
    const analysisProps: AnalysisProps = {
        analysisSettings,
        setAnalysisSettings,
        analysisNnueSelection,
        setAnalysisNnueSelection,
        isNnueListLoading,
        presetConfigs,
        isAnalyzing,
        analyzingState,
        batchAnalysis,
        handleAnalyzePly,
        handleAnalyzeHintPly,
        handleStartBatchAnalysis,
        handleCancelBatchAnalysis,
        handleAnalyzeNode,
        handleAnalyzeBranch,
        handleStartTreeBatchAnalysis,
    };

    // Props グループ化: ナビゲーション・棋譜
    const navigationProps: NavigationProps = {
        navigationState: {
            currentPly: navigation.state.currentPly,
            totalPly: navigation.state.totalPly,
            isRewound: navigation.state.isRewound,
            canGoForward: navigation.state.canGoForward,
            hasBranches: navigation.state.hasBranches,
            currentBranchIndex: navigation.state.currentBranchIndex,
            branchCount: navigation.state.branchCount,
            isOnMainLine: navigation.state.isOnMainLine,
        },
        navigationHandlers: {
            goBack: navigation.goBack,
            goForward: handleKeyboardForward,
            goBackBy: navigation.goBackBy,
            goForwardBy: navigation.goForwardBy,
            goToStart: navigation.goToStart,
            goToEnd: navigation.goToEnd,
            switchBranch: navigation.switchBranch,
            promoteCurrentLine: navigation.promoteCurrentLine,
            goToNodeById: navigation.goToNodeById,
            switchBranchAtNode: navigation.switchBranchAtNode,
        },
        kifMoves,
        evalHistory,
        displayEvalHistory,
        positionHistory,
        kifuTree: navigation.tree,
        selectedBranchNodeId,
        setSelectedBranchNodeId,
        branchMarkers,
        analysisMarkers,
        lastAddedBranchInfo,
        setLastAddedBranchInfo,
        handleAddPvAsBranch,
        handlePreviewPv,
        kifuViewMode,
        setKifuViewMode,
        handlePlySelect,
        handleCopyKif,
        handleMoveDetailSelect,
    };

    // Props グループ化: 盤面操作ハンドラー
    const boardHandlers: BoardHandlersProps = {
        hideEmptyHandPieces,
        getHandInfo,
        handleSquareSelect: boardLockedInViewer ? async () => {} : handleSquareSelect,
        handlePromotionChoice,
        handleHandSelect: boardLockedInViewer ? () => {} : handleHandSelect,
        applyUsiMove: boardLockedInViewer ? async () => false : applyUsiMove,
        handleHandPiecePointerDown: activeDnd.handleHandPiecePointerDown,
        handlePiecePointerDown: activeDnd.handlePiecePointerDown,
        handlePieceTogglePromote: positionEditDnd.handlePieceTogglePromote,
        handleIncrementHand: boardLockedInViewer ? () => {} : handleIncrementHand,
        handleDecrementHand: boardLockedInViewer ? () => {} : handleDecrementHand,
        handleResetToStartpos,
        pauseAutoPlay,
        resumeAutoPlay: () => void resumeAutoPlay(),
        handleStartReview,
        handleEnterEditMode,
        enterEditModeFromPaused,
        handleResign,
        handleUndo,
        setIsImportDialogOpen,
        shouldRenderPassButton: passRights.shouldRenderPassButton,
        canMakePassMove: passRights.canMakePassMove,
        passButtonDisabledReason: passRights.passButtonDisabledReason,
        handlePassMove,
        isDraggingPiece,
        boardSectionRef,
    };

    // Props グループ化: PC専用
    const pcSpecificProps: PCSpecificProps = {
        matchLayoutClasses: MATCH_LAYOUT_CLASSES,
        candidateNote,
        isImportDialogOpen,
        importSfen: importSfenFromPanel,
        importKif: importKifFromPanel,
        positionReady,
        isDevMode,
        eventLogs,
        errorLogs,
        engineErrorDetails,
        retryEngine,
        isRetrying,
        isDisplaySettingsOpen,
        onDisplaySettingsOpenChange: setIsDisplaySettingsOpen,
        reviewMode,
        reviewLeftContent,
        reviewPrimaryAction,
        reviewSecondaryActions,
        reviewTopContent,
    };

    // 対局中に出す AI の読み。対局が止まった後や、その AI がエラーになった後は出さない。
    const visibleLiveSearch =
        isMatchRunning && liveSearchInfo && engineStatus[liveSearchInfo.side] !== "error"
            ? liveSearchInfo
            : null;

    // Props グループ化: Mobile専用
    const mobileSpecificProps: MobileSpecificProps = {
        searchInfo:
            !isPlayScreen && displaySettings.showSearchInfo && visibleLiveSearch ? (
                <SearchInfoPanel
                    side={visibleLiveSearch.side}
                    info={visibleLiveSearch.event}
                    isMobile
                />
            ) : null,
        isReviewMode,
        onOpenAbout: () => setIsAboutOpen(true),
        onImportSfen: importSfenFromPanel,
        onImportKif: importKifFromPanel,
    };

    // 研究ノートにできるのは、どの手も研究ノートに入れられる書式の棋譜（パスも入れられる）。指し手が無くても
    // （編集した局面だけでも）、その局面から検討を始めるノートにできる。ただし局面の編集中は、
    // 棋譜のツリーが編集前の局面のままなので、指し手の無い状態では出さない（確定してから）。
    const canOpenAsStudy =
        onOpenAsStudy !== undefined &&
        !isMatchRunning &&
        (!isEditMode || navigation.tree.nodes.size > 1) &&
        [...navigation.tree.nodes.values()].every(
            (node) => node.usiMove === null || isStudyUsiMove(node.usiMove),
        );
    const kifuImportExtra = canOpenAsStudy ? (
        <div className="flex flex-col gap-1 border-t border-border pt-3">
            <button
                type="button"
                className="w-full rounded-md border border-border bg-wafuu-washi py-2 text-sm font-medium text-wafuu-sumi transition-colors hover:bg-wafuu-washi-warm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => {
                    onOpenAsStudy?.(navigation.tree, {
                        players: playersFor(startSfen, navigation.getMainLineMoves()),
                    });
                }}
            >
                {navigation.tree.nodes.size > 1
                    ? t("match.studyLaunch.createFromRecordButton")
                    : t("match.studyLaunch.createFromPositionButton")}
            </button>
            <p className="text-xs text-wafuu-sumi-light">
                {navigation.tree.nodes.size > 1
                    ? t("match.studyLaunch.recordDescription", { count: navigation.state.totalPly })
                    : t("match.studyLaunch.positionDescription")}
            </p>
        </div>
    ) : null;

    const playSetup = usePlaySetupFrom({
        sides,
        onSidesChange: handleSidesChange,
        timeSettings,
        onTimeSettingsChange: setTimeSettings,
        settingsLocked,
        senteNnueSelection,
        onSenteNnueSelectionChange: handleSenteNnueSelectionChange,
        goteNnueSelection,
        onGoteNnueSelectionChange: handleGoteNnueSelectionChange,
        nnueList,
        presets,
        internalEngineId,
        engineOptions,
        engineThreads,
        onEngineThreadsChange: setEngineThreads,
        engineSearchLimits,
        onEngineSearchLimitsChange: setEngineSearchLimits,
    });

    // 対局画面（screen="play"）の進行と操作
    const playConfig = usePlayScreen({
        isPlayScreen,
        studyPosition,
        playPhase,
        onPlayPhaseChange,
        onPlayReady,
        openEditorOnReady,
        onPlayStartEdited,
        reportStartAfterChoice,
        playSetupFooter,
        liveSearch: visibleLiveSearch,
        message,
        setMessage,
        setSelection,
        setPromotionSelection,
        position,
        positionRef,
        positionReady: playPositionReady,
        startSfen,
        moves,
        navigation,
        isMatchRunning,
        isPaused,
        setIsPaused,
        isEditMode,
        editAllowed,
        setPositionEditOpen: (open) => {
            pieceBox.release();
            setPositionEditOpen(open);
            // 編集の間だけ先手を手前にしていることがあるので、対局の向きに戻す。
            if (positionEditOpen && !open) {
                setFlipBoard(
                    shouldFlipBoardForSides({
                        reviewMode: false,
                        senteRole: sides.sente.role,
                        goteRole: sides.gote.role,
                    }),
                );
            }
        },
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
        editOriginal: editHistory.original,
        importSfen,
        recorder: {
            saves: playSaves,
            // 残りのパス権は棋譜から戻せないので、パス権ありの対局は記録しない。
            records: !passRightsSettings.enabled,
            searchLimits: engineSearchLimits,
            engineThreads,
            clocksRef,
            restoreClocks,
            applySettings: (record) => {
                if (passRightsSettings.enabled) {
                    handlePassRightsSettingsChange({ ...passRightsSettings, enabled: false });
                }
                handleSidesChange(record.sides);
                setTimeSettings(record.timeSettings);
                setEngineSearchLimits(record.searchLimits);
                setEngineThreads(record.engineThreads);
                if (!isSameNnueSelection(record.nnue.sente, senteNnueSelection)) {
                    handleSenteNnueSelectionChange(record.nnue.sente);
                }
                if (!isSameNnueSelection(record.nnue.gote, goteNnueSelection)) {
                    handleGoteNnueSelectionChange(record.nnue.gote);
                }
            },
            importTree,
        },
        onOpenAsStudy,
        drawRandomSide: () =>
            playSetup.kind === "vs-ai" && playSetup.randomSide ? playSetup.drawSide() : null,
    });

    return (
        <ShogiMatchProvider
            config={{
                play: playConfig && {
                    ...playConfig,
                    pieceBox,
                    undoEdit: editHistory.undo,
                    openStudy:
                        playConfig.openStudy &&
                        (() => {
                            // 選んだままの駒は、ノートを作っている間も動かせてしまう。
                            positionEditDnd.dndController.cleanup();
                            pieceBox.release();
                            playConfig.openStudy?.();
                        }),
                },
                kifuImportExtra,
                viewerMode,
                spectateMode,
                reviewReady: playPositionReady,
                reviewLoading: viewerMode && reviewLoading,
                reviewEmptyNote,
                boardTopContent,
                mobileHeaderContent,
                mobileReviewActions,
                evalGraphPinned,
                aiIconUrl,
                soundVoiceSelectable: isCpuGame && Boolean(dogSoundBaseUrl),
                previewSound: (voice) =>
                    playSound("move_opponent", {
                        voice,
                        scene: "move",
                        fallbackWhileLoading: true,
                    }),
                presetIconUrls: Object.fromEntries(
                    presetConfigs.flatMap((preset) =>
                        preset.iconUrl ? [[preset.presetKey, preset.iconUrl]] : [],
                    ),
                ),
                aiPresetKeys: {
                    sente: engineOptions.some(
                        (engine) =>
                            engine.id === sides.sente.engineId && engine.kind === "external",
                    )
                        ? null
                        : senteNnueSelection.presetKey,
                    gote: engineOptions.some(
                        (engine) => engine.id === sides.gote.engineId && engine.kind === "external",
                    )
                        ? null
                        : goteNnueSelection.presetKey,
                },
            }}
        >
            <TooltipProvider delayDuration={TOOLTIP_DELAY_DURATION_MS}>
                <MatchNnueDownloadDialog
                    state={matchNnueDownload}
                    hold={playConfig?.quitConfirmOpen}
                />
                <ShogiMatchLayout
                    // グループ化されたprops
                    matchSettings={matchSettings}
                    boardState={boardState}
                    dialogState={dialogState}
                    analysisProps={analysisProps}
                    navigationProps={navigationProps}
                    boardHandlers={boardHandlers}
                    pcSpecificProps={pcSpecificProps}
                    mobileSpecificProps={mobileSpecificProps}
                    // 個別props
                    isMobile={isMobile}
                    dndController={activeDnd.dndController}
                    isEditMode={isEditMode}
                    isEngineRestarting={isEngineRestarting}
                    isMatchRunning={isMatchRunning}
                    isPaused={isPaused}
                />
                {!isMobile &&
                    !isPlayScreen &&
                    displaySettings.showSearchInfo &&
                    visibleLiveSearch && (
                        <SearchInfoPanel
                            side={visibleLiveSearch.side}
                            info={visibleLiveSearch.event}
                            isMobile={isMobile}
                        />
                    )}
            </TooltipProvider>
        </ShogiMatchProvider>
    );
}
