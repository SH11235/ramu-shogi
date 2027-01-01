/**
 * 研究ノートの画面（Web / Desktop 共通）。
 *
 * 「取り込む → 全体を解析 → 悪手の印から深掘り」が主役になるよう、検討モード（`ShogiMatch`）とは
 * 別に組んでいる。盤・持ち駒・評価値グラフ・読み筋の再生・指し手の入力・解析の実行は
 * 既存の部品とフックをそのまま使う。
 *
 * 画面は保存用の文書（`StudyDocument`）を唯一の元データにする。編集は操作（`StudyOp`）として
 * `onApplyOps` に渡し、呼び出し側が文書を更新して保存層へ流す（ui は保存層に依存しない）。
 */

import {
    createStudyBookExport,
    isStudyPassMove,
    type KifuTree,
    type LastMove,
    type PieceType,
    type Player,
    type PositionState,
    type Square,
    type StudyAnalysisResult,
    type StudyBookReading,
    type StudyBookRecords,
    type StudyDocument,
    type StudyOp,
    studyScoreToKifuEval,
} from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { CSSProperties, Dispatch, ReactElement, ReactNode, SetStateAction } from "react";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { convertPvToDisplay } from "../notation/moveDisplay";
import { useUsageTracker } from "../providers/UsageContext";
import { useBoardPatternContext } from "./board-appearance";
import type { PlayFromPosition } from "./rshogi-play-from-position";
import type { ShogiBoardMark } from "./shogi-board-arrows";
import { KIFU_NAV_STEP_TEN } from "./shogi-match/components/KifuNavigationToolbar";
import { MatchNnueDownloadDialog } from "./shogi-match/components/MatchNnueDownloadDialog";
import { type HandInfo, MobileBoardSection } from "./shogi-match/components/MobileBoardSection";
import { PCBoardContent } from "./shogi-match/components/PCBoardContent";
import { PvPreviewDialog } from "./shogi-match/components/PvPreviewDialog";
import { TOOLTIP_DELAY_DURATION_MS } from "./shogi-match/constants";
import { normalizeCandidateArrowSettings } from "./shogi-match/displaySettingsFields";
import { DISPLAY_SETTINGS_STORAGE_KEY } from "./shogi-match/hooks/useBoardPattern";
import { useKifuKeyboardNavigation } from "./shogi-match/hooks/useKifuKeyboardNavigation";
import { readStoredValue, useLocalStorage } from "./shogi-match/hooks/useLocalStorage";
import { useIsMobile, useMediaQuery } from "./shogi-match/hooks/useMediaQuery";
import { useMoveDrag } from "./shogi-match/hooks/useMoveDrag";
import { useMoveDisplayNotation } from "./shogi-match/hooks/useMoveNotation";
import { useMoveShadow } from "./shogi-match/hooks/useMoveShadow";
import {
    DEFAULT_DISPLAY_SETTINGS,
    type DisplaySettings,
    type EngineOption,
    type Message,
} from "./shogi-match/types";
import { getBoardLabels } from "./shogi-match/utils/coordinateFormat";
import { boardToGrid } from "./shogi-match/utils/positionUtils";
import { resolveStudyThreads } from "./shogi-match/utils/threadOptions";
import { HoldDisplay } from "./study-workspace/HoldDisplay";
import { StudyActionBar } from "./study-workspace/StudyActionBar";
import { StudyAddVariationDialog } from "./study-workspace/StudyAddVariationDialog";
import { useStudyAiComparison } from "./study-workspace/StudyAiComparison";
import type { StudyAnalysisRunState } from "./study-workspace/StudyAnalysisRunControls";
import {
    StudyAnalysisSettings,
    type StudyFullAnalysisStart,
} from "./study-workspace/StudyAnalysisSettings";
import { StudyNextMoveLabel } from "./study-workspace/StudyArrowSwatch";
import { StudyBookExportDialog } from "./study-workspace/StudyBookExportDialog";
import {
    StudyCandidatesPanel,
    type StudyElsewhereActivity,
    type StudyPvRequest,
} from "./study-workspace/StudyCandidatesPanel";
import {
    isStudyCommentOverLimit,
    StudyCommentBox,
    type StudyCommentDraftChange,
} from "./study-workspace/StudyCommentBox";
import { StudyDeleteVariationDialog } from "./study-workspace/StudyDeleteVariationDialog";
import { StudyDesktopLayout } from "./study-workspace/StudyDesktopLayout";
import {
    StudyDiagramDialog,
    type StudyDiagramSource,
    type StudyImageFile,
} from "./study-workspace/StudyDiagramDialog";
import {
    buildStudyEvalGraph,
    StudyEvalGraphPanel,
    type StudyGraphSeries,
} from "./study-workspace/StudyEvalGraphPanel";
import { StudyGameInfo } from "./study-workspace/StudyGameInfo";
import { StudyIconButton } from "./study-workspace/StudyIconButton";
import {
    AlertIcon,
    CommentIcon,
    FlipIcon,
    PencilIcon,
    PlusIcon,
    ShareIcon,
} from "./study-workspace/StudyIcons";
import {
    StudyMobileLayout,
    type StudyMobileTab,
    useStudyMobileMeasure,
} from "./study-workspace/StudyMobileLayout";
import { StudyMobileCopyMenu, StudyMobileMenu } from "./study-workspace/StudyMobileMenu";
import { StudyMoveList } from "./study-workspace/StudyMoveList";
import { StudyNavBar } from "./study-workspace/StudyNavBar";
import { StudyNewNoteDialog, type StudyNewNoteOptions } from "./study-workspace/StudyNewNoteDialog";
import { StudyNotice } from "./study-workspace/StudyNotice";
import {
    compactMove,
    type StudyBandArrow,
    StudyBandVerdict,
    StudyHeadingVerdict,
} from "./study-workspace/StudyPlayedVerdict";
import { StudyPlayFromPositionDialog } from "./study-workspace/StudyPlayFromPositionDialog";
import { type StudyBandLine, StudyPositionBand } from "./study-workspace/StudyPositionBand";
import {
    STUDY_READ_MODE_STATUS,
    type StudyReadKind,
    type StudyReadMode,
} from "./study-workspace/StudyReadModeGroup";
import { STUDY_RETRY_HEADING_ID, StudyRetryPanel } from "./study-workspace/StudyRetryPanel";
import { buildStudyReviewItems, StudyReviewList } from "./study-workspace/StudyReviewList";
import {
    StudySaveIndicator,
    StudySaveProblemBlock,
    StudySaveStrip,
    StudyStatusDetails,
    type StudyWorkspaceSaveStatus,
    studySaveProblem,
} from "./study-workspace/StudySaveStatus";
import { StudySettingsSummary } from "./study-workspace/StudySettingsSummary";
import { StudyTitleDialog } from "./study-workspace/StudyTitleDialog";
import { StudyTreeDialog } from "./study-workspace/StudyTreeDialog";
import { StudyRetryButton, StudyVerdictCounts } from "./study-workspace/StudyVerdictCounts";
import { StudyWorkspaceHeader } from "./study-workspace/StudyWorkspaceHeader";
import { STUDY_BOOK_ENABLED } from "./study-workspace/studyBookRecording";
import { studyCandidatesEmptyText } from "./study-workspace/studyCandidatesEmpty";
import { canCopyStudyDiagram } from "./study-workspace/studyDiagram";
import { takeStudyImportNotice } from "./study-workspace/studyEntry";
import { studyErrorText } from "./study-workspace/studyErrorText";
import {
    exportStudyLineToCsa,
    exportStudyLineToKif,
    exportStudyPositionToSfen,
    studyLineHasPass,
} from "./study-workspace/studyExport";
import {
    type StudyKifuFile,
    type StudyKifuFormat,
    studyDiagramFileName,
    studyKifuFileName,
} from "./study-workspace/studyFile";
import type { StudyKifuSource } from "./study-workspace/studyImport";
import { isDenseMobileComment } from "./study-workspace/studyMobileBoardFit";
import {
    countStudyVerdicts,
    nextStudyVerdictItem,
    studyMoveVerdict,
} from "./study-workspace/studyMoveVerdict";
import {
    hiddenStudyPassBranches,
    STUDY_PASS_ENABLED_KEY,
    visibleStudyPv,
    visibleStudyTree,
} from "./study-workspace/studyPassVisibility";
import {
    playableStudyLines,
    playableStudyLive,
    playableStudyPv,
    playableStudySource,
} from "./study-workspace/studyPlayable";
import {
    deriveStudyPositionInsights,
    deriveStudyVisibleReading,
} from "./study-workspace/studyPositionInsights";
import { studyReadingDepth, useStudyLastLive } from "./study-workspace/studyReadingProgress";
import { studyRetryMarks } from "./study-workspace/studyRetry";
import {
    applyStudyLayerToTree,
    buildStudyStructureTree,
    formatStudyScore,
    isStudySolved,
    resolveStudyLine,
    type StudyStructureTree,
    studyBestCandidate,
    studyBoardArrowKind,
    studyCandidateArrowPlan,
    studyDisplayResults,
    studyFirstMoveLabel,
    studyMoveLabel,
    studyOriginLabel,
    studyPathTo,
    studyPlayersLabel,
    studyStructureKey,
    unbrokenMoveText,
} from "./study-workspace/studyView";
import {
    hasStudyLiveStarted,
    isSelectedStudyAi,
    type StudyAnalysisController,
    type StudyAnalysisSettingsForm,
    type StudyApplyOpsOptions,
    type StudyApplyOpsResult,
    type StudyEngineIdentity,
    type StudyFullStartOptions,
    studyFullAnalysisPlan,
    studyLayerAiName,
    studyWorkspaceDisplayLayer,
    useStudyAnalysis,
} from "./study-workspace/useStudyAnalysis";
import {
    type StudyCommentDraft,
    useStudyCommentDrafts,
} from "./study-workspace/useStudyCommentDrafts";
import { type StudyMateController, useStudyMate } from "./study-workspace/useStudyMate";
import {
    type StudyFetchLegalMoves,
    useStudyMoveEditing,
} from "./study-workspace/useStudyMoveEditing";
import { useStudyNodeNavigation } from "./study-workspace/useStudyNodeNavigation";
import { useStudyRetry } from "./study-workspace/useStudyRetry";
import { useStudyRootMoveCount } from "./study-workspace/useStudyRootMoveCount";
import { TooltipProvider } from "./tooltip";

/**
 * 読み方（端末ごとに覚える）。「パス」の間は `read` を入れておき、開いている局面を読み続ける。
 * 1 つのキーにまとめ、別のタブとも 1 つの値で揃える。
 */
const STUDY_READ_MODE_STORAGE_KEY = "shogi:studyReadMode";
type StoredReadMode = "read" | "mate" | "stop" | "stop-mate";
/** 読み方を選ぶ前に「自動で読む」のスイッチを入れていた端末は、「読む」から始める。 */
const LEGACY_AUTO_ANALYZE_STORAGE_KEY = "shogi:studyAutoAnalyze";
const legacyStoredReadMode = (): StoredReadMode =>
    typeof window !== "undefined" &&
    localStorage.getItem(LEGACY_AUTO_ANALYZE_STORAGE_KEY) === "true"
        ? "read"
        : "stop";

export type { StudyCommentDraft };

/** 通知を出しておく時間（ミリ秒）。エラーは読む時間を長めに取る。 */
const NOTICE_DURATION_MS = { error: 9000, warning: 7000, success: 4000 } as const;

interface StudyWorkspaceCommonProps {
    navigation?: ReactNode;
    fillDesktopHeight?: boolean | "short-tablet" | "wide-or-short-tablet";
    bookStore?: {
        readBookSummary?(
            id: string,
        ): Promise<Omit<StudyBookRecords, "readings"> & { count: number }>;
        readBookRecords?(
            id: string,
            includeRunIds?: boolean,
        ): Promise<StudyBookRecords & { runIds?: (string | undefined)[] }>;
        appendBookReading?(id: string, reading: StudyBookReading, runId?: string): Promise<void>;
        setBookMark?(
            id: string,
            node: string,
            kind: "tree_requests" | "human_ok",
            enabled: boolean,
        ): Promise<void>;
    };
    /** 研究ノートの文書（画面の唯一の元データ）。 */
    doc: StudyDocument;
    /**
     * 編集の操作。呼び出し側が文書に適用し、保存層へ流す。保存できなかったとき `false` で
     * 解決する Promise を返すと、実行中の解析を止める。
     */
    onApplyOps: (ops: StudyOp[], options?: StudyApplyOpsOptions) => StudyApplyOpsResult;
    saveStatus: StudyWorkspaceSaveStatus;
    /** 止まっている送信をもう一度試す。 */
    onRetrySave?: () => void;
    /** ログインへ進む（未ログインのときの案内に使う）。 */
    onLogin?: () => void;
    /** AI（評価関数）を追加する画面を開く。指定がなければ解析設定に追加の入口を出さない。 */
    onOpenNnueLibrary?: () => void;
    /** このブラウザからノートを消す（他の端末で削除されたとき）。 */
    onDiscard?: () => void;
    /** 元の棋譜へのリンク。無ければ出どころの種別だけを出す。 */
    originLink?: ReactNode;
    /**
     * 保存先がこの端末だけの環境（ログインの仕組みが無い Desktop）。保存の状態の文言を
     * 「この端末に保存済み」にし、ログインの案内を出さない。
     */
    localOnly?: boolean;
    /**
     * いま見ている局面を対局ページで開く（開き方は呼び出し側が決める。Web は `/play` へ移動）。
     * 渡さなければ「この局面から対局」を出さない。
     */
    onPlayFromPosition?: (position: PlayFromPosition) => void;
    /**
     * 棋譜をファイルに保存する（保存のしかたは呼び出し側が決める。Web はブラウザのダウンロード）。
     * 渡さなければ「ファイルに保存」を出さない。
     */
    onSaveKifuFile?: ((file: StudyKifuFile) => void) | ((file: StudyKifuFile) => Promise<boolean>);
    /** 局面図の画像を保存する。渡さなければ、コピーだけを出す（画像を保存できない環境）。 */
    onSaveImageFile?: (file: StudyImageFile) => void;
    /**
     * 表題を変えるダイアログの開閉を、呼び出し側で持つ（ページの見出しの表題からも開けるように）。
     * 省略時は画面の中で持つ。
     */
    titleDialog?: { open: boolean; onOpenChange: (open: boolean) => void };
    /** 合法手の取得の差し替え（Desktop・テスト用）。省略時は共通の PositionService。 */
    fetchLegalMoves?: StudyFetchLegalMoves;
    /**
     * 編集できない状態（開いている間にログインが切れて、ノートを保存できなくなった）。
     * 画面は残し、編集と解析のすべての入口を止めて、ログインし直す案内を出す。
     * 書きかけのコメントは消さない。
     */
    locked?: boolean;
    readOnly?: boolean;
    shareDialog?: {
        open: boolean;
        onOpen: (
            nodeId: string,
            copyKif: () => Promise<boolean>,
            /** ダイアログを閉じたあとにフォーカスを戻す先。 */
            returnFocusTo: () => HTMLElement | null,
        ) => void;
    };
    /** 共有リンクが指定する局面。利用者が先に手送りした場合は移動しない。 */
    linkedNodeId?: string | null;
    /** 指定局面がまだ手元になければ、初回同期を待つ。 */
    waitForLinkedNode?: boolean;
    /**
     * スマートフォンで、表示の切り替えの行の左端に置くもの（アプリのメニューなど）。画面の見出しを
     * 省いて盤と候補手に高さを回すときに、見出しの入口をここへ移す。
     */
    mobileLeading?: ReactNode;
    /**
     * 「新しいノート」（いまのノートから写す・棋譜を読む）。渡さなければ出さない。
     * どちらも、作ったノートを開くところまで呼び出し側が行い、失敗時は例外を投げる。
     */
    newNote?: {
        onCreateFromNote: (doc: StudyDocument, options: StudyNewNoteOptions) => Promise<void>;
        onImport: (source: StudyKifuSource, options: StudyNewNoteOptions) => Promise<void>;
        /** 局面を自分で並べる画面へ移る。渡さなければ、その入口を出さない。 */
        onSetUpPosition?: () => void;
        /** 作ったノートがどこに保存されるかの説明。 */
        storageNote?: string;
    };
    /**
     * 最初に入れておくコメントの下書き（前回、保存できないまま残っていた入力）。手ごとに 1 つ。
     * その手を開いたときにコメント欄へ戻す。
     */
    initialCommentDrafts?: readonly StudyCommentDraft[] | null;
    /**
     * まだ保存できていないコメントの入力（下書き）が変わった。呼び出し側は、手ごとの下書きの
     * 置き場所に反映する。消す通知（`clear`）は、保存できた内容（`savedText`）を持つ: 置いてある
     * 下書きがその内容と同じときだけ消すこと（古い保存の完了が、新しい下書きを消さないように）。
     */
    onCommentDraftChange?: (nodeId: string, change: StudyCommentDraftChange) => void;
    /**
     * 文書のコメントが最新だと確かめられているか。false の間（ノートを開いた直後で、サーバーの
     * 最新の内容をまだ取り込めていない）は、コメントの下書きを自動では保存しない（他の端末の
     * コメントを、確かめずに上書きしないため）。省略時は true。
     */
    commentBaseConfirmed?: boolean;
}

interface StudyWorkspaceViewProps extends StudyWorkspaceCommonProps {
    waitForBookWrites?: () => Promise<unknown>;
    /** 文書から作った棋譜ツリー（`buildStudyViewTree(doc, displayLayerId)` の結果）。 */
    tree: KifuTree;
    /** 開始局面から再生できず、表示できなかった枝の数。 */
    unrestoredCount?: number;
    /** 表示中の解析レイヤー。 */
    displayLayerId: string | null;
    analysis: StudyAnalysisController;
    /** 画面の上に重ねて出す通知（操作の結果・エラー）。 */
    message: Message | null;
    onMessageChange: Dispatch<SetStateAction<Message | null>>;
    /** 最初に開く局面（前回見ていた局面）。 */
    initialNodeId?: string | null;
    /** 見ている局面が変わった。 */
    onCurrentNodeChange?: (nodeId: string) => void;
    /** 最初の盤の向きと、スマートフォンで最初に開くタブ（前回のもの）。 */
    initialDisplay?: StudyDisplayView;
    /** 盤の向きか、スマートフォンのタブを変えた。 */
    onDisplayChange?: (changed: StudyDisplayView) => void;
    /** 詰み探索。渡さなければ出さない。 */
    mate?: StudyMateController;
}

/** USI の指し手から、盤上で強調する最終手を作る。 */
function lastMoveOf(usiMove: string | null): LastMove | undefined {
    // パスには移動元も移動先も無い（`pass` は 4 文字なので、通常の移動として読まないよう先に見る）。
    if (!usiMove || usiMove.length < 4 || isStudyPassMove(usiMove)) return undefined;
    if (usiMove.includes("*")) {
        return { from: null, to: usiMove.slice(-2) as Square, promotes: false };
    }
    return {
        from: usiMove.slice(0, 2) as Square,
        to: usiMove.slice(2, 4) as Square,
        promotes: usiMove.endsWith("+"),
    };
}

const THREE_COLUMNS_QUERY = "(min-width: 73.75rem), (min-width: 64rem) and (max-height: 900px)";
/** 棋譜の一覧や木で、いまの局面を指すボタン。 */
const CURRENT_MOVE_BUTTON = 'button[aria-current="true"], button[aria-current="step"]';
const ACTIVE_READ_MODE_BUTTON = '[data-study-read-mode] button[aria-pressed="true"]:not(:disabled)';

/** フォーカスを置ける範囲。開いているダイアログがあればその中、無ければ画面全体。 */
function focusScope(): Element | Document {
    const dialogs = document.querySelectorAll('[role="dialog"][data-state="open"]');
    return dialogs[dialogs.length - 1] ?? document;
}

/** いま使える最初の要素にフォーカスを移す。 */
function focusVisible(selector: string): boolean {
    for (const element of focusScope().querySelectorAll<HTMLElement>(selector)) {
        if (element.closest('[inert], [aria-hidden="true"]')) continue;
        element.focus({ preventScroll: true });
        if (document.activeElement === element) return true;
    }
    return false;
}

/** 押したボタンが消えたときの移し先。全体の解析の間と閲覧だけのノートでは読み方を選べないので、開いているタブかいまの手へ移す。 */
function focusFallback(): void {
    for (const selector of [
        ACTIVE_READ_MODE_BUTTON,
        '[role="tab"][aria-selected="true"]',
        CURRENT_MOVE_BUTTON,
    ]) {
        if (focusVisible(selector)) return;
    }
}

/** 研究ノートの画面の見た目と操作（解析の実行は `analysis` として受け取る）。 */
export function StudyWorkspaceView(props: StudyWorkspaceViewProps): ReactElement {
    const visibility = useVisibleStudyTree(
        props.tree,
        props.doc.tree,
        Boolean(props.locked || props.readOnly),
    );
    return <StudyWorkspaceContent {...props} visibility={visibility} />;
}

function StudyWorkspaceContent({
    doc,
    tree: fullTree,
    visibility,
    unrestoredCount = 0,
    onApplyOps,
    saveStatus,
    onRetrySave,
    onLogin,
    onOpenNnueLibrary,
    onDiscard,
    originLink,
    localOnly = false,
    fillDesktopHeight = false,
    navigation,
    onPlayFromPosition,
    bookStore,
    waitForBookWrites,
    onSaveKifuFile,
    onSaveImageFile,
    titleDialog,
    mobileLeading,
    fetchLegalMoves,
    locked = false,
    readOnly = false,
    shareDialog,
    linkedNodeId,
    waitForLinkedNode,
    newNote,
    initialCommentDrafts,
    onCommentDraftChange,
    commentBaseConfirmed = true,
    displayLayerId,
    analysis,
    message,
    onMessageChange,
    initialNodeId,
    onCurrentNodeChange,
    initialDisplay,
    onDisplayChange,
    mate,
}: StudyWorkspaceViewProps & { visibility: ReturnType<typeof useVisibleStudyTree> }): ReactElement {
    const moveNotation = useMoveDisplayNotation();
    const { tree, hidden, passEnabled, setPassEnabled, visibleMainLine } = visibility;
    const [bookEnabled, setBookEnabled] = useLocalStorage(STUDY_BOOK_ENABLED, false);
    const [exclude, setExclude] = useLocalStorage("shogi:studyBookExcludePass", true);
    const [min, setMin] = useLocalStorage("shogi:studyBookMinNodes", 100_000_000);
    const [bookOpen, setBookOpen] = useState(false);
    const [records, setRecords] = useState<StudyBookRecords>({
        readings: [],
        human_ok: [],
        tree_requests: [],
    });
    const bookError = (error: unknown) =>
        onMessageChange({
            type: "error",
            text: studyErrorText(error, t("study.workspace.bookSaveError")),
        });
    const reportBookError = useEffectEvent(bookError);
    const markWrites = useRef(new Set<Promise<void>>());
    const waitForPendingWrites = () => Promise.all([waitForBookWrites?.(), ...markWrites.current]);
    const waitForWrites = useEffectEvent(waitForPendingWrites);
    const latestRecords = useRef<StudyBookRecords | null>(null);
    const [bookCount, setBookCount] = useState(0);
    useEffect(() => {
        if (!bookEnabled || !bookStore) return;
        let active = true;
        let summaryVersion = 0;
        const refreshSummary = async () => {
            const version = ++summaryVersion;
            const summary = await bookStore.readBookSummary?.(doc.id);
            if (active && version === summaryVersion && summary) {
                setBookCount(summary.count);
                setRecords({
                    readings: [],
                    human_ok: summary.human_ok,
                    tree_requests: summary.tree_requests,
                });
            }
        };
        type Change =
            | { reading: StudyBookReading; runId: string }
            | {
                  kind: "human_ok" | "tree_requests";
                  id: string;
                  enabled: boolean;
              };
        const pending: Change[] = [];
        const indices = new Map<string, number>();
        const update = (previous: StudyBookRecords, change: Change): StudyBookRecords => {
            if ("reading" in change) {
                const readings = previous.readings.slice();
                const index = indices.get(change.runId) ?? readings.length;
                indices.set(change.runId, index);
                readings[index] = change.reading;
                return { ...previous, readings };
            }
            const ids = new Set(previous[change.kind]);
            if (change.enabled) ids.add(change.id);
            else ids.delete(change.id);
            return { ...previous, [change.kind]: [...ids] };
        };
        const publish = (next: StudyBookRecords) => {
            latestRecords.current = next;
            setRecords(next);
            setBookCount(next.readings.length);
        };
        const load = async () => {
            if (!bookOpen) return refreshSummary();
            await waitForWrites();
            if (!active) return;
            const snapshot = await bookStore.readBookRecords?.(doc.id, true);
            if (!active || !snapshot) return;
            snapshot.runIds?.forEach((key, i) => {
                if (key) indices.set(key, i);
            });
            publish(pending.reduce(update, snapshot));
            pending.length = 0;
        };
        const onChange = (event: Event) => {
            const { studyId, change } = (event as CustomEvent<{ studyId: string; change: Change }>)
                .detail;
            if (studyId !== doc.id) return;
            if (bookOpen) {
                if (latestRecords.current) publish(update(latestRecords.current, change));
                else pending.push(change);
            } else if (bookStore.readBookSummary) {
                void refreshSummary().catch(reportBookError);
            } else if (!("reading" in change)) {
                setRecords((previous) => update(previous, change));
            }
        };
        window.addEventListener("study-book-reading", onChange);
        void load().catch((error) => {
            if (active) {
                setBookOpen(false);
                reportBookError(error);
            }
        });
        return () => {
            active = false;
            latestRecords.current = null;
            window.removeEventListener("study-book-reading", onChange);
        };
    }, [bookEnabled, bookOpen, bookStore, doc.id]);
    const [bookReadTarget, setBookReadTarget] = useState<string | null>(null);
    const makeBook = (records: StudyBookRecords) =>
        createStudyBookExport({
            doc,
            records,
            version: analysis.form.builtinEngine.appVersion,
            platform: analysis.form.builtinEngine.kind === "wasm" ? "web" : "desktop",
            exportedAt: new Date().toISOString(),
            excludePassLines: exclude,
            minNodes: min,
        });
    const markBook = (id: string, kind: "tree_requests" | "human_ok", enabled: boolean) => {
        const write = bookStore?.setBookMark?.(doc.id, id, kind, enabled);
        if (!write) return;
        markWrites.current.add(write);
        const notify = () =>
            window.dispatchEvent(
                new CustomEvent("study-book-reading", {
                    detail: { studyId: doc.id, change: { id, kind, enabled } },
                }),
            );
        if (bookOpen) notify();
        void write.then(
            () => {
                markWrites.current.delete(write);
                if (!bookOpen) notify();
            },
            (error) => {
                markWrites.current.delete(write);
                bookError(error);
                if (bookOpen) setBookOpen(false);
            },
        );
    };
    const openBook =
        bookEnabled && bookStore?.readBookRecords && !readOnly
            ? () => setBookOpen(true)
            : undefined;
    const noticeKey = `shogi:studyHiddenPassNotice:${doc.id}`;
    const seenNotice = useRef<{ key: string; message: Message } | null>(null);
    const notifyOnOpen = useEffectEvent((key: string) => {
        if (seenNotice.current?.key === key || readStoredValue(key, false)) return;
        const notice: Message = {
            text: t("study.workspace.hiddenPassNotice", { count: hidden.count }),
            type: "warning",
        };
        seenNotice.current = { key, message: notice };
        onMessageChange(notice);
        try {
            localStorage.setItem(key, "true");
        } catch {
            // 保存できない端末では、開いている間だけ記憶する。
        }
    });
    useEffect(() => {
        if (hidden.count && !message) notifyOnOpen(noticeKey);
        if (!hidden.count && message && message === seenNotice.current?.message)
            onMessageChange(null);
    }, [noticeKey, hidden.count, message, onMessageChange]);
    const track = useUsageTracker();
    const editingDisabled = locked || readOnly;
    const isMobile = useIsMobile();
    // Web のタブレット幅では、盤を小さくして 2 列にする。
    const tabletWidth = useMediaQuery("(min-width: 768px) and (max-width: 1023px)");
    const shortWindow = useMediaQuery("(max-height: 640px)");
    const lowWindow = useMediaQuery("(max-height: 760px)");
    const shortTablet = fillDesktopHeight && tabletWidth && shortWindow;
    const fitDesktop =
        !isMobile &&
        (fillDesktopHeight === true ||
            shortTablet ||
            (fillDesktopHeight === "wide-or-short-tablet" && !tabletWidth));
    const fitTablet = fitDesktop && tabletWidth;
    const isTablet = tabletWidth && !fitDesktop;
    // 盤・グラフと候補手・棋譜の 3 列で並べる画面。幅が足りなくても、低い窓では 3 列にする（2 列に積むと
    // 候補手と「解析」が窓の下に隠れる）。
    const isWide = useMediaQuery(THREE_COLUMNS_QUERY) && !tabletWidth;
    const isRoomy = useMediaQuery("(min-width: 80rem)");
    const compactDesktop = fitTablet && shortWindow && !isWide;
    const [storedDisplaySettings, setStoredDisplaySettings] = useLocalStorage<DisplaySettings>(
        DISPLAY_SETTINGS_STORAGE_KEY,
        DEFAULT_DISPLAY_SETTINGS,
    );
    const displaySettings = {
        ...DEFAULT_DISPLAY_SETTINGS,
        ...storedDisplaySettings,
        ...normalizeCandidateArrowSettings(storedDisplaySettings),
    };

    const [flipBoard, setFlipBoard] = useState(initialDisplay?.flipBoard ?? false);
    const toggleFlipBoard = (): void => {
        setFlipBoard(!flipBoard);
        onDisplayChange?.({ flipBoard: !flipBoard });
    };
    const [diagramSource, setDiagramSource] = useState<StudyDiagramSource | null>(null);
    const [mobileTab, setMobileTab] = useState<StudyMobileTab>(
        initialDisplay?.mobileTab ?? "candidates",
    );
    const selectMobileTab = (tab: StudyMobileTab): void => {
        setMobileTab(tab);
        if (tab !== mobileTab) onDisplayChange?.({ mobileTab: tab });
    };
    const mobileMeasure = useStudyMobileMeasure(isMobile);
    // コメント欄は普段は畳んでおき、盤の上のボタンで開く（開いたままにすれば、手を送っても出続ける）。
    const [isCommentOpen, setIsCommentOpen] = useState(false);
    /** 保存できていない書きかけを残したまま、コメント欄を閉じた局面（局面を移ると忘れる）。 */
    const [closedUnsavedNodeId, setClosedUnsavedNodeId] = useState<string | null>(null);
    const commentToggleId = useId();
    // 対局時の評価値と解析の両方があるとき、評価値グラフでどちらを主の線にするか（null は自動）。
    const [graphPrimaryChoice, setGraphPrimaryChoice] = useState<StudyGraphSeries | null>(null);
    const sideColumnRef = useRef<HTMLDivElement | null>(null);
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);
    type Draft = NonNullable<StudyFullStartOptions["draft"]>;
    const [draft, setDraft] = useState<Draft | null>(null);
    const isStartOpen = draft !== null;
    const [ownTitleDialogOpen, setOwnTitleDialogOpen] = useState(false);
    const isTitleDialogOpen = titleDialog?.open ?? ownTitleDialogOpen;
    const setIsTitleDialogOpen = titleDialog?.onOpenChange ?? setOwnTitleDialogOpen;
    // スマートフォンの「操作」を開いている間は、矢印キーで局面を動かさない（コピー・対局に渡す局面が、
    // メニューの中でのキー操作で変わってしまうため）。
    const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
    const [isNewNoteOpen, setIsNewNoteOpen] = useState(false);
    const mobileMenuTriggerId = useId();
    const mobileCopyTriggerId = useId();
    const shareButtonId = useId();
    const treeSettingsId = useId();
    const startButtonId = useId();
    const emptyStartButtonId = useId();
    /** 「全体を解析」の確認を閉じたあとに、フォーカスを戻す要素。 */
    const [startReturnFocusId, setStartReturnFocusId] = useState(startButtonId);
    const retryButtonId = useId();
    const diagramButtonId = useId();
    // 開いたままスマートフォンの幅を離れると、メニューは閉じる知らせを出さずに外れる。
    useEffect(() => {
        if (!isMobile) setIsMobileMenuOpen(false);
    }, [isMobile]);
    const [isTreeOpen, setIsTreeOpen] = useState(false);
    const treeOpener = useRef<HTMLButtonElement | null>(null);
    const deleteOpener = useRef<HTMLButtonElement | null>(null);
    const currentMoveButton = useRef<HTMLButtonElement | null>(null);
    const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
    // 確認を開いた時点の局面。開いている間に局面が変わっても（パスの手の取得の完了など）、確かめた局面を渡す。
    const [playConfirm, setPlayConfirm] = useState<{
        position: PlayFromPosition;
        title: string;
        turnLabel: string;
    } | null>(null);
    const playButtonRef = useRef<HTMLButtonElement>(null);
    const comments = useStudyCommentDrafts({
        initialDrafts: initialCommentDrafts,
        onDraftChange: onCommentDraftChange,
    });
    /** 「読む」が、続きを読めずに読み終えた局面（局面を離れると消す）。 */
    const [autoFinishedNodeId, setAutoFinishedNodeId] = useState<string | null>(null);
    /**
     * 「読む」が、読み始めるかを最後に決めた局面。決めるのは 1 拍おいてからなので、局面を移った・入れた
     * 直後はいまの局面と食い違う。帯にその間だけ「未解析」を出さないのに使う。
     */
    const [autoDecidedNodeId, setAutoDecidedNodeId] = useState<string | null>(null);
    /** 別の局面で終わった解析・詰み探索（候補手の欄で知らせる。局面を移ると消す）。 */
    const [finishedElsewhere, setFinishedElsewhere] = useState<{
        what: "deep" | "mate" | "shortest" | "full";
        nodeId: string | null;
    } | null>(null);
    /** 変化として足すかを確かめている読み筋。押したときの手順のまま持つ。 */
    const [variationConfirm, setVariationConfirm] = useState<{
        request: StudyPvRequest;
        moves: string;
    } | null>(null);
    /** 別の盤のダイアログで見ている読み筋。ノートの局面と手順は変えない。 */
    const [pvPreview, setPvPreview] = useState<{
        pv: string[];
        startPosition: PositionState;
        /** 最初の手の表記（候補手の欄と同じ。直前の手と同じマスなら「同」）。 */
        firstMoveLabel: string | null;
        ply: number;
        evalCp?: number;
        evalMate?: number;
    } | null>(null);

    /**
     * 局面を移った回数。止め終わるのを待ってから始める操作が、待つ間に局面を移ったかを見る
     * （移って戻った場合も、移ったことにする）。変化が消されて戻されたときは数えないので、
     * 見ている局面とも比べる（`isSamePositionAs`）。
     */
    const leaveCountRef = useRef(0);
    const currentNodeIdRef = useRef<string | null>(null);
    /** 押したときから局面を移っていないか。 */
    const isSamePositionAs = (pressed: { nodeId: string; leaveCount: number }): boolean =>
        leaveCountRef.current === pressed.leaveCount && currentNodeIdRef.current === pressed.nodeId;
    const mainLine = useMainLine(tree);
    const nav = useStudyNodeNavigation({
        hiddenAncestors: hidden.ancestors,
        mainLine,
        tree,
        initialNodeId,
        linkedNodeId,
        waitForLinkedNode,
        onCurrentNodeChange,
        onMessageChange,
        locked,
        onLeave: (leaving) => {
            leaveCountRef.current += 1;
            setAutoFinishedNodeId(null);
            setFinishedElsewhere(null);
            setClosedUnsavedNodeId(null);
            // 長すぎて保存できていないコメントを残して移るときは、黙って移らず知らせる。
            const draft = comments.drafts.get(leaving.id);
            if (draft !== undefined && isStudyCommentOverLimit(draft.text)) {
                onMessageChange({
                    text:
                        leaving.ply === 0
                            ? t("study.workspace.oversizedRootCommentNotice")
                            : t("study.workspace.oversizedMoveCommentNotice", { ply: leaving.ply }),
                    type: "warning",
                });
            }
        },
    });
    const { currentNodeId, currentNode, line, currentIndex, movesToCurrent, navigateTo } = nav;
    useEffect(() => {
        currentNodeIdRef.current = currentNodeId;
    }, [currentNodeId]);
    const { selection, promotionSelection } = nav;
    const position = currentNode.positionAfter;
    const storedNode = Object.hasOwn(doc.tree.nodes, currentNodeId)
        ? doc.tree.nodes[currentNodeId]
        : undefined;

    // --- 悪手・疑問手・解析の状態 ---
    const displayLayer = doc.layers.find((layer) => layer.id === displayLayerId);
    const results = studyDisplayResults(doc, displayLayerId, fullTree);
    const live = analysis.live ? playableStudyLive(fullTree, analysis.live) : undefined;
    const liveHere = live?.nodeId === currentNodeId ? live : undefined;
    const { belongsToDisplay, displayLive, displayedAi, livePreview, liveRead } =
        deriveStudyVisibleReading({
            displayLayer,
            results,
            live,
            isSelectedAi: (layer) => isSelectedStudyAi(layer, analysis.form),
        });
    const savedInsights = useSavedInsights(doc, tree.nodes, currentNodeId, results);
    const insights = liveRead
        ? deriveStudyPositionInsights({
              doc,
              visibleNodes: tree.nodes,
              currentNodeId,
              results,
              live: liveRead,
          })
        : savedInsights;
    const { highlightKinds, positionResult: storedPicked, hasResults } = insights;
    const savedPicked = storedPicked && {
        ...storedPicked,
        result: playableStudyLines(fullTree, currentNodeId, storedPicked.result),
    };
    const reviewItemsOf = ({
        highlights,
        shownResults,
    }: Pick<ReturnType<typeof deriveStudyPositionInsights>, "highlights" | "shownResults">) =>
        buildStudyReviewItems({
            doc,
            tree,
            line,
            highlights,
            visibleMainLine,
            shownResults,
            notation: moveNotation,
        });
    const savedReviewItems = reviewItemsOf(savedInsights);
    const reviewItems = liveRead ? reviewItemsOf(insights) : savedReviewItems;

    const retry = useStudyRetry({
        tree,
        // 読んでいる途中の値で出題や入口が変わらないよう、保存済みの結果だけから作る。
        reviewItems: savedReviewItems,
        results,
        visibleMainLine,
        currentNodeId,
        preferredSide: flipBoard ? "gote" : "sente",
        navigateTo: (nodeId) => navigateTo(nodeId),
        clearSelection: () => {
            nav.setSelection(null);
            nav.setPromotionSelection(null);
        },
    });
    /** 解き直しの問題の局面を開いている。答えにつながる値と矢印は隠し、盤で指した手は答えとして受け取る。 */
    const retrying = retry.state?.atQuestion === true;
    const retryPosition = (retrying && retry.state?.answeredPosition) || null;
    /** 盤に、見ている手の局面ではなく、その先の局面を出している。 */
    const boardIsAhead = retryPosition !== null;

    const editing = useStudyMoveEditing({
        doc,
        tree: fullTree,
        visibleMainLine,
        nav,
        locked: editingDisabled,
        readOnly,
        fetchLegalMoves,
        onApplyOps,
        onMessageChange,
        solving:
            retrying && retry.state?.item
                ? {
                      key: `${retry.state.item.nodeId}:${retry.state.revealed}`,
                      accepting: retryPosition === null,
                      onMove: retry.answer,
                  }
                : undefined,
    });
    const { handleSquareSelect, handlePromotionChoice, handleHandSelect, getLegalSet } =
        editing.board;

    const boardSectionRef = useRef<HTMLDivElement | null>(null);
    const steps = {
        onForward: nav.goForward,
        onBack: nav.goBack,
        onToStart: nav.goToStart,
        onToEnd: nav.goToEnd,
    };
    /** 盤の上に、盤を使わないダイアログやメニューを重ねている。 */
    const isBoardCovered =
        pvPreview !== null ||
        variationConfirm !== null ||
        deleteTargetId !== null ||
        playConfirm !== null ||
        isSettingsOpen ||
        isStartOpen ||
        isTitleDialogOpen ||
        shareDialog?.open === true ||
        isMobileMenuOpen ||
        isNewNoteOpen ||
        (bookEnabled && bookOpen) ||
        diagramSource !== null;
    // キー長押しやホイールの連続入力中は盤だけ先に送り、止まった局面で読み始める。
    const lastInputAt = useRef(-Infinity);
    const readAfter = useRef(0);
    useKifuKeyboardNavigation({
        ...steps,
        onNavigateInput: (repeat) => {
            const now = performance.now();
            const interval = 150;
            readAfter.current = repeat || now - lastInputAt.current < interval ? now + interval : 0;
            lastInputAt.current = now;
        },
        // ダイアログが開いている間は、そちらのキー操作を優先する。
        disabled: locked || isBoardCovered || isTreeOpen,
        containerRef: boardSectionRef,
        enableWheelNavigation: displaySettings.enableWheelNavigation,
    });

    const rootMoveCount = useStudyRootMoveCount({
        enabled: liveHere !== undefined,
        startSfen: tree.startSfen,
        moves: movesToCurrent,
        fetchLegalMoves,
    });
    // この局面の最後の読み。止めたあとも、止めた時点の見出しと行を候補手の欄に残すのに使う（スマートフォン
    // で候補手の欄を開いていない間に止めても残るよう、欄の外で覚える）。
    const lastLive = useStudyLastLive(liveHere, currentNodeId);
    const currentPreview = liveHere ? livePreview : null;
    const currentResult = currentPreview ?? savedPicked?.result ?? null;
    const liveScore = liveRead
        ? { nodeId: liveRead.nodeId, score: studyBestCandidate(liveRead.result)?.score ?? null }
        : undefined;
    const comparison = useStudyAiComparison(doc, fullTree, displayLayerId, !isMobile, {
        key: JSON.stringify([analysis.form.engineId, analysis.form.nnueSelection]),
        name: displayedAi ? studyLayerAiName(displayedAi) : analysis.settingsSummary.aiName,
    });
    const buildGraph = () =>
        buildStudyEvalGraph({
            doc,
            tree,
            line,
            highlights: insights.highlights,
            hasResults: hasResults || comparison.selected.length > 1,
            primaryChoice: comparison.selected.length > 1 ? "analysis" : graphPrimaryChoice,
            liveRead,
            currentResult,
            notation: moveNotation,
        });

    // --- 編集 ---
    /** 読み筋や分岐の確認を閉じたら戻る、開いたボタンと、それが作り直されたときに探す手がかり。 */
    const rowOpenerRef = useRef<{ button: HTMLElement; label: string | null } | null>(null);
    const rememberRowOpener = (): void => {
        const opener = document.activeElement;
        rowOpenerRef.current =
            opener instanceof HTMLButtonElement
                ? { button: opener, label: opener.ariaLabel }
                : null;
    };
    const confirmVariation = (request: StudyPvRequest): void => {
        const baseNode = tree.nodes.get(request.nodeId);
        if (!baseNode) return;
        rememberRowOpener();
        holdRunForVariation();
        const [, ...rest] = convertPvToDisplay(request.pv, baseNode.positionAfter, moveNotation);
        setVariationConfirm({
            request,
            moves: [
                studyFirstMoveLabel(baseNode, request.pv, moveNotation),
                ...rest.map(unbrokenMoveText),
            ].join(" "),
        });
    };
    const previewPv = (request: StudyPvRequest): void => {
        const baseNode = tree.nodes.get(request.nodeId);
        if (!baseNode) return;
        rememberRowOpener();
        const evalData = studyScoreToKifuEval(request.score);
        const pv = playableStudyPv(baseNode.positionAfter, request.pv);
        setPvPreview({
            pv,
            startPosition: baseNode.positionAfter,
            firstMoveLabel: studyFirstMoveLabel(baseNode, pv, moveNotation),
            ply: baseNode.ply,
            evalCp: evalData?.scoreCp,
            evalMate: evalData?.scoreMate,
        });
    };
    const restoreRowFocus = (event: Event): void => {
        event.preventDefault();
        const opener = rowOpenerRef.current;
        rowOpenerRef.current = null;
        if (opener && focusScope().contains(opener.button) && !opener.button.matches(":disabled")) {
            opener.button.focus({ preventScroll: true });
            return;
        }
        // 解析中の候補の行は、見ている間に次の読みの行へ入れ替わる。
        if (opener?.label && focusVisible(`button[aria-label="${CSS.escape(opener.label)}"]`))
            return;
        focusFallback();
    };
    // PC の盤の下のボタンは押したボタンの文字で返すので、画面の上の通知は出さない（notify: false）。
    // スマートフォンのメニューは押すと閉じるので、通知で返す。
    const copyFailure = useRef<Message | null>(null);
    const copyText = (
        text: string,
        done: string,
        notify: boolean,
        onCopied?: () => void,
    ): Promise<boolean> => {
        const failed = (): boolean => {
            const failure: Message = { text: t("study.workspace.copyError"), type: "error" };
            copyFailure.current = failure;
            onMessageChange(failure);
            return false;
        };
        try {
            return navigator.clipboard.writeText(text).then(() => {
                if (notify) {
                    onMessageChange({ text: done, type: "success" });
                } else {
                    onMessageChange((current) =>
                        current === copyFailure.current ? null : current,
                    );
                }
                onCopied?.();
                return true;
            }, failed);
        } catch {
            return Promise.resolve(failed());
        }
    };
    const csaUnavailableReason = studyLineHasPass(tree, line)
        ? t("study.workspace.csaPassUnavailable")
        : undefined;
    const exportKifu = (format: StudyKifuFormat): string =>
        format === "csa"
            ? exportStudyLineToCsa(doc, tree, line)
            : exportStudyLineToKif(doc, tree, line);
    const copyKifu = (format: StudyKifuFormat, notify: boolean): Promise<boolean> => {
        let text: string;
        try {
            text = exportKifu(format);
        } catch {
            onMessageChange({ text: t("study.workspace.exportError"), type: "error" });
            return Promise.resolve(false);
        }
        return copyText(
            text,
            line.length > 1
                ? t("study.workspace.lineCopiedNotice", {
                      count: line.length - 1,
                      format: format.toUpperCase(),
                  })
                : t("study.workspace.rootCopiedNotice", { format: format.toUpperCase() }),
            notify,
            () => track("kifu_export", { format }),
        );
    };
    const saveKifu = onSaveKifuFile
        ? async (format: StudyKifuFormat): Promise<void> => {
              try {
                  const saved = await onSaveKifuFile({
                      fileName: studyKifuFileName(doc.title, format),
                      text: exportKifu(format),
                  });
                  if (saved === false) return;
                  onMessageChange({
                      text:
                          line.length > 1
                              ? t("study.workspace.lineSavedNotice", {
                                    count: line.length - 1,
                                    format: format.toUpperCase(),
                                })
                              : t("study.workspace.rootSavedNotice", {
                                    format: format.toUpperCase(),
                                }),
                      type: "success",
                  });
                  track("kifu_export", { format });
              } catch {
                  onMessageChange({ text: t("study.workspace.fileSaveError"), type: "error" });
              }
          }
        : undefined;
    const copySfen = (notify: boolean): Promise<boolean> =>
        copyText(
            exportStudyPositionToSfen(tree.startSfen, shown.moves),
            t("study.workspace.sfenCopiedNotice"),
            notify,
        );
    const confirmDeleteVariation = (): void => {
        deleteOpener.current = null;
        const targetId = deleteTargetId;
        setDeleteTargetId(null);
        if (targetId === null || editingDisabled) return;
        const target = tree.nodes.get(targetId);
        if (!target || target.parentId === null) return;
        // 消す変化の中を見ていたら、枝分かれの手前へ戻ってから消す。
        if (studyPathTo(tree, currentNodeId).includes(targetId)) {
            navigateTo(target.parentId, []);
        } else if (line.includes(targetId)) {
            nav.resetLine();
        }
        void onApplyOps([{ type: "deleteSubtree", nodeId: targetId }]);
    };
    // 編集できなくなったら、開いているダイアログ・シートを閉じる（その中から編集や解析を
    // 始められないように）。開いているかどうかの表示も、編集できる間だけにする。
    useEffect(() => {
        if (!locked) return;
        setIsSettingsOpen(false);
        setIsTitleDialogOpen(false);
        setIsNewNoteOpen(false);
        setDeleteTargetId(null);
    }, [locked, setIsTitleDialogOpen]);
    // 閲覧のみに変わったときも閉じる（開いたままだと棋譜のキー操作が止まったままになり、編集できる
    // ようになったときに勝手に開き直す）。
    useEffect(() => {
        if (editingDisabled) setDraft(null);
    }, [editingDisabled]);
    const settingsOpen = isSettingsOpen && !editingDisabled;
    const deleteDialogTargetId = editingDisabled ? null : deleteTargetId;

    // 解析と詰み探索は同時に動かさない（スマートフォンで CPU とメモリを取り合う）
    const mateRunning = (mate?.runningNodeId ?? null) !== null;
    /** 解析を始められない（準備中か、詰み探索の途中）。 */
    const analysisBlocked = analysis.isPreparing || mateRunning;
    /** 解析・詰み探索は 1 つずつ動かす。押した操作を優先し、動いている詰み探索は止める。 */
    const stopMate = (): void => {
        if (mateRunning) mate?.stop();
    };
    const fullAnalysisActive = analysis.isPreparingFull || analysis.mode === "full";
    /** 深く解析を始められない（準備中か、全体の解析の途中）。 */
    const deepBlocked = analysis.isPreparing || analysis.mode === "full";
    /**
     * 解析・詰み探索の操作の通し番号。前の解析を止め終わるのを待ってから始める操作は、待っている間に
     * 別の操作をした・画面を離れたら始めない（待っている間の操作のほうを優先する）。
     */
    const actionSerialRef = useRef(0);
    useEffect(
        () => () => {
            actionSerialRef.current += 1;
        },
        [],
    );
    // 読み方の「読む」: 選んでいる間は、見ている局面を読み続ける（局面を移ればその局面を）。「停止」で止まる。
    const [initialReadMode] = useState(legacyStoredReadMode);
    const [storedReadMode, setStoredReadMode] = useLocalStorage<StoredReadMode>(
        STUDY_READ_MODE_STORAGE_KEY,
        initialReadMode,
    );
    const autoAnalyze = !readOnly && storedReadMode === "read";
    /**
     * 読み方を変えずに読みを休む。解き直しの問題の局面では、読みの値を出さない。分岐を足すかを確かめる
     * 間は、見えている候補手と足す手順が食い違わないように止める（読み方によらずに動く全体の解析と
     * 最短手順の探索は `holdRunForVariation` で止める）。
     */
    const readingPaused = retrying || variationConfirm !== null;
    const setAutoAnalyze = (enabled: boolean): void =>
        setStoredReadMode((previous) =>
            enabled ? "read" : previous === "mate" || previous === "stop-mate" ? previous : "stop",
        );
    /** 読み方が「詰み」か。 */
    const mateMode = !readOnly && mate?.supported === true && storedReadMode === "mate";
    const setStoredMateMode = (enabled: boolean): void =>
        setStoredReadMode((previous) =>
            enabled ? "mate" : previous === "mate" ? "stop-mate" : previous,
        );
    /**
     * 読み方の「パス」で足したパスの局面。読み方は「読む」と同じく入れておき（開いている局面を読み続ける）、
     * この局面にいる間だけ「パス」と出す。別の局面へ移ったら「読む」になる。
     */
    const [passNodeId, setPassNodeId] = useState<string | null>(null);
    /** 「パス」を押して、パスできるかを確かめている局面。この間も「パス」と出し、選び直せば取りやめる。 */
    const [passPendingNodeId, setPassPendingNodeId] = useState<string | null>(null);
    /** 「解析」を入れているか。 */
    const followEnabled = autoAnalyze || mateMode || passPendingNodeId === currentNodeId;
    /** このタブで最後に書いた「読む」の値。別のタブで書き換えられたのを見分けるのに使う。 */
    const localAutoAnalyzeRef = useRef<boolean | null>(null);
    const setAutoAnalyzeHere = (enabled: boolean): void => {
        localAutoAnalyzeRef.current = enabled;
        setAutoAnalyze(enabled);
    };
    /** 「読む」を切って、読みを止めている途中か。止め終わる前に入れ直したとき、止めている読みを取り込まない。 */
    const stoppingAutoRef = useRef(false);
    const stopAutoReading = (): void => {
        actionSerialRef.current += 1;
        stoppingAutoRef.current = true;
        void analysis.cancel().finally(() => {
            stoppingAutoRef.current = false;
        });
    };
    /**
     * 全体の解析を始めるときの指定。読みを止め終わるのを待つ間に別の操作（スイッチを切り替えるなど）を
     * したら始めない。別のタブで「読む」を入れたときは操作の番号が進まないので、入れた回数も見る。
     */
    const fullStartOptions = (): StudyFullStartOptions => {
        const request = ++actionSerialRef.current;
        const enabledCount = autoEnabledCountRef.current;
        return {
            isWanted: () =>
                actionSerialRef.current === request && autoEnabledCountRef.current === enabledCount,
        };
    };
    /** 「読む」が入った回数（別のタブでの切り替えも数える）。待っている解析の開始が見る。 */
    const autoEnabledCountRef = useRef(0);
    useEffect(() => {
        if (autoAnalyze) autoEnabledCountRef.current += 1;
    }, [autoAnalyze]);
    /** 自動で読み始めた（または手で読み始めた）局面。同じ局面で読み直さないために覚える。 */
    const autoStartedNodeRef = useRef<string | null>(null);
    /** 読み始めたときに出ていた知らせ（この読みが失敗した知らせではない）。 */
    const messageBeforeReadingRef = useRef<Message | null>(null);
    // 外すと、開き直したとき（StrictMode の付け直しも）に同じ局面をもう一度読み始められる。
    // `useStudyAnalysis` は外れるときに準備中の解析を取りやめるので、覚えたままだと読まずに終わる。
    useEffect(
        () => () => {
            autoStartedNodeRef.current = null;
        },
        [],
    );
    const startDeep = (replacingReading = false): void => {
        if (locked || fullAnalysisActive || (analysis.isPreparing && !replacingReading)) return;
        actionSerialRef.current += 1;
        stopMate();
        autoStartedNodeRef.current = currentNodeId;
        messageBeforeReadingRef.current = message;
        void analysis.startDeep(currentNodeId, {
            // 入れたままにすると、局面を移るたびに同じ確認を開く。
            onDeclined: () => changeAutoAnalyze(false),
        });
    };
    // パスの局面は、足した手が文書に入って画面のツリーに現れてから解析を始める（解析は画面のツリーから
    // 手順を読むので、足した直後に始めると局面が見つからずに何もしない）。
    const [pendingPassDeepNodeId, setPendingPassDeepNodeId] = useState<string | null>(null);
    /** パスを足すのを待っている間に別の操作をしたら、待っていた解析は始めない。 */
    const passRequestRef = useRef(0);
    // パスを足している間に押し直しても無視する（足す処理は 2 回目を受け付けないので、
    // 押し直しを別の操作として数えると、1 回目の解析まで取りやめてしまう）。
    const passingRef = useRef(false);
    /**
     * 読み方の「パス」: いまの局面にパスを変化として足してその局面へ移り、読み方を「読む」と同じく入れて
     * パスの局面を読み続ける（手番でない側が続けて指せたら何を狙うかを見るため）。
     */
    const startDeepAfterPass = async (): Promise<void> => {
        if (locked || deepBlocked || passingRef.current) return;
        actionSerialRef.current += 1;
        // 取りやめるのは、読み方を選び直した（別のタブでも）・局面を移った・画面を離れたとき（自動で続きを
        // 読むなど、利用者の操作でないものでは取りやめない）。
        const request = ++passRequestRef.current;
        const pressed = { nodeId: currentNodeId, leaveCount: leaveCountRef.current };
        const isWanted = (): boolean =>
            passRequestRef.current === request && isSamePositionAs(pressed);
        passingRef.current = true;
        setPassPendingNodeId(currentNodeId);
        let addedNodeId: string | null;
        try {
            addedNodeId = await editing.passFromCurrent(isWanted);
        } finally {
            passingRef.current = false;
            setPassPendingNodeId(null);
        }
        // パスを足せなかった・確かめる間に読み方を選び直したら、読み方は変えない。足したあとはパスの
        // 局面へ 1 度移っているので、それより多く移っていたら（保存を待つ間に利用者が移った）変えない。
        if (addedNodeId === null || passRequestRef.current !== request) return;
        if (leaveCountRef.current > pressed.leaveCount + 1) return;
        // 枝が消されて祖先へ戻ったときなど、局面を移る操作を通らずに離れた場合も変えない（保存を待たずに
        // 足せたときは、パスの局面を映す前なので、押した局面のままでもよい）。
        if (
            currentNodeIdRef.current !== addedNodeId &&
            currentNodeIdRef.current !== pressed.nodeId
        ) {
            return;
        }
        setStoredMateMode(false);
        stopMate();
        setPassNodeId(addedNodeId);
        setPendingPassDeepNodeId(addedNodeId);
        if (!autoAnalyze) {
            setAutoAnalyzeHere(true);
            setAutoDecidedNodeId(null);
            setAutoFinishedNodeId(null);
        }
    };
    // 依存配列を付けず、描画のたびに「待っている局面がツリーに現れたか」を確かめる。
    useEffect(() => {
        if (pendingPassDeepNodeId === null) return;
        // 別の局面へ移ったら、待つのをやめる（後でその局面へ来ても、勝手に解析を始めない）。
        if (currentNodeId !== pendingPassDeepNodeId) {
            setPendingPassDeepNodeId(null);
            return;
        }
        if (!tree.nodes.has(pendingPassDeepNodeId)) return;
        // 読み方は「読む」と同じく入れてあるので、待つのをやめれば「読む」がパスの局面を読み始める。
        setPendingPassDeepNodeId(null);
    });
    // パスの局面から移ったら、「パス」と出すのをやめる（「読む」になる）。読み方を外している間は
    // 覚えたままにする。
    useEffect(() => {
        if (passNodeId === null) return;
        if (passNodeId !== currentNodeId && pendingPassDeepNodeId !== passNodeId) {
            setPassNodeId(null);
        }
    }, [passNodeId, currentNodeId, pendingPassDeepNodeId]);
    // 確かめている途中に局面を移ったら、「パス」と出すのをやめる（足すのは押した局面にいる間だけ）。
    useEffect(() => {
        if (passPendingNodeId !== null && passPendingNodeId !== currentNodeId) {
            setPassPendingNodeId(null);
        }
    }, [passPendingNodeId, currentNodeId]);
    /** 確かめている途中の「パス」を取りやめる。 */
    const cancelPendingPass = (): void => {
        passRequestRef.current += 1;
        setPassPendingNodeId(null);
    };
    useEffect(
        () => () => {
            passRequestRef.current += 1;
        },
        [],
    );
    const stopDisabledPass = useEffectEvent(() => {
        const readingNode = analysis.live?.nodeId ?? autoStartedNodeRef.current;
        const readingHidden =
            analysis.mode === "deep" && readingNode !== null && hidden.ancestors.has(readingNode);
        if (
            !readingHidden &&
            passNodeId === null &&
            passPendingNodeId === null &&
            !passingRef.current
        )
            return;
        cancelPendingPass();
        setPassNodeId(null);
        setPendingPassDeepNodeId(null);
        changeAutoAnalyze(false);
        setStoredMateMode(false);
        stopMate();
    });
    useEffect(() => {
        if (!passEnabled) stopDisabledPass();
    }, [passEnabled]);
    // 別のタブで読み方を選び直したら、このタブの「パス」は取りやめ、「パス」と出すのもやめる。
    const onReadModeChangedElsewhere = useEffectEvent((): void => {
        cancelPendingPass();
        setPassNodeId(null);
    });
    // storage の知らせは別のタブが書いたときにだけ届くので、届くたびに選び直されたとみなす（値の差では
    // 見ない。「停止」→「読む」→「停止」のように元へ戻る選び直しや、まとめて映された知らせも取りこぼさない）。
    useEffect(() => {
        const handleStorage = (event: StorageEvent): void => {
            if (event.key === null || event.key === STUDY_READ_MODE_STORAGE_KEY) {
                onReadModeChangedElsewhere();
            }
        };
        window.addEventListener("storage", handleStorage);
        return () => window.removeEventListener("storage", handleStorage);
    }, []);
    /** 最短手順を求めるために読みを止めている途中。止め終わるまで、読み方の「読む」で読み直さない。 */
    const shortestStartingRef = useRef(false);
    /** 全体の解析を頼んでから、それが始まるか取りやめになるまで。この間は、開いている局面を読み直さない。 */
    const fullStartingRef = useRef(false);
    /** `fullStartingRef` と同じ期間。始められずに終わると読みの状態は変わらないので、描き直して読みへ戻る。 */
    const [fullStarting, setFullStarting] = useState(false);
    /** 始めている途中の全体の解析。始め直したときに、前の開始の後始末で新しい開始の印を消さない。 */
    const fullRequestRef = useRef<Pick<StudyFullStartOptions, "draft" | "resumed"> | null>(null);
    const startFullAnalysis = (draft: StudyFullStartOptions["draft"], resumed = false): void => {
        const request = { draft, resumed };
        fullRequestRef.current = request;
        fullStartingRef.current = true;
        setFullStarting(true);
        // 始められずに終わったら、止めた読みの続きへ戻る。
        if (autoFinishedNodeId !== currentNodeId) autoStartedNodeRef.current = null;
        void analysis.startFull({ ...fullStartOptions(), ...request }).finally(() => {
            if (fullRequestRef.current !== request) return;
            fullRequestRef.current = null;
            fullStartingRef.current = false;
            setFullStarting(false);
        });
    };
    /** この局面で最短手順を求めている（求め終えるまで、読み方の「読む」は読まずに待つ）。 */
    const isShortestHere = (nodeId: string): boolean =>
        shortestStartingRef.current ||
        (mate?.runningKind === "shortest" && mate.runningNodeId === nodeId);
    const onAutoAnalyzeTarget = useEffectEvent(
        (
            nodeId: string,
            isPreparing: boolean,
            mode: StudyAnalysisController["mode"],
            pendingPassNodeId: string | null,
            shortestHere: boolean,
        ): void => {
            // 編集できない間は、準備中の解析も取りやめになる。戻ったら同じ局面から読み直す。
            if (!autoAnalyze || locked || currentNodeId !== nodeId) {
                autoStartedNodeRef.current = null;
                return;
            }
            // パスを足して解析するのを待っている間は、そちらに任せる。
            if (isPreparing || mode === "full" || pendingPassNodeId !== null) return;
            if (fullStartingRef.current) return;
            if (shortestHere || shortestStartingRef.current) return;
            if (autoStartedNodeRef.current === nodeId) return;
            // 別の局面を読み始めた後に残っている live は、止め終わるのを待っている前の読みで、止め終わると
            // 予約した局面の読みが始まる。取り込まずに読み直す（読み直しで予約は取りやめになる）。
            if (analysis.live?.nodeId === nodeId && autoStartedNodeRef.current === null) {
                // 切って止めている途中の読みは、止まると続きを読めない（1 回だけの読み）ことがある。
                // 取り込まず、止まったあと（`mode` が変わってこの判定がもう一度走る）に読み直す。
                if (stoppingAutoRef.current) return;
                autoStartedNodeRef.current = nodeId;
                return;
            }
            // 切って入れ直したときなど、この局面の読みを止めたところからなら続きを読む。
            if (analysis.continuableDeepNodeId === nodeId) {
                autoStartedNodeRef.current = nodeId;
                continueDeep();
                return;
            }
            startDeep();
        },
    );
    // 入れている間に、続きから読める読みが止まったら（最短手順を求め終えた・詰み探索から戻った、
    // 保存できずに止めた、など）、同じ局面の続きを読む。
    const onAutoAnalyzePaused = useEffectEvent((nodeId: string | null): void => {
        if (!autoAnalyze || locked || nodeId === null || fullStartingRef.current) return;
        if (nodeId !== currentNodeId || autoStartedNodeRef.current !== nodeId) return;
        if (analysis.mode !== null || analysis.isPreparing || isShortestHere(nodeId)) return;
        continueDeep();
    });
    useEffect(() => {
        onAutoAnalyzePaused(analysis.continuableDeepNodeId);
    }, [analysis.continuableDeepNodeId]);
    // 読みを映さない間は止める。読み方は変えないので、戻れば続きを読む。
    const onReadingPaused = useEffectEvent((): void => {
        // 読み終えている局面は、戻っても読み直さない。
        if (autoFinishedNodeId !== currentNodeId) autoStartedNodeRef.current = null;
        // 最短手順や全体の解析を始めるために止めている途中なら、その開始を取り消さない。
        if (shortestStartingRef.current || fullStartingRef.current) return;
        if (analysis.mode === "deep" || (analysis.isPreparing && !analysis.isPreparingFull)) {
            stopAutoReading();
        }
    });
    useEffect(() => {
        if (readingPaused) onReadingPaused();
    }, [readingPaused]);
    // 別のタブで「読む」を切ったときも、このタブの読みを止める（このタブで切ったときは、切った操作の
    // ほうで止める）。
    const onAutoAnalyzeChange = useEffectEvent((enabled: boolean): void => {
        const local = localAutoAnalyzeRef.current === enabled;
        localAutoAnalyzeRef.current = null;
        // 別のタブで入れ直したときも、読み直すので読み終えた知らせは消す。
        if (enabled) {
            setAutoFinishedNodeId(null);
            return;
        }
        // 入れ直したら同じ局面を読み直す（1 拍おいて覚えを消す判定は、すぐ入れ直すと走らない）。
        autoStartedNodeRef.current = null;
        // 全体の解析を始めている途中なら読みはもう止めているので、その開始を取り消さない。
        if (local || fullStartingRef.current) return;
        if (analysis.mode === "deep" || analysis.isPreparing) stopAutoReading();
    });
    const previousAutoAnalyzeRef = useRef(autoAnalyze);
    useEffect(() => {
        if (previousAutoAnalyzeRef.current === autoAnalyze) return;
        previousAutoAnalyzeRef.current = autoAnalyze;
        onAutoAnalyzeChange(autoAnalyze);
    }, [autoAnalyze]);
    // 解析エンジンが変わると、読んでいた読みは手放される。読み終えたのではないので、同じ局面を新しい
    // エンジンで読み直す（読み終えたかの判定より先に覚えを消す）。
    const onAnalysisEngineChange = useEffectEvent((): void => {
        autoStartedNodeRef.current = null;
        setAutoFinishedNodeId(null);
        // 読み終えて止まっていたなら、ここで読み始める（読んでいたなら、手放されて止まったときに
        // 読み直す）。
        if (
            autoAnalyze &&
            !readingPaused &&
            !locked &&
            analysis.mode === null &&
            !analysis.isPreparing &&
            !isShortestHere(currentNodeId)
        ) {
            startDeep();
        }
    });
    const [restartNodeId, setRestartNodeId] = useState<string | null>(null);
    const readBookTarget = useEffectEvent(() => {
        if (!editingDisabled && !fullAnalysisActive && !readingPaused) {
            setAutoFinishedNodeId(null);
            startDeep(true);
        }
    });
    useEffect(() => {
        if (bookReadTarget !== null && bookReadTarget === currentNodeId) {
            setBookReadTarget(null);
            readBookTarget();
        }
    }, [bookReadTarget, currentNodeId]);
    const onRestartReading = useEffectEvent((nodeId: string) => {
        if (
            nodeId !== currentNodeId ||
            !autoAnalyze ||
            readingPaused ||
            editingDisabled ||
            mateRunning ||
            fullAnalysisActive ||
            isShortestHere(currentNodeId)
        )
            return;
        setAutoFinishedNodeId(null);
        startDeep(true);
    });
    useEffect(() => {
        // 読みを休んでいる間に設定を変えたら、読みへ戻るときに読み直す。
        if (restartNodeId !== null && !readingPaused) {
            setRestartNodeId(null);
            onRestartReading(restartNodeId);
        }
    }, [restartNodeId, readingPaused]);
    const analysisEngineId = analysis.form.engineId;
    const previousEngineIdRef = useRef(analysisEngineId);
    useEffect(() => {
        if (previousEngineIdRef.current === analysisEngineId) return;
        previousEngineIdRef.current = analysisEngineId;
        onAnalysisEngineChange();
    }, [analysisEngineId]);
    // 続きから読めない AI・局面と、読めなかったときは、同じ局面を読み直し続けない（同じ結果を繰り返す
    // だけになる）。入れたままでも止まっていることを、スイッチの行で伝える。
    const onAutoAnalyzeSettled = useEffectEvent((mode: StudyAnalysisController["mode"]): void => {
        if (mode !== null || analysis.isPreparing || !autoAnalyze || isShortestHere(currentNodeId))
            return;
        if (autoStartedNodeRef.current !== currentNodeId) return;
        if (analysis.continuableDeepNodeId === currentNodeId) return;
        // 読めずに止まったとき（失敗の知らせを出している）は、読み終えたことにしない。
        if (message?.type === "error" && message !== messageBeforeReadingRef.current) return;
        setAutoFinishedNodeId(currentNodeId);
    });
    useEffect(() => {
        onAutoAnalyzeSettled(analysis.mode);
    }, [analysis.mode]);
    const changeAutoAnalyze = (enabled: boolean): void => {
        // 「読む」を切って始めようと待っている操作があれば、スイッチの操作のほうを優先して取りやめる。
        actionSerialRef.current += 1;
        setAutoAnalyzeHere(enabled);
        setAutoDecidedNodeId(null);
        // 読み終えた局面で入れ直したら読み直すので、読み終えた知らせは消す。
        if (enabled) setAutoFinishedNodeId(null);
        if (!enabled) {
            // 入れ直したら同じ局面を読み直す（切ったのが描画に出る前に入れ直されることもあるので、ここでも消す）。
            autoStartedNodeRef.current = null;
            // 切ったら止める（そこまでの読みは残る）。
            if (analysis.mode === "deep" || analysis.isPreparing) stopAutoReading();
        }
    };
    // 準備中・全体の解析中で始められなかった局面は、それが終わったときに始める。
    // 付けた直後に始めると、StrictMode の付け直しで `useStudyAnalysis` の準備が宙に浮くので、
    // 1 拍おいてから始め、その前に外れたら取りやめる。
    // 最短手順を求め終えたら、読み方の「読む」で続きを読む。
    /** 最短手順を求めるために読みを止めている途中（描画に出す値。判定は `shortestStartingRef` で同期に見る）。 */
    const [shortestStarting, setShortestStarting] = useState(false);
    const shortestRunningHere =
        shortestStarting ||
        (mate?.runningKind === "shortest" && mate.runningNodeId === currentNodeId);
    useEffect(() => {
        if (shortestRunningHere || !autoAnalyze || locked) autoStartedNodeRef.current = null;
        // 全体の解析は読みを手放すので、終わったら開いている局面を読み直す。読み終えた局面は読み直さない。
        if (analysis.mode === "full" && autoFinishedNodeId !== currentNodeId) {
            autoStartedNodeRef.current = null;
        }
        if (readingPaused || !autoAnalyze || locked || fullStarting) return;
        const timer = setTimeout(
            () => {
                setAutoDecidedNodeId(currentNodeId);
                onAutoAnalyzeTarget(
                    currentNodeId,
                    analysis.isPreparing,
                    analysis.mode,
                    pendingPassDeepNodeId,
                    shortestRunningHere,
                );
            },
            Math.max(0, readAfter.current - performance.now()),
        );
        return () => clearTimeout(timer);
    }, [
        currentNodeId,
        autoAnalyze,
        readingPaused,
        locked,
        analysis.isPreparing,
        analysis.mode,
        pendingPassDeepNodeId,
        shortestRunningHere,
        autoFinishedNodeId,
        fullStarting,
    ]);
    const continueDeep = (): void => {
        if (locked) return;
        actionSerialRef.current += 1;
        stopMate();
        void analysis.continueDeep();
    };
    const cancelAnalysis = (): void => {
        actionSerialRef.current += 1;
        void analysis.cancel();
    };
    const stopMateByUser = (): void => {
        actionSerialRef.current += 1;
        mate?.stop();
    };
    /**
     * 詰みのある局面の最短手順を 1 回だけ求める。読み方は変えない。読んでいる読みは、求め終えるまで
     * 止めておき（そこまでの結果は残る）、求め終えたら読み方の「読む」で続きを読む。
     */
    const startShortest = async (): Promise<void> => {
        if (!mate || deepBlocked) return;
        const node = currentNode;
        const pressed = { nodeId: currentNodeId, leaveCount: leaveCountRef.current };
        cancelPendingPass();
        const request = ++actionSerialRef.current;
        shortestStartingRef.current = true;
        setShortestStarting(true);
        // 読みを止めるので、求め終えたとき（取りやめたときも）に同じ局面の続きを読み直す。
        autoStartedNodeRef.current = null;
        try {
            if (analysis.mode === "deep" || analysis.isPreparing) {
                await analysis.cancel();
                if (actionSerialRef.current !== request) return;
            }
            // 止め終わるのを待つ間に局面を移ったら、押した局面の探索は始めない。
            if (!isSamePositionAs(pressed)) return;
            // 読み方の「詰み」が同じ局面を調べ直さないよう、この局面は調べ始めたことにする。
            if (mateMode) mateStartedNodeRef.current = node.id;
            stopMate();
            mate.startShortest(node);
        } finally {
            shortestStartingRef.current = false;
            // 開始を待つ間に見送った「読む」の判定を、もう一度走らせる。
            setShortestStarting(false);
        }
    };
    /** 分岐を足すかを確かめる間だけ止めた、全体の解析か最短手順の探索。 */
    const heldRunRef = useRef<
        | { kind: "full"; draft: StudyFullStartOptions["draft"]; resumed: boolean }
        | { kind: "shortest"; nodeId: string; asked: { nodeId: string; leaveCount: number } }
        | null
    >(null);
    const holdRunForVariation = (): void => {
        if (fullStartingRef.current || fullAnalysisActive) {
            // 始めている途中なら、確認で選んだ設定はまだ解析の設定に入っていない。
            heldRunRef.current = {
                kind: "full",
                draft: fullRequestRef.current?.draft,
                resumed: analysis.mode === "full" || fullRequestRef.current?.resumed === true,
            };
            cancelAnalysis();
            return;
        }
        // 「詰み」は readingPaused が止める。調べ直しの途中だったら、戻ったときにもう一度調べ直す。
        if (mate?.runningKind === "mate") mateRetryNodeRef.current = mate.runningNodeId;
        const nodeId = shortestStartingRef.current
            ? currentNodeId
            : mate?.runningKind === "shortest"
              ? mate.runningNodeId
              : null;
        if (nodeId === null) return;
        const asked = { nodeId: currentNodeId, leaveCount: leaveCountRef.current };
        heldRunRef.current = { kind: "shortest", nodeId, asked };
        stopMateByUser();
    };
    const closeVariationConfirm = (): void => {
        setVariationConfirm(null);
        const held = heldRunRef.current;
        heldRunRef.current = null;
        if (held === null || editingDisabled) return;
        if (held.kind === "full") {
            startFullAnalysis(held.draft, held.resumed);
            return;
        }
        // 局面を移ったら、読み方の「読む」「詰み」が移った先を調べる。
        if ((autoAnalyze || mateMode) && !isSamePositionAs(held.asked)) return;
        const node = tree.nodes.get(held.nodeId);
        if (!mate || !node) return;
        actionSerialRef.current += 1;
        if (mateMode && node.id === currentNodeId) mateStartedNodeRef.current = node.id;
        mate.startShortest(node);
    };
    // 問題の局面では、最短手順の探索を止めるボタンも出ないので、始める途中のものも含めて止める。
    // 確かめている途中のパスも、答えている間に足されないように取りやめる。
    const onRetryQuestionOpened = useEffectEvent((): void => {
        cancelPendingPass();
        if (shortestStartingRef.current || mate?.runningKind === "shortest") stopMateByUser();
    });
    useEffect(() => {
        if (retrying) onRetryQuestionOpened();
    }, [retrying]);
    // 読み方の「詰み」: 開いている局面の詰み・詰めろを調べる（局面を移れば移った先を）。調べ終えた局面は
    // 調べ直さない。解析の途中・準備中は待ち、終わってから始める。
    const mateStartedNodeRef = useRef<string | null>(null);
    /** 利用者が「詰み」を選んだ局面。調べ終えていても、1 回だけ調べ直す。 */
    const mateRetryNodeRef = useRef<string | null>(null);
    useEffect(
        () => () => {
            mateStartedNodeRef.current = null;
        },
        [],
    );
    const onMateModeTarget = useEffectEvent(
        (
            nodeId: string,
            enabled: boolean,
            isLocked: boolean,
            mode: StudyAnalysisController["mode"],
            isPreparing: boolean,
        ): void => {
            if (!enabled || !mate || isLocked) {
                // 「詰み」を外した（別のタブで選び直したときも）ら、この読み方で始めた詰み探索は止める。
                if (mateStartedNodeRef.current !== null && mate?.runningKind === "mate") stopMate();
                mateStartedNodeRef.current = null;
                return;
            }
            if (mode !== null || isPreparing) return;
            if (mate.runningNodeId === nodeId) return;
            if (mateStartedNodeRef.current === nodeId) return;
            const node = tree.nodes.get(nodeId);
            if (!node) return;
            mateStartedNodeRef.current = nodeId;
            // 前の局面の詰み探索は、移った先を調べ終えていても止める（別の局面の最短手順は、調べ直す
            // ときだけ止める）。
            if (mate.runningKind === "mate") stopMate();
            // 「詰み」を選び直した局面は、調べ終えていても調べ直す（時間切れで分からなかったときなど）。
            const retry = mateRetryNodeRef.current === nodeId;
            mateRetryNodeRef.current = null;
            if (!retry && mate.results.get(nodeId)?.status === "done") return;
            stopMate();
            mate.start(node);
        },
    );
    useEffect(() => {
        const timer = setTimeout(
            () =>
                onMateModeTarget(
                    currentNodeId,
                    mateMode && !readingPaused,
                    locked,
                    analysis.mode,
                    analysis.isPreparing,
                ),
            0,
        );
        return () => clearTimeout(timer);
    }, [currentNodeId, mateMode, readingPaused, locked, analysis.mode, analysis.isPreparing]);
    /** 選んでいる読み方。 */
    // 確かめている途中の「パス」は、押した局面にいる間だけ「パス」と出す（移ったら取りやめになる）。
    const readMode: StudyReadMode =
        passPendingNodeId === currentNodeId
            ? "pass"
            : autoAnalyze
              ? passNodeId !== null &&
                (passNodeId === currentNodeId || pendingPassDeepNodeId === passNodeId)
                  ? "pass"
                  : "read"
              : mateMode
                ? "mate"
                : "stop";
    /** 読み方を選び直す。選んだ読み方は、利用者が選び直すまで変えない（パスの局面から移ったときを除く）。 */
    const selectReadMode = (next: StudyReadMode): void => {
        if (next === readMode) return;
        if (next === "pass") {
            void startDeepAfterPass();
            return;
        }
        cancelPendingPass();
        actionSerialRef.current += 1;
        setPassNodeId(null);
        // 「詰み」に戻したら、開いている局面を調べ直す（外したことを 1 拍おいて知る前に戻されても）。
        mateStartedNodeRef.current = null;
        if (next === "read") {
            setStoredMateMode(false);
            stopMate();
            if (!autoAnalyze) changeAutoAnalyze(true);
            return;
        }
        if (autoAnalyze) changeAutoAnalyze(false);
        if (next === "mate") mateRetryNodeRef.current = currentNodeId;
        setStoredMateMode(next === "mate");
        if (next === "stop") stopMate();
    };
    /**
     * 別の局面で動いている解析・詰み探索の局面の表記。狭い列でも 1 行に収まるよう手数だけにし、
     * 指し手まで含めた表記はマウスを載せると見られるようにする。
     */
    const positionOf = (nodeId: string): { positionLabel: string; positionTitle: string } => {
        const node = tree.nodes.get(nodeId);
        if (!node)
            return {
                positionLabel: t("study.position.otherLabel"),
                positionTitle: t("study.position.otherLabel"),
            };
        if (node.ply === 0)
            return {
                positionLabel: t("study.position.startLabel"),
                positionTitle: t("study.position.startLabel"),
            };
        return {
            positionLabel: t("study.position.moveNumberLabel", { ply: node.ply }),
            positionTitle: t("study.position.moveLabel", {
                ply: node.ply,
                move: studyMoveLabel(tree, nodeId, moveNotation),
            }),
        };
    };
    /** 「読む」で、いま読んでいる。 */
    const autoReadingNow = autoAnalyze && analysis.mode === "deep";
    /** 「読む」の、読み上げ向けに添える状態（読んでいる局面の表記）。出すものが無ければ null。 */
    const autoReadingFinished =
        autoAnalyze && analysis.mode === null && autoFinishedNodeId === currentNodeId;
    const autoReading = ((): string | null => {
        if (!autoReadingNow) return null;
        // 前の局面の読みを止め終わるまで live は前の局面を指す。「読む」は見ている局面を読むので、
        // 前の局面の深さは出さない。
        // 候補手の欄の見出しと同じく、いま読んでいる段を伝える。
        const depth = liveHere ? studyReadingDepth(liveHere, rootMoveCount) : null;
        const position = positionOf(currentNodeId).positionLabel;
        return depth === null
            ? t("study.workspace.readingPositionStatus", { position })
            : t("study.workspace.readingPositionDepthStatus", { position, depth });
    })();
    /** いま読んでいる（CPU を使っている）か。スマートフォンで、候補手の欄を開いていない間に知らせる。 */
    const isReading = analysis.mode !== null || mateRunning;
    const running: Exclude<StudyElsewhereActivity, { kind: "finished" }> | undefined = (() => {
        if (analysis.mode === "full") {
            return { kind: "full", progress: analysis.progress, onStop: cancelAnalysis };
        }
        const deepLive = live;
        // 「読む」間に別の局面の live が残るのは、前の局面の読みを止め終わるまで。見ている局面を読む
        // 準備の間なので、別の局面の行は出さない。
        if (
            analysis.mode === "deep" &&
            !autoAnalyze &&
            deepLive &&
            tree.nodes.has(deepLive.nodeId) &&
            deepLive.nodeId !== currentNodeId
        ) {
            return {
                kind: "deep",
                ...positionOf(deepLive.nodeId),
                live: deepLive,
                onGo: () => navigateTo(deepLive.nodeId),
                onStop: cancelAnalysis,
            };
        }
        const mateNodeId = mate?.runningNodeId ?? null;
        if (
            mate &&
            mateNodeId !== null &&
            tree.nodes.has(mateNodeId) &&
            mateNodeId !== currentNodeId
        ) {
            return {
                kind: "mate",
                ...positionOf(mateNodeId),
                state: mate.results.get(mateNodeId),
                shortest:
                    mate.runningKind === "shortest"
                        ? mate.shortestResults.get(mateNodeId)
                        : undefined,
                onGo: () => navigateTo(mateNodeId),
                onStop: stopMateByUser,
            };
        }
        return undefined;
    })();
    // 別の局面で動いていたものが、利用者の操作なしに終わったら、行を消さずに「終わりました」に替える。
    // 局面を移る・閉じるまで残す（終わった瞬間に行が消えて、下の候補手が動かないように）。
    const runningTarget =
        running === undefined
            ? null
            : {
                  what:
                      running.kind === "mate" && mate?.runningKind === "shortest"
                          ? ("shortest" as const)
                          : running.kind,
                  nodeId:
                      running.kind === "deep"
                          ? running.live.nodeId
                          : running.kind === "mate"
                            ? (mate?.runningNodeId ?? null)
                            : null,
              };
    const runningKey = runningTarget ? `${runningTarget.what}:${runningTarget.nodeId}` : null;
    const previousRunningRef = useRef<{
        target: NonNullable<typeof runningTarget>;
        currentNodeId: string;
        serial: number;
        completedRuns: number;
    } | null>(null);
    const onRunningChange = useEffectEvent((key: string | null, nodeId: string): void => {
        const previous = previousRunningRef.current;
        if (key !== null && runningTarget) {
            previousRunningRef.current = {
                target: runningTarget,
                currentNodeId: nodeId,
                serial: actionSerialRef.current,
                completedRuns: analysis.completedRuns,
            };
            setFinishedElsewhere(null);
            return;
        }
        previousRunningRef.current = null;
        // 局面を移った・止めた・別の解析に切り替えたときは、終わったと知らせない。
        if (
            previous === null ||
            previous.currentNodeId !== nodeId ||
            previous.serial !== actionSerialRef.current
        ) {
            return;
        }
        // 別のタブで「読む」を入れると、深く解析はまだ動いたまま行だけが消える（止めるのは「読む」）。
        if (previous.target.what === "deep" && analysis.mode === "deep") return;
        // 全体の解析は、最後まで読んだときだけ「終わりました」と出す（エンジンが変わった・保存できずに
        // 止めた、などは、その理由のほうを知らせている）。
        if (previous.target.what === "full" && analysis.completedRuns === previous.completedRuns) {
            return;
        }
        setFinishedElsewhere(previous.target);
    });
    useEffect(() => {
        onRunningChange(runningKey, currentNodeId);
    }, [runningKey, currentNodeId]);
    const elsewhere: StudyElsewhereActivity | undefined =
        running ??
        (finishedElsewhere &&
        (finishedElsewhere.nodeId === null || tree.nodes.has(finishedElsewhere.nodeId))
            ? {
                  kind: "finished",
                  what: finishedElsewhere.what,
                  position:
                      finishedElsewhere.nodeId === null
                          ? null
                          : (() => {
                                const nodeId = finishedElsewhere.nodeId;
                                return {
                                    ...positionOf(nodeId),
                                    onGo: () => navigateTo(nodeId),
                                };
                            })(),
                  onDismiss: () => setFinishedElsewhere(null),
              }
            : undefined);
    const form = analysis.form;
    const preparingReading = analysis.preparingReading;
    const settingsReading =
        autoAnalyze &&
        !editingDisabled &&
        !mateRunning &&
        !fullAnalysisActive &&
        !isShortestHere(currentNodeId)
            ? autoReadingNow && liveHere?.layer && liveHere.threads != null
                ? {
                      nodeId: currentNodeId,
                      layer: liveHere.layer,
                      depth: liveHere.preview?.depth ?? null,
                      multiPv: liveHere.layer.runtime.multiPv,
                      threads: liveHere.threads,
                  }
                : preparingReading?.nodeId === currentNodeId
                  ? { ...preparingReading, depth: null }
                  : undefined
            : undefined;
    const draftForm: StudyAnalysisSettingsForm = {
        ...form,
        ...draft,
        // AI を選び直すまでは、解析の AI の選択（自動の選択が決まれば、その AI）を出す。
        nnueSelection: draft?.nnueChosen ? draft.nnueSelection : form.nnueSelection,
        maxThreads:
            draft && draft.engineId !== form.engineId
                ? (form.engines.find((item) => item.id === draft.engineId)?.maxThreads ?? null)
                : form.maxThreads,
        onSettingsChange: (settings) => setDraft((current) => current && { ...current, settings }),
        onNnueSelectionChange: (nnueSelection) =>
            setDraft((current) => current && { ...current, nnueSelection, nnueChosen: true }),
        onEngineIdChange: (engineId) => setDraft((current) => current && { ...current, engineId }),
    };
    const openFullAnalysis = (openerId: string): void => {
        setStartReturnFocusId(openerId);
        setDraft({
            settings: form.settings,
            nnueSelection: form.nnueSelection,
            engineId: form.engineId,
        });
    };
    const analysisRun: StudyAnalysisRunState = {
        mode: analysis.mode,
        fullOutcome: analysis.fullOutcome,
        progress: analysis.progress,
        fullTargetCount: analysis.fullTargetCount,
        locked: editingDisabled,
        onOpenStart: () => openFullAnalysis(startButtonId),
        startButtonId,
        onCancel: cancelAnalysis,
    };
    const plan = draft ? studyFullAnalysisPlan(doc, draftForm, tree) : null;
    const startDisabled =
        editingDisabled ||
        analysisBlocked ||
        (analysis.mode !== null && !autoReadingNow) ||
        !plan?.count ||
        !!plan.reason;
    const startAction: StudyFullAnalysisStart = {
        count: plan?.count ?? null,
        reason: plan?.reason,
        disabled: startDisabled,
        stopsReading: autoReadingNow,
        onStart: () => {
            if (!draft || startDisabled) return;
            cancelPendingPass();
            // 空の欄のボタンは、始めると消える。
            if (startReturnFocusId === emptyStartButtonId) {
                setStartReturnFocusId("study-tab-candidates");
            }
            setDraft(null);
            startFullAnalysis(draft);
        },
    };

    // --- 表示 ---
    /** 解き直しで正解し、ノートに足さずに盤だけ進めている手。 */
    const answeredUsi = (retryPosition && retry.state?.attempt?.usi) || null;
    /** 盤に出している局面。解き直しの答えの先では、見ているノートの局面と違う。 */
    const shown =
        retryPosition && answeredUsi
            ? {
                  position: retryPosition,
                  moves: [...movesToCurrent, answeredUsi],
                  lastUsi: answeredUsi,
                  ply: currentNode.ply + 1,
                  label: studyFirstMoveLabel(currentNode, [answeredUsi], moveNotation) ?? "",
              }
            : {
                  position,
                  moves: movesToCurrent,
                  lastUsi: currentNode.usiMove,
                  ply: currentNode.ply,
                  label: studyMoveLabel(tree, currentNodeId, moveNotation),
              };
    const grid = useStudyGrid(shown.position.board, flipBoard);
    const handInfo = (side: "top" | "bottom"): HandInfo => {
        const owner: Player =
            side === "top" ? (flipBoard ? "sente" : "gote") : flipBoard ? "gote" : "sente";
        return {
            owner,
            hand: shown.position.hands[owner],
            isActive: shown.position.turn === owner,
            isAI: false,
        };
    };
    const moveTitle =
        currentNode.ply === 0
            ? t("study.position.startLabel")
            : t("study.position.moveLabel", {
                  ply: currentNode.ply,
                  move: studyMoveLabel(tree, currentNodeId, moveNotation),
              });
    const boardTitle =
        shown.ply === 0
            ? t("study.position.startLabel")
            : t("study.position.moveLabel", { ply: shown.ply, move: shown.label });
    const boardPattern = useBoardPatternContext();
    const canExportDiagram = onSaveImageFile !== undefined || canCopyStudyDiagram();
    const openDiagram = (): void => {
        const { ply } = shown;
        const best = currentResult && studyBestCandidate(currentResult);
        const bestLabel =
            best &&
            studyFirstMoveLabel(
                currentNode,
                visibleStudyPv(currentNodeId, best.pv, visibleMainLine),
                moveNotation,
            );
        setDiagramSource({
            diagram: {
                heading:
                    ply === 0
                        ? t("study.position.startLabel")
                        : t("study.diagram.heading", {
                              ply,
                              move: compactMove(shown.label),
                          }),
                turnLabel:
                    shown.position.turn === "sente"
                        ? t("study.diagram.senteTurnLabel")
                        : t("study.diagram.goteTurnLabel"),
                position: shown.position,
                lastMove: (displaySettings.highlightLastMove && lastMoveOf(shown.lastUsi)) || null,
                flip: flipBoard,
                labels: getBoardLabels(flipBoard, moveNotation),
                pattern: boardPattern,
            },
            // 解き直しの問題の答えは、図にも出さない。
            evaluation:
                !retrying && best?.score && bestLabel
                    ? t("study.diagram.evaluationCaption", {
                          // 図は単独で読まれるので、互角の 0 に符号を付けない。
                          score:
                              best.score.kind === "cp" && best.score.value === 0
                                  ? "0"
                                  : formatStudyScore(best.score),
                          move: compactMove(bestLabel),
                      })
                    : null,
            fileName: studyDiagramFileName(doc.title, ply),
        });
    };
    // 取り込んだ棋譜の表題は「先手 対 後手」になる。表題がその形のままなら、対局者の行は同じ内容の
    // 繰り返しになるので出さない（利用者が表題を書き換えたら、対局者の行を出す）。
    const playersLabel = ((): string | null => {
        const black = doc.meta.blackName?.trim();
        const white = doc.meta.whiteName?.trim();
        if (black && white && doc.title.trim() === `${black} 対 ${white}`) return null;
        return studyPlayersLabel(doc.meta);
    })();
    const savedComment = storedNode?.comment ?? "";
    // 書きかけが保存できていない手（長すぎる・別の画面の変更とぶつかった）では、利用者の対応が
    // 要るので、その手へ移ったら開いて見せる。その場で閉じたら、移るまで開き直さない。
    const commentNeedsAttention = comments.unsaved.has(currentNodeId);
    if (commentNeedsAttention && !isCommentOpen && closedUnsavedNodeId !== currentNodeId) {
        setIsCommentOpen(true);
    }
    // コメントは見ている手のものなので、盤にその先の局面を出している間はしまう。
    const showsComment = !boardIsAhead && isCommentOpen;
    const closeComment = (): void => {
        setIsCommentOpen(false);
        setClosedUnsavedNodeId(currentNodeId);
    };
    const openComment = (): void => {
        setIsCommentOpen(true);
        setClosedUnsavedNodeId(null);
    };
    /** コメントの入力欄。続きを書けるよう、カーソルを末尾に置く。 */
    const commentInput = (): HTMLTextAreaElement | null => {
        const input = document.querySelector<HTMLTextAreaElement>(
            "#study-comment:not([hidden]) textarea",
        );
        input?.setSelectionRange(input.value.length, input.value.length);
        return input;
    };
    const focusCommentInput = (): void => {
        requestAnimationFrame(() => commentInput()?.focus({ preventScroll: true }));
    };
    const unsavedCommentNodeId = commentNeedsAttention
        ? currentNodeId
        : [...comments.unsaved.keys()].find((id) => tree.nodes.has(id));
    /** 保存できていないコメントの手へ移り、その欄を開く。 */
    const openUnsavedComment =
        unsavedCommentNodeId === undefined ||
        locked ||
        (boardIsAhead && unsavedCommentNodeId === currentNodeId)
            ? undefined
            : () => {
                  if (unsavedCommentNodeId !== currentNodeId) navigateTo(unsavedCommentNodeId);
                  openComment();
                  focusCommentInput();
              };
    // PC の右の列は列の中で送るので、送ったあとで開くと、列の先頭に重ねたコメント欄が見えないまま
    // になる。開いたときに、列の中だけを送って見せる（`scrollIntoView` はページ全体まで動かす）。
    useEffect(() => {
        const column = sideColumnRef.current;
        const comment = document.getElementById("study-comment");
        if (!showsComment || !column || !comment) return;
        const offset = comment.getBoundingClientRect().top - column.getBoundingClientRect().top;
        if (offset < 0) column.scrollTop += offset;
    }, [showsComment]);
    // 保存できていない書きかけ（保存を待っている・保存に失敗した、など）がこの手にあるか。
    const hasCommentDraft = comments.draftIds.has(currentNodeId);

    const commentButton = (
        <StudyIconButton
            data-usage-action="study.comment_toggle"
            label={
                showsComment
                    ? t("study.workspace.closeCommentButton")
                    : hasCommentDraft
                      ? t("study.workspace.openCommentWithDraftButton")
                      : savedComment !== ""
                        ? t("study.workspace.openCommentWithTextButton")
                        : t("study.workspace.openCommentButton")
            }
            pressed={showsComment}
            aria-expanded={showsComment}
            aria-controls="study-comment"
            disabled={boardIsAhead}
            onClick={() => {
                if (showsComment) {
                    closeComment();
                    return;
                }
                openComment();
                focusCommentInput();
            }}
            id={commentToggleId}
            className="relative"
        >
            <CommentIcon />
            {(savedComment !== "" || hasCommentDraft) && (
                // この手にコメントがある印。保存していない書きかけは、注意の色にする。
                <span
                    aria-hidden="true"
                    className={cn(
                        "absolute right-1.5 top-1.5 h-2 w-2 rounded-full ring-2 ring-background",
                        // 開いて入力している間は、保存待ちで色を変えない（ちらつかせない）。
                        hasCommentDraft && !showsComment ? "bg-status-warning" : "bg-wafuu-shu",
                    )}
                />
            )}
        </StudyIconButton>
    );
    const shownVerdict = studyMoveVerdict({
        tree,
        nodeId: currentNodeId,
        results: insights.shownResults,
        highlightKinds,
        visibleMainLine,
        notation: moveNotation,
    });
    // 解き直している間は、1 手前の手の判定で気を散らさない。別の局面へ移っても、最善手は答えになるので伏せる。
    const verdict = retrying
        ? null
        : shownVerdict && retry.state?.item
          ? { ...shownVerdict, best: null }
          : shownVerdict;
    const boardVerdict =
        displaySettings.showMoveVerdict && !retrying ? highlightKinds.get(currentNodeId) : null;
    const arrowKind = retrying
        ? null
        : studyBoardArrowKind({
              isMistake: highlightKinds.has(currentNodeId),
              // 「詰み」は次の手の候補を読まず、保存を止められている間は何も読まない。
              following: !editingDisabled && followEnabled && !mateMode,
              showsCandidates: displaySettings.showCandidateArrows,
              showsMarks: displaySettings.showMoveVerdict,
          });
    const selectedReadKind: StudyReadKind =
        mate?.supported === true && (storedReadMode === "mate" || storedReadMode === "stop-mate")
            ? "mate"
            : "read";
    const mateHere = mate?.results.get(currentNodeId);
    /** 候補手の欄の本体と帯に出す答え。操作できない閲覧では選び直せないので、候補手を出す。 */
    const answerKind: StudyReadKind = readOnly ? "read" : selectedReadKind;
    const mateAnswer = ((): { text: string; running: boolean } | null => {
        if (answerKind !== "mate") return null;
        if (
            mateHere?.status === "running" ||
            (mate?.runningNodeId === currentNodeId && mate.runningKind !== "shortest")
        ) {
            return { text: t("study.candidates.checkingMateLabel"), running: true };
        }
        if (mateHere?.status !== "done") return null;
        const result = mateHere.mate;
        switch (result.kind) {
            case "mate":
                return {
                    text: t("study.positionBand.mateFoundLabel", { count: result.pv.length }),
                    running: false,
                };
            case "noMate":
                return { text: t("study.positionBand.mateAbsentLabel"), running: false };
            case "unknown":
                return { text: t("study.positionBand.mateUnknownLabel"), running: false };
            case "unsupported":
                return null;
        }
    })();
    const verdictArrow = (arrowKind === "verdict" && verdict?.best?.arrow) || null;
    const candidateArrows =
        arrowKind === "candidates"
            ? studyCandidateArrowPlan(
                  currentNode,
                  currentResult?.candidates ?? [],
                  displaySettings.candidateArrowCount,
              )
            : [];
    const nextUsi = currentResult ? studyBestCandidate(currentResult)?.pv[0] : undefined;
    // 帯が次の手を言わない間は、札の無い矢印の意味が分からない。詰みの答えを出している間（スマートフォンで
    // 指した手と並べる帯だけは言う）と、第一候補がパスなどで描けず、帯の手と違う矢印だけが残るとき。
    const arrowsNeedLabel =
        (mateAnswer !== null && !(isMobile && verdict)) ||
        !candidateArrows.some(({ usi }) => usi === nextUsi);
    const nextArrowSide = arrowsNeedLabel ? null : currentNode.positionAfter.turn;
    const verdictSquare = lastMoveOf(currentNode.usiMove)?.to;
    const playVerdictBest = (): void => {
        if (verdict?.best) previewPv(verdict.best);
    };
    // 判定と最善だった手を同じ段に並べる幅が無いときは、移動元を先に省く。
    const boardTitleOrigin = verdict ? (/\(\d\d\)$/.exec(boardTitle)?.[0] ?? "") : "";
    const boardStatus = (
        <div className="@container flex w-full items-center gap-2">
            <output className="min-w-0 shrink-0">
                <span
                    className="block truncate text-sm font-semibold text-wafuu-sumi"
                    title={boardTitle}
                >
                    {boardTitle.slice(0, boardTitle.length - boardTitleOrigin.length)}
                    {boardTitleOrigin && (
                        <span className="@max-[36rem]:sr-only">{boardTitleOrigin}</span>
                    )}
                </span>
            </output>
            {verdict && (
                <StudyHeadingVerdict
                    verdict={verdict}
                    showsArrow={verdictArrow !== null}
                    onPlayBest={playVerdictBest}
                />
            )}
            {/* 札を出せない小さな盤でも、矢印が次の手だと分かるようにする。並べる幅が無ければ折り返して隠す。 */}
            {verdict && nextArrowSide && (
                <span
                    aria-hidden="true"
                    className="hidden h-7 min-w-0 flex-1 flex-wrap justify-end overflow-hidden text-xs @max-[36rem]:flex"
                >
                    <span className="h-7 w-px" />
                    <StudyNextMoveLabel arrowSide={nextArrowSide} className="h-7" />
                </span>
            )}
            {/* 手番は右端の決まった位置に置く（指した手の長さや判定の有無で動かないように）。 */}
            <div className="ml-auto flex shrink-0 items-center gap-1">
                <span
                    className={cn(
                        "shrink-0 pe-1 text-xs text-wafuu-sumi-light",
                        verdict && "@max-[36rem]:sr-only",
                    )}
                >
                    {shown.position.turn === "sente"
                        ? t("study.workspace.senteTurnLabel")
                        : t("study.workspace.goteTurnLabel")}
                </span>
                {commentButton}
                <StudyIconButton
                    data-usage-action="study.flip_board"
                    label={t("study.workspace.flipBoardButton")}
                    pressed={flipBoard}
                    onClick={toggleFlipBoard}
                >
                    <FlipIcon />
                </StudyIconButton>
            </div>
        </div>
    );
    const navProps = {
        index: currentIndex,
        total: line.length - 1,
        ...steps,
        onBackTen: () => nav.navigateToPly(Math.max(0, currentIndex - KIFU_NAV_STEP_TEN)),
        onForwardTen: () =>
            nav.navigateToPly(Math.min(line.length - 1, currentIndex + KIFU_NAV_STEP_TEN)),
    };
    const acceptsMoves = retrying ? retryPosition === null : !editingDisabled;
    // 盤は画面と「木で見る」の 2 か所に出るが、掴めるのは 1 度に 1 つなので 1 つで足りる。
    const moveDrag = useMoveDrag({
        enabled: acceptsMoves && !locked && promotionSelection === null,
        position,
        positionKey: currentNodeId,
        setSelection: nav.setSelection,
        onSquareSelect: (square, shiftKey, picked) =>
            void handleSquareSelect(square, shiftKey, picked),
        flipBoard,
    });
    // 選んでいる駒の影（マウスを乗せた行き先に出す）
    const moveShadow = useMoveShadow({
        enabled: acceptsMoves,
        selection,
        grid,
        turn: position.turn,
        positionKey: `${tree.startSfen}|${movesToCurrent.join(" ")}`,
        getLegalSet,
    });
    const boardMarks: ShogiBoardMark[] = [
        ...(retrying && retry.state ? studyRetryMarks(retry.state, tree) : []),
        ...candidateArrows.map(({ arrow }) =>
            arrowsNeedLabel ? { ...arrow, needsLabel: true } : arrow,
        ),
        ...(verdictArrow ? [verdictArrow] : []),
        ...(boardVerdict && verdictSquare
            ? [{ square: verdictSquare, verdict: boardVerdict }]
            : []),
    ];
    /** 押したボタンが欄の切り替えで消える操作の後に、読み上げとキー操作の起点を解き直しの欄へ移す。 */
    const focusRetryHeading = (): void => {
        setTimeout(() =>
            document.getElementById(STUDY_RETRY_HEADING_ID)?.focus({ preventScroll: true }),
        );
    };
    const verdictCounts = countStudyVerdicts(reviewItems);
    const startRetry = (): void => {
        // 盤の下に解き直しの欄を出す表示へ移る。
        selectMobileTab("candidates");
        retry.start();
        focusRetryHeading();
    };
    // 見出しでは、全体の解析の進み具合と「止める」に場所を譲る。
    const onRetry =
        hasResults && retry.canStart && analysis.mode !== "full" ? startRetry : undefined;
    const verdictCountsView = hasResults ? (
        <StudyVerdictCounts
            counts={verdictCounts}
            layout={isMobile ? "touch" : isRoomy ? "names" : "symbols"}
            onSelect={(side, kind) => {
                const item = nextStudyVerdictItem(reviewItems, side, kind, currentIndex);
                if (item) navigateTo(item.nodeId);
            }}
            onRetry={isMobile ? undefined : onRetry}
            retryButtonId={retryButtonId}
            retrying={retry.state !== null}
        />
    ) : undefined;
    const boardProps = {
        grid,
        flipBoard,
        arrows: boardMarks,
        lastMove: lastMoveOf(shown.lastUsi),
        selection,
        moveShadow,
        promotionSelection,
        displaySettings,
        isEditModeActive: false,
        isMatchRunning: false,
        arrowKeys: "keyboardOnly" as const,
        // 研究ノートに局面編集は無いので、持っていない駒は出さない（駒台の高さは盤の部品が保つ）。
        hideEmptyHandPieces: true,
        editFromSquare: null,
        candidateNote: null,
        onCancelSelection:
            selection || promotionSelection
                ? () => {
                      nav.setPromotionSelection(null);
                      nav.setSelection(null);
                  }
                : undefined,
        onSquareSelect: (square: string, shiftKey?: boolean): void => {
            void handleSquareSelect(square, shiftKey);
        },
        onPromotionChoice: handlePromotionChoice,
        onHandSelect: (piece: PieceType): void => handleHandSelect(piece),
        ...moveDrag.handlers,
        topHand: handInfo("top"),
        bottomHand: handInfo("bottom"),
    };
    // 持ち駒を盤の左右に置いた盤（盤の上下を詰めて 1 画面に収める）。PC・タブレットと、低いスマートフォンの画面で使う。
    const sideHandBoard = (
        <PCBoardContent
            {...boardProps}
            handSize="medium"
            handPlacement="sides"
            handFrame="outline"
        />
    );

    const graphPanel = (
        <StudyEvalGraphPanel
            selected={comparison.selected}
            line={line}
            doc={doc}
            currentNode={currentNode}
            currentPly={currentIndex}
            buildGraph={buildGraph}
            displayLayerLabel={displayedAi ? studyLayerAiName(displayedAi) : null}
            onPrimaryChange={setGraphPrimaryChoice}
            run={analysisRun}
            isMobile={isMobile}
            isWide={isWide}
            mobileSlotHeight={mobileMeasure.graphSlotHeight}
            compactDesktop={compactDesktop}
            counts={verdictCountsView}
            mobileRetryButton={
                isMobile &&
                onRetry && (
                    <StudyRetryButton
                        id={retryButtonId}
                        onRetry={onRetry}
                        retrying={retry.state !== null}
                    />
                )
            }
            onPlySelect={nav.navigateToPly}
        />
    );
    const moveList = (
        <StudyMoveList
            treeRequests={openBook ? records.tree_requests : undefined}
            comparison={comparison}
            live={liveScore}
            mainLineIds={mainLine}
            doc={doc}
            tree={tree}
            line={line}
            currentNodeId={currentNodeId}
            highlightKinds={highlightKinds}
            unsavedComments={comments.unsaved}
            onSelect={(nodeId) => navigateTo(nodeId)}
            onBackToMainLine={nav.backToMainLine}
            onPromoteToMainLine={readOnly ? undefined : editing.promoteLineToMain}
            currentMoveButtonRef={currentMoveButton}
            onRequestDeleteVariation={
                readOnly
                    ? undefined
                    : (targetId, opener) => {
                          deleteOpener.current = opener;
                          setDeleteTargetId(targetId);
                      }
            }
            emptyHint={editingDisabled ? undefined : t("study.moveList.emptyBoardMessage")}
            treeButtonRef={treeOpener}
            onOpenTree={() => setIsTreeOpen(true)}
            compact={isMobile}
            allowScrollChaining={!isMobile && !tabletWidth && !isWide}
            // スマートフォンでは一覧の場所いっぱいに広げ、中で送る（手が少なくても下が空かないように）。
            className={isMobile ? "min-h-0 flex-1" : isTablet ? "max-h-[26rem]" : "max-h-full"}
        />
    );
    const recordResult = savedPicked?.result ?? null;
    const recordBest = recordResult ? studyBestCandidate(recordResult) : null;
    const recordPv = visibleStudyPv(currentNodeId, recordBest?.pv ?? [], visibleMainLine);
    const playRecordPv =
        recordBest && recordPv.length > 0
            ? () =>
                  previewPv({
                      nodeId: currentNodeId,
                      pv: recordPv,
                      score: recordBest.score,
                  })
            : undefined;
    /** 帯の 1 段に出す値。 */
    const bandLineOf = (result: StudyAnalysisResult | null): StudyBandLine | null => {
        if (!result) return null;
        const best = studyBestCandidate(result);
        if (!best) return { bestMove: null, score: null, depth: null };
        const pv = visibleStudyPv(currentNodeId, best.pv, visibleMainLine);
        return {
            bestMove: studyFirstMoveLabel(currentNode, pv, moveNotation),
            score: best.score,
            depth: result.depth,
        };
    };
    // 「読む」でこの局面を読んでいる（読み始めるところも含む）。局面を移った直後は、前の局面の読みを止めて
    // この局面を読み始めるまで間があるので、その間も読んでいることにする（「未解析」が一瞬出ないように）。
    const bandShowsReading =
        autoAnalyze &&
        !readingPaused &&
        (liveHere !== undefined ||
            (!locked &&
                !fullAnalysisActive &&
                (autoDecidedNodeId !== currentNodeId ||
                    analysis.mode === "deep" ||
                    analysis.isPreparing)));
    // 帯で今の読みを出し、ラムを走らせる（パスして解析など「読む」でない読みも、この局面を読んでいれば）。
    const bandReading = bandShowsReading || liveHere !== undefined;
    // 最初の読み（途中の値か、深さ）がまだ届いていない。AI の読み込み・エンジンの起動を待っている。
    const awaitingFirstReading = liveHere === undefined || !hasStudyLiveStarted(liveHere);
    const waitsForReading = bandReading && awaitingFirstReading;
    const modeLocked = analysis.mode === "full";
    const mateUnavailableReason =
        mate?.supported !== true
            ? "unsupported"
            : readMode !== "mate" && analysis.isPreparing
              ? "preparing"
              : null;
    /** 読み方のグループに渡す内容。 */
    const readModeProps = {
        onPass: () => void startDeepAfterPass(),
        disabled: {
            // パス・詰みは、準備中・全体の解析の途中には選べない。
            // 解き直しの問題では、盤に出している局面と違う局面に足されるので、パスを選べない。
            pass:
                retrying ||
                (readMode !== "pass" && (analysis.isPreparing || analysis.mode === "full")),
            mate:
                mate?.supported !== true ||
                (readMode !== "mate" && (analysis.isPreparing || analysis.mode === "full")),
        },
    };
    // 局面の帯と読み方のグループ。PC は候補手の欄のいちばん上、スマートフォンは局面の移動の下に置く。
    const chooseReadKind = (kind: StudyReadKind): void => {
        if (modeLocked || kind === selectedReadKind) return;
        if (followEnabled) selectReadMode(kind);
        else {
            cancelPendingPass();
            actionSerialRef.current += 1;
            setStoredReadMode(kind === "mate" ? "stop-mate" : "stop");
        }
    };
    const toggleFollow = (): void => {
        if (followEnabled) selectReadMode("stop");
        else {
            cancelPendingPass();
            selectReadMode(selectedReadKind);
        }
    };
    const bandLive = bandLineOf(currentPreview);
    const secondaryLive =
        !bandLive && displayLive?.nodeId === currentNodeId ? bandLineOf(displayLive.preview) : null;
    const bandRecord = bandLineOf(savedPicked?.result ?? null);
    const nextLine = bandLive ?? bandRecord;
    const bandArrow: StudyBandArrow = verdictArrow
        ? { kind: "verdict" }
        : arrowKind === "candidates"
          ? {
                kind: "candidates",
                side: nextArrowSide,
                move: nextLine?.bestMove ?? null,
                detail: isStudySolved(nextLine)
                    ? t("study.candidates.solvedLabel")
                    : nextLine?.depth != null
                      ? t("study.positionBand.depthLabel", { depth: nextLine.depth })
                      : null,
                status: !bandReading
                    ? t("study.positionBand.unanalyzedLabel")
                    : awaitingFirstReading
                      ? t("study.positionBand.preparingLabel")
                      : t("study.positionBand.readingLabel"),
            }
          : null;
    const playedBand = verdict ? (
        <StudyBandVerdict
            verdict={verdict}
            arrow={bandArrow}
            mateStatus={mateAnswer?.text ?? null}
        />
    ) : undefined;
    const positionBandWith = (played: ReactNode): ReactElement => (
        <StudyPositionBand
            live={bandLive}
            secondaryLive={secondaryLive}
            compact={isMobile}
            mate={mateAnswer}
            record={bandRecord}
            // 指では帯に触れただけで盤が動かないようにする。読み筋は候補手の欄の ▶ から見る。
            onPlayRecord={isMobile ? undefined : playRecordPv}
            played={played}
            arrowSide={nextArrowSide}
            reading={bandReading}
            notice={autoReadingFinished ? t("study.workspace.autoReadingFinishedNotice") : null}
            // 帯はこの局面のことなので「この局面は」を省き、幅の狭い画面でも最後まで読めるようにする。
            noticeShort={t("study.workspace.autoReadingFinishedShortNotice")}
            awaitingFirstReading={awaitingFirstReading}
            readMode={
                editingDisabled
                    ? undefined
                    : {
                          mode: selectedReadKind,
                          enabled: followEnabled,
                          onChange: chooseReadKind,
                          onToggle: toggleFollow,
                          onPass: passEnabled && !isMobile ? readModeProps.onPass : undefined,
                          passActive: readMode === "pass",
                          disabled: readModeProps.disabled,
                          modeLocked,
                          mateUnavailableReason,
                          // 選んでいる読み方の説明に、読んでいる局面を添える（読み終えた知らせは帯の
                          // 読み上げの領域で伝えるので重ねない）。
                          status:
                              autoReading === null
                                  ? t(STUDY_READ_MODE_STATUS[readMode])
                                  : t("study.workspace.readModeProgressStatus", {
                                        mode: t(STUDY_READ_MODE_STATUS[readMode]),
                                        progress: autoReading,
                                    }),
                      }
            }
        />
    );
    /** スマートフォンでは、指した手と盤の矢印の手を帯に並べる。 */
    const positionBand = positionBandWith(isMobile ? playedBand : undefined);
    // 木の画面には盤の上の見出しが無いので、最善だった手の矢印を出すときは、その言葉を帯に出す。
    const treeBand = verdictArrow ? positionBandWith(playedBand) : positionBand;
    const retryItem = retry.state?.item ?? null;
    const retryBest = retry.state?.best ?? null;
    const retryPanel = retry.state && (
        <StudyRetryPanel
            state={retry.state}
            tree={tree}
            notation={moveNotation}
            onSelectSide={retry.selectSide}
            onReveal={retry.reveal}
            onNext={() => {
                retry.next();
                if (retry.state && retry.state.index + 1 >= retry.state.total) focusRetryHeading();
            }}
            onRestart={() => {
                retry.restart();
                focusRetryHeading();
            }}
            onReturn={() => {
                retry.returnToQuestion();
                focusRetryHeading();
            }}
            onPreviewBest={() => {
                if (retryItem && retryBest) {
                    previewPv({ ...retryBest, nodeId: retryItem.parentId });
                }
            }}
            onEnd={() => {
                retry.end();
                // 押したボタンは欄ごと消えるので、始めたボタン（無ければ候補手のタブか、グラフを開くボタン）へ戻す。
                setTimeout(() => {
                    // グラフにコメント欄を重ねている間は、始めたボタンを使えないので読み方のボタンへ移す。
                    [
                        document.getElementById(retryButtonId),
                        document.getElementById("study-tab-candidates"),
                        document.querySelector<HTMLElement>("[data-study-graph-trigger]"),
                        document.querySelector<HTMLElement>(ACTIVE_READ_MODE_BUTTON),
                        document.getElementById(commentToggleId),
                    ]
                        .find((target) => target && !target.closest("[inert]"))
                        ?.focus({ preventScroll: true });
                });
            }}
        />
    );
    const reservesSource = Object.values(doc.tree.nodes).some(
        ({ source }) => source && (source.score !== null || (source.pv?.length ?? 0) > 0),
    );
    // 問題の局面では候補手を伏せる。別の局面へ移っている間は、普段の欄を下に出す。
    // 解き直しの欄は、局面を移っても作り直さない（中のボタンのフォーカスを保つ）。
    const candidatesPanel = (
        <div className={cn("flex min-h-0 min-w-0 flex-col", isMobile ? "gap-2" : "gap-3")}>
            {retryPanel}
            {!retrying && (
                <HoldDisplay held={variationConfirm !== null}>
                    <StudyCandidatesPanel
                        treeRequest={
                            openBook
                                ? {
                                      enabled: records.tree_requests.includes(currentNodeId),
                                      toggle: () =>
                                          markBook(
                                              currentNodeId,
                                              "tree_requests",
                                              !records.tree_requests.includes(currentNodeId),
                                          ),
                                  }
                                : undefined
                        }
                        visibleMainLine={visibleMainLine}
                        node={currentNode}
                        positionResult={savedPicked}
                        source={
                            storedNode?.source
                                ? playableStudySource(fullTree, currentNodeId, storedNode.source)
                                : null
                        }
                        analysisMode={analysis.mode}
                        isPreparing={analysis.isPreparing}
                        live={liveHere}
                        showLivePreview={currentPreview !== null}
                        autoAnalyze={editingDisabled ? undefined : { enabled: autoAnalyze }}
                        boardArrows={candidateArrows}
                        readingSoon={waitsForReading}
                        readingStopped={readMode === "stop" || readingPaused}
                        lastLive={lastLive && belongsToDisplay(lastLive.live) ? lastLive : null}
                        rootMoveCount={rootMoveCount}
                        readKind={answerKind}
                        mateStarting={mateMode && !modeLocked && !readingPaused}
                        rowCount={form.settings.deepMultiPv}
                        reservesSource={reservesSource}
                        sourceInHeader={isWide && lowWindow}
                        empty={{
                            text: studyCandidatesEmptyText({
                                readKind: answerKind,
                                following: followEnabled,
                                canRead: !editingDisabled && !modeLocked,
                                // PC は隣の棋譜の欄に同じ案内が見えている。
                                beforeFirstMove: isMobile && line.length === 1 && !editingDisabled,
                            }),
                            // PC はグラフの見出しに同じボタンが見えている。
                            start:
                                isMobile &&
                                line.length > 1 &&
                                answerKind === "read" &&
                                !editingDisabled &&
                                analysis.mode === null &&
                                analysis.fullTargetCount !== 0
                                    ? {
                                          id: emptyStartButtonId,
                                          onOpen: () => openFullAnalysis(emptyStartButtonId),
                                      }
                                    : undefined,
                        }}
                        fixedHeight={!isMobile && !isWide && !compactDesktop}
                        compact={isMobile}
                        scrollable={compactDesktop}
                        band={isMobile ? undefined : positionBand}
                        onCancel={cancelAnalysis}
                        onDisabledReason={(text) => onMessageChange({ type: "warning", text })}
                        onPreviewPv={previewPv}
                        onRowFocusLost={focusFallback}
                        onAddPvAsVariation={readOnly ? undefined : confirmVariation}
                        mate={
                            mate?.supported
                                ? {
                                      state: mate.results.get(currentNode.id),
                                      moveLabel:
                                          currentNode.ply === 0
                                              ? null
                                              : studyMoveLabel(tree, currentNodeId, moveNotation),
                                      shortest: {
                                          state: mate.shortestResults.get(currentNode.id),
                                          onStart: () => void startShortest(),
                                          onStop: stopMateByUser,
                                      },
                                  }
                                : undefined
                        }
                        elsewhere={
                            !isMobile &&
                            (elsewhere?.kind === "full" ||
                                (elsewhere?.kind === "finished" && elsewhere.what === "full"))
                                ? undefined
                                : elsewhere?.kind === "finished" &&
                                    elsewhere.what === "full" &&
                                    onRetry
                                  ? {
                                        ...elsewhere,
                                        retry: { retrying: retry.state !== null, onRetry },
                                    }
                                  : elsewhere
                        }
                    />
                </HoldDisplay>
            )}
        </div>
    );
    const commentBox = (
        <StudyCommentBox
            key={currentNodeId}
            value={savedComment}
            onChange={(value) => onApplyOps([{ type: "setComment", nodeId: currentNodeId, value }])}
            initialDraft={comments.drafts.get(currentNodeId)}
            onDraftChange={(change) => comments.changeDraft(currentNodeId, change)}
            onConflictChange={(conflicted) => comments.changeConflict(currentNodeId, conflicted)}
            disabled={editingDisabled}
            readOnly={readOnly}
            baseConfirmed={commentBaseConfirmed}
            compact={isMobile}
            dense={
                mobileMeasure.commentMaxHeight !== null &&
                isDenseMobileComment(mobileMeasure.commentMaxHeight)
            }
            onDone={() => {
                closeComment();
                // 閉じると入力欄ごと消えるので、開いたボタンへ戻す（キーボード操作の続きのため）。
                // スマートフォンにはコメントのボタンが無いので、開いた「操作」へ戻す。
                requestAnimationFrame(() =>
                    (
                        document.getElementById(commentToggleId) ??
                        document.getElementById(mobileMenuTriggerId)
                    )?.focus(),
                );
            }}
        />
    );
    const saveProblem = readOnly
        ? null
        : studySaveProblem(saveStatus, {
              // 編集できない間は、再送とノートの破棄も止める（残すのは「ログインし直す」だけ）。
              onRetry: locked ? undefined : onRetrySave,
              onDiscard: locked ? undefined : onDiscard,
              localOnly,
          });
    const unrestoredText =
        unrestoredCount > 0
            ? t("study.workspace.unrestoredVariationsNotice", { count: unrestoredCount })
            : null;
    // 起きたときに一度知らせ、あとは保存の状態の場所（スマートフォンは「操作」の中）に出し続ける。
    const statusNotice: Message | null = saveProblem
        ? { text: saveProblem.text, type: saveProblem.tone }
        : unrestoredText !== null
          ? { text: unrestoredText, type: "warning" }
          : null;
    const notifyStatus = useEffectEvent(() => {
        if (statusNotice === null) return;
        // 保存できなかった操作の理由が出ていれば、そちらを残す。
        onMessageChange((current) => (current?.type === "error" ? current : statusNotice));
    });
    const statusNoticeText = statusNotice?.text ?? null;
    useEffect(() => {
        if (statusNoticeText !== null) notifyStatus();
    }, [statusNoticeText]);
    const metaRow = (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1.5 text-xs text-wafuu-sumi-light">
            {playersLabel && <span className="truncate">{playersLabel}</span>}
            <span className="truncate">{originLink ?? studyOriginLabel(doc.origin)}</span>
            <StudyGameInfo meta={doc.meta} originKind={doc.origin.kind} />
            {readOnly && <span>{t("study.workspace.readOnlyLabel")}</span>}
            {unrestoredText !== null && (
                <StudyStatusDetails
                    label={t("study.workspace.unrestoredVariationsLabel", {
                        count: unrestoredCount,
                    })}
                    tone="warning"
                >
                    <p>{unrestoredText}</p>
                </StudyStatusDetails>
            )}
            {!readOnly && (
                <StudySaveIndicator
                    status={saveStatus}
                    onLogin={onLogin}
                    localOnly={localOnly}
                    problem={saveProblem}
                    onOpenUnsavedComment={openUnsavedComment}
                    className="md:ml-auto"
                />
            )}
        </div>
    );
    // 取り込んだ経路の名前（「貼り付けた棋譜」など）は、狭いメニューでは何の情報か読み取れないので
    // 出さない。元の棋譜へのリンクがあるときだけ置く。
    const mobileMenuInfo = (
        closeThen: (run: () => void, focusAfterClose?: () => HTMLElement | null) => void,
    ) => (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1.5 text-xs text-wafuu-sumi-light">
            {/* スマートフォンではページの見出しを省くので、開いているノートの表題はここで確かめる。 */}
            {/* メニューを開いたときだけ出るので、省略せずに折り返して全文を見せる。 */}
            <span className="w-full break-words text-sm font-medium text-wafuu-sumi">
                {doc.title}
            </span>
            {playersLabel && <span className="truncate">{playersLabel}</span>}
            {originLink && <span className="truncate">{originLink}</span>}
            <StudyGameInfo meta={doc.meta} originKind={doc.origin.kind} />
            {readOnly && <span>{t("study.workspace.readOnlyLabel")}</span>}
            {saveProblem ? (
                <StudySaveProblemBlock
                    problem={saveProblem}
                    onAction={closeThen}
                    className="mb-1"
                />
            ) : (
                !readOnly && (
                    <StudySaveIndicator
                        status={saveStatus}
                        onLogin={onLogin}
                        localOnly={localOnly}
                        onOpenUnsavedComment={
                            openUnsavedComment &&
                            (() => closeThen(openUnsavedComment, commentInput))
                        }
                    />
                )
            )}
            {unrestoredText !== null && (
                <p className="w-full text-status-warning">{unrestoredText}</p>
            )}
        </div>
    );
    const requestPlayFromPosition = onPlayFromPosition
        ? () => {
              setPlayConfirm({
                  position: { sfen: tree.startSfen, moves: shown.moves },
                  title: boardTitle,
                  turnLabel:
                      shown.position.turn === "sente"
                          ? t("study.workspace.senteTurnLabel")
                          : t("study.workspace.goteTurnLabel"),
              });
          }
        : undefined;
    const openShare =
        shareDialog && !readOnly
            ? () =>
                  shareDialog.onOpen(
                      currentNodeId,
                      () => copyKifu("kif", false),
                      () => document.getElementById(isMobile ? mobileMenuTriggerId : shareButtonId),
                  )
            : undefined;
    // ログインが切れている間は出さない（持ち主を確かめられないノートを、このあとログインする別の
    // アカウントのノートとして写させない）。
    const openNewNote = newNote && !locked ? () => setIsNewNoteOpen(true) : undefined;
    const mobileMenu = (
        <StudyMobileMenu
            onOpenChange={setIsMobileMenuOpen}
            triggerId={mobileMenuTriggerId}
            // スマートフォンでは表題・解析の設定・盤の反転と、対局者・保存先の行を画面に出さず、ここに置く。
            info={mobileMenuInfo}
            needsAttention={saveProblem !== null || comments.unsaved.size > 0}
            analysisSettings={
                editingDisabled
                    ? undefined
                    : { summary: analysis.settingsSummary, run: () => setIsSettingsOpen(true) }
            }
            positionItems={[
                ...(passEnabled && !editingDisabled
                    ? [
                          {
                              label: t("study.readMode.passButton"),
                              usageAction: "study.read_mode.pass",
                              disabled: readModeProps.disabled.pass || readMode === "pass",
                              run: readModeProps.onPass,
                          },
                      ]
                    : []),
                // コメントはあまり使わないので、表示の切り替えの行にボタンを置かず、ここから開く
                // （コメントのある手は、棋譜の一覧の印で分かる）。
                {
                    label: showsComment
                        ? t("study.workspace.closeCommentButton")
                        : t("study.workspace.openCommentButton"),
                    icon: <CommentIcon />,
                    note: commentNeedsAttention
                        ? t("study.workspace.unsavedDraftLabel")
                        : hasCommentDraft
                          ? t("study.workspace.draftLabel")
                          : savedComment !== ""
                            ? t("study.workspace.hasCommentLabel")
                            : undefined,
                    // ログインが切れている間は、コメント欄のある表示の場所ごと操作を止めているので、
                    // 開いても入れない。
                    disabled: locked || boardIsAhead,
                    run: showsComment ? closeComment : openComment,
                    // 開いたら、読み上げでも開いたことが分かるよう、コメント欄へ移す（一覧が閉じきる前に
                    // 「完了」で閉じていたら移さない）。
                    focusAfterClose: showsComment ? undefined : commentInput,
                },
            ]}
            noteItems={[
                ...(openNewNote
                    ? [
                          {
                              label: t("study.workspace.newNoteMenuLabel"),
                              icon: <PlusIcon />,
                              run: openNewNote,
                          },
                      ]
                    : []),
                ...(openShare
                    ? [
                          {
                              label: t("study.workspaceHeader.shareButton"),
                              icon: <ShareIcon />,
                              run: openShare,
                          },
                      ]
                    : []),
                ...(!editingDisabled
                    ? [
                          {
                              label: t("study.workspace.editTitleMenuLabel"),
                              icon: <PencilIcon />,
                              run: () => setIsTitleDialogOpen(true),
                          },
                      ]
                    : []),
                {
                    label: flipBoard
                        ? t("study.workspace.resetBoardButton")
                        : t("study.workspace.flipBoardButton"),
                    icon: <FlipIcon />,
                    run: toggleFlipBoard,
                },
            ]}
        />
    );
    const mobileCopyMenu = (
        <StudyMobileCopyMenu
            triggerId={mobileCopyTriggerId}
            onPlayFromPosition={requestPlayFromPosition}
            onBookExport={openBook}
            onOpenChange={setIsMobileMenuOpen}
            onCopyKifu={(format) => void copyKifu(format, true)}
            onSaveKifu={saveKifu}
            csaUnavailableReason={csaUnavailableReason}
            onCopySfen={() => void copySfen(true)}
            onOpenDiagram={canExportDiagram ? openDiagram : undefined}
        />
    );
    const actionBar = (
        <StudyActionBar
            onBookExport={openBook}
            positionKey={shown.moves.join(" ")}
            lineKey={line[line.length - 1] ?? currentNodeId}
            onCopyKifu={(format) => copyKifu(format, false)}
            onSaveKifu={saveKifu}
            csaUnavailableReason={csaUnavailableReason}
            onCopySfen={() => copySfen(false)}
            onOpenDiagram={canExportDiagram ? openDiagram : undefined}
            diagramButtonId={diagramButtonId}
            onPlayFromPosition={requestPlayFromPosition}
            playButtonRef={playButtonRef}
        />
    );
    const commitTitle = (value: string): void => void onApplyOps([{ type: "setTitle", value }]);
    const { rootTop } = mobileMeasure;
    const lockedNotice = locked && (
        <div
            role="alert"
            className="flex flex-wrap items-center gap-x-2 gap-y-2 rounded-md border border-border bg-card px-3 py-2 text-sm text-wafuu-sumi shadow-panel"
        >
            <AlertIcon className="text-status-warning" />
            <p className="min-w-0 grow basis-48">{t("study.workspace.signedOutNotice")}</p>
            {onLogin && (
                <button
                    type="button"
                    onClick={onLogin}
                    className="ml-auto min-h-10 shrink-0 rounded-md border border-border bg-card px-3 text-xs font-medium transition-colors hover:bg-wafuu-washi-warm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    {t("study.workspace.signInButton")}
                </button>
            )}
        </div>
    );
    return (
        <TooltipProvider delayDuration={TOOLTIP_DELAY_DURATION_MS}>
            {moveDrag.layer}
            {isMobile && navigation && <div className="shrink-0 px-3">{navigation}</div>}
            <div
                data-study-workspace=""
                ref={mobileMeasure.rootRef}
                className={cn(
                    "flex w-full max-w-[1320px] xl:max-w-[1600px] flex-col gap-2 self-center px-3 py-1.5 md:gap-3 md:px-4 md:py-3 landscape-phone:py-1.5",
                    // 下で切れた欄の中の絶対配置の要素（読み上げ用の見出しなど）も、ここで切る。
                    fitDesktop &&
                        "min-h-0 flex-1 [@media(max-height:640px)]:gap-1 [@media(max-height:640px)]:py-1",
                    isMobile && "relative overflow-hidden",
                    // 高さはいまの画面（dvh）に合わせ、帯が縮んでも画面の下に空きを残さない。盤の大きさは
                    // barsSlack を引いた高さから決めるので、帯の出入りで盤は変わらない。
                    isMobile &&
                        rootTop !== null &&
                        "h-[calc(100vh-var(--study-top))] supports-[height:1dvh]:h-[calc(100dvh-var(--study-top))]",
                )}
                style={
                    isMobile && rootTop !== null
                        ? ({ "--study-top": `${rootTop}px` } as CSSProperties)
                        : undefined
                }
            >
                {isMobile && (
                    <div
                        ref={mobileMeasure.observeBarsSlack}
                        aria-hidden="true"
                        className="pointer-events-none invisible fixed top-0 left-0 h-0 w-0 supports-[height:1svh]:h-[calc(100dvh-100svh)]"
                    />
                )}
                {/* スマートフォンでは表題をパンくずに任せ、表題の行は出さない（狭い行に大きな表題を置くと
                    ほとんど読めない）。操作は、表示の切り替えの行の「操作」に置く。 */}
                {!isMobile && (
                    <StudyWorkspaceHeader
                        navigation={navigation}
                        title={doc.title}
                        locked={locked}
                        readOnly={readOnly}
                        onCommitTitle={commitTitle}
                        onOpenShare={openShare}
                        shareButtonId={shareButtonId}
                        onOpenNewNote={openNewNote}
                        settingsSummary={analysis.settingsSummary}
                        onOpenSettings={() => setIsSettingsOpen(true)}
                        metaRow={metaRow}
                    />
                )}

                {/* 編集できない間は、画面を残したまま操作だけを止める。棋譜・局面の書き出し（PC は盤の下、
                    スマートフォンは「操作」）は止めない（編集できない間も中身を持ち出せるように）。
                    止める範囲は、それぞれの画面の組み立てで決める。 */}
                <div
                    className={cn(
                        "flex flex-col gap-3",
                        isMobile && "min-h-0 flex-1",
                        // 盤上の操作・座標・局面移動と行間に 146px を残す（書き出しの行の分は別に引く）。
                        fitDesktop &&
                            "min-h-0 flex-1 [container-type:size] [--study-grid-height:100cqh] [--study-board-space:calc(100cqh-146px)] [--study-min-cell:28px]",
                        // 高さが 510px に満たない窓では、24px のマスだと局面の移動が書き出しの行に重なる。
                        fitTablet &&
                            shortWindow &&
                            "[--study-min-cell:24px] [@media(max-height:510px)]:[--study-min-cell:20px]",
                    )}
                >
                    {isMobile ? (
                        <StudyMobileLayout
                            tab={mobileTab}
                            onTabChange={selectMobileTab}
                            leading={mobileLeading}
                            measure={mobileMeasure}
                            locked={locked}
                            lockedNotice={lockedNotice}
                            menu={mobileMenu}
                            // この局面の読みで帯にラムが出ているときを除き、読んでいることをタブで知らせる。
                            isReading={isReading && (!bandReading || playedBand !== undefined)}
                            hasFullAnalysisProgress={analysis.mode === "full"}
                            // ログインしていないことはメニューの「ログイン」と操作のメニューの保存先で分かるので、
                            // 盤と候補手に高さを回すため帯は出さない。ログインが切れて保存が止まっているときだけ出す
                            // （編集を止めたときは、その理由の知らせがログインも兼ねる）。
                            saveStrip={
                                locked ||
                                readOnly ||
                                saveStatus.state !== "local" ||
                                saveStatus.reason !== "signed_out" ? null : (
                                    <StudySaveStrip
                                        status={saveStatus}
                                        onLogin={onLogin}
                                        localOnly={localOnly}
                                    />
                                )
                            }
                            renderBoard={(handPlacement) => (
                                <PCBoardContent
                                    {...boardProps}
                                    handSize="medium"
                                    handPlacement={handPlacement}
                                    tightSides
                                    handFrame="outline"
                                    markEmptyHandRows
                                    balanceBottomLabelSpace={false}
                                />
                            )}
                            boardSectionRef={boardSectionRef}
                            nav={navProps}
                            copyMenu={mobileCopyMenu}
                            commentBox={commentBox}
                            showsComment={showsComment}
                            // 変化に入ったあと、どの表示からでも本譜へ戻れるようにする。
                            onBackToMainLine={nav.onMainLine ? null : nav.backToMainLine}
                            // 帯の最善手と読み方は、解き直しの答えになるので出さない。
                            positionBand={retrying ? null : positionBand}
                            graphPanel={graphPanel}
                            reviewList={
                                <StudyReviewList
                                    // 解き直しの途中は、別の局面へ移っても一覧の最善手を伏せる。
                                    items={
                                        retry.state?.item
                                            ? reviewItems.map((item) => ({
                                                  ...item,
                                                  bestLabel: null,
                                              }))
                                            : reviewItems
                                    }
                                    currentNodeId={currentNodeId}
                                    hasResults={hasResults}
                                    unanalyzedCount={analysis.fullTargetCount}
                                    summary={verdictCountsView}
                                    onSelect={(nodeId) => navigateTo(nodeId)}
                                />
                            }
                            moveList={moveList}
                            candidatesPanel={candidatesPanel}
                        />
                    ) : (
                        <StudyDesktopLayout
                            comparing={comparison.ais.length > 1}
                            locked={locked}
                            lockedNotice={lockedNotice}
                            actionBar={actionBar}
                            isTablet={isTablet}
                            fitTablet={fitTablet}
                            isWide={isWide}
                            isRoomy={isRoomy}
                            boardStatus={boardStatus}
                            board={sideHandBoard}
                            fluidBoard={
                                // 盤を親の幅に合わせて描く。
                                <MobileBoardSection
                                    {...boardProps}
                                    position={shown.position}
                                    boardSectionRef={boardSectionRef}
                                    isDraggingPiece={false}
                                />
                            }
                            boardSectionRef={boardSectionRef}
                            sideColumnRef={sideColumnRef}
                            navBar={<StudyNavBar {...navProps} />}
                            graphPanel={graphPanel}
                            commentBox={commentBox}
                            showsComment={showsComment}
                            candidatesPanel={candidatesPanel}
                            moveList={moveList}
                        />
                    )}
                </div>
            </div>

            {bookOpen && latestRecords.current && (
                <StudyBookExportDialog
                    book={makeBook(records)}
                    open={bookOpen}
                    setOpen={setBookOpen}
                    setMin={setMin}
                    setExclude={setExclude}
                    mark={markBook}
                    position={(id) => {
                        const node = fullTree.nodes.get(id);
                        const ply = node?.ply ?? 0;
                        const black = (doc.startSfen.split(" ")[1] === "b") === (ply % 2 === 0);
                        return {
                            label: ply
                                ? t("study.position.moveLabel", {
                                      ply,
                                      move: studyMoveLabel(fullTree, id, moveNotation),
                                  })
                                : t("study.position.startLabel"),
                            ply,
                            turn: black
                                ? t("study.position.senteLabel")
                                : t("study.position.goteLabel"),
                        };
                    }}
                    visit={(id, read) => {
                        setBookOpen(false);
                        if (hidden.ancestors.has(id)) {
                            onMessageChange({
                                type: "warning",
                                text: t("study.workspace.hiddenPassPositionNotice"),
                            });
                            return;
                        }
                        navigateTo(id, []);
                        if (read) setBookReadTarget(id);
                    }}
                    readMoreLocked={fullAnalysisActive}
                    retryQuestionId={retry.state?.item?.parentId ?? null}
                    save={async () => {
                        try {
                            await waitForPendingWrites();
                            const latest = await bookStore?.readBookRecords?.(doc.id);
                            if (!latest || !onSaveKifuFile)
                                throw new Error(t("study.workspace.recordUnavailableError"));
                            const saved = await onSaveKifuFile({
                                fileName: `${doc.title}.book-export.json`,
                                text: JSON.stringify(makeBook(latest), null, 2),
                            });
                            if (saved !== false) setBookOpen(false);
                        } catch (error) {
                            bookError(error);
                        }
                    }}
                />
            )}
            <StudyDiagramDialog
                source={diagramSource}
                onClose={() => setDiagramSource(null)}
                onSaveImage={onSaveImageFile}
                returnFocusId={isMobile ? mobileCopyTriggerId : diagramButtonId}
            />
            <StudyNotice
                message={message}
                isMobile={isMobile}
                onDismiss={() => onMessageChange(null)}
            />

            {newNote && !locked && (
                <StudyNewNoteDialog
                    open={isNewNoteOpen}
                    onOpenChange={setIsNewNoteOpen}
                    doc={doc}
                    nodeId={currentNodeId}
                    line={line}
                    positionTitle={moveTitle}
                    onCreateFromNote={newNote.onCreateFromNote}
                    onImport={newNote.onImport}
                    onSetUpPosition={newNote.onSetUpPosition}
                    storageNote={newNote.storageNote}
                    fallbackFocusId={isMobile ? mobileMenuTriggerId : undefined}
                />
            )}

            <StudyTitleDialog
                open={isTitleDialogOpen && !editingDisabled}
                onOpenChange={setIsTitleDialogOpen}
                title={doc.title}
                onCommit={commitTitle}
                fallbackFocusId={isMobile ? mobileMenuTriggerId : undefined}
            />

            <StudyAnalysisSettings
                arrowSetting={{
                    enabled: displaySettings.showCandidateArrows,
                    // 別のタブで変えた表示設定を書き戻さないよう、保存してある最新の値に重ねる。
                    onChange: (enabled) =>
                        setStoredDisplaySettings((previous) => ({
                            ...readStoredValue(DISPLAY_SETTINGS_STORAGE_KEY, previous),
                            showCandidateArrows: enabled,
                        })),
                }}
                verdictSetting={{
                    enabled: displaySettings.showMoveVerdict,
                    onChange: (enabled) =>
                        setStoredDisplaySettings((previous) => ({
                            ...readStoredValue(DISPLAY_SETTINGS_STORAGE_KEY, previous),
                            showMoveVerdict: enabled,
                        })),
                }}
                bookSetting={
                    bookStore && !readOnly
                        ? {
                              enabled: bookEnabled,
                              count: bookCount,
                              onChange: setBookEnabled,
                          }
                        : undefined
                }
                passSetting={{
                    enabled: passEnabled,
                    onChange: setPassEnabled,
                    hiddenCount: hidden.count,
                }}
                open={settingsOpen}
                onOpenChange={setIsSettingsOpen}
                isMobile={isMobile}
                form={analysis.form}
                reading={settingsReading}
                editingBlocked={editingDisabled || mateRunning}
                fullAnalysisActive={fullAnalysisActive}
                onReadingSettingsChange={() => setRestartNodeId(autoAnalyze ? currentNodeId : null)}
                returnFocusId={
                    isTreeOpen ? treeSettingsId : isMobile ? mobileMenuTriggerId : undefined
                }
                canStart={
                    !editingDisabled &&
                    (analysis.mode === null || autoReadingNow) &&
                    !analysisBlocked
                }
                onOpenNnueLibrary={onOpenNnueLibrary}
            />

            <StudyAnalysisSettings
                open={isStartOpen && !editingDisabled}
                onOpenChange={(open) => {
                    if (!open) setDraft(null);
                }}
                isMobile={isMobile}
                form={draftForm}
                editingBlocked={editingDisabled || mateRunning}
                canStart={
                    !editingDisabled &&
                    (analysis.mode === null || autoReadingNow) &&
                    !analysisBlocked
                }
                onOpenNnueLibrary={onOpenNnueLibrary}
                returnFocusId={startReturnFocusId}
                start={startAction}
            />

            <StudyTreeDialog
                open={isTreeOpen}
                onOpenChange={(open) => {
                    if (!open && isMobile) selectMobileTab("moves");
                    setIsTreeOpen(open);
                }}
                tree={tree}
                currentNodeId={currentNodeId}
                onSelect={(nodeId) => navigateTo(nodeId)}
                flipBoard={flipBoard}
                returnFocus={treeOpener}
                boardTitle={answeredUsi && !locked ? boardTitle : undefined}
                canAddMoves={!editingDisabled && !retrying}
                // 解き直しの問題では、帯と同じく値を伏せる。
                reading={bandReading && !boardIsAhead && !retrying}
                readingLine={boardIsAhead || retrying ? null : bandReading ? bandLive : bandRecord}
                storedTree={doc.tree}
                live={liveScore}
                boardFooter={
                    <div className="flex w-full min-w-0 flex-col gap-1">
                        <HoldDisplay held={variationConfirm !== null}>
                            {!retrying && treeBand}
                        </HoldDisplay>
                        {!editingDisabled && (
                            <button
                                type="button"
                                id={treeSettingsId}
                                className="flex min-w-0 items-center justify-center text-xs text-wafuu-sumi-light hover:underline"
                                onClick={() => setIsSettingsOpen(true)}
                            >
                                <span className="shrink-0">
                                    {t("study.workspace.analysisSettingsLabel")}
                                </span>
                                <StudySettingsSummary summary={analysis.settingsSummary} />
                            </button>
                        )}
                    </div>
                }
                renderBoard={
                    locked
                        ? undefined
                        : ({ cellSize, handPlacement }) => (
                              <div
                                  style={{ "--shogi-cell-size": `${cellSize}px` } as CSSProperties}
                              >
                                  <PCBoardContent
                                      {...boardProps}
                                      handSize={handPlacement === "sides" ? "medium" : "compact"}
                                      handPlacement={handPlacement}
                                      balanceBottomLabelSpace={handPlacement === "rows"}
                                      handFrame="outline"
                                  />
                              </div>
                          )
                }
            />

            <StudyPlayFromPositionDialog
                open={playConfirm !== null && onPlayFromPosition !== undefined}
                positionTitle={playConfirm?.title ?? ""}
                turnLabel={playConfirm?.turnLabel ?? ""}
                returnFocusTo={() =>
                    isMobile ? document.getElementById(mobileCopyTriggerId) : playButtonRef.current
                }
                onCancel={() => setPlayConfirm(null)}
                onConfirm={() => {
                    if (playConfirm) onPlayFromPosition?.(playConfirm.position);
                    setPlayConfirm(null);
                }}
            />

            <StudyDeleteVariationDialog
                doc={doc}
                tree={fullTree}
                open={deleteDialogTargetId !== null}
                targetId={deleteTargetId}
                onMainLine={deleteTargetId !== null && mainLine.has(deleteTargetId)}
                onCancel={() => setDeleteTargetId(null)}
                onConfirm={confirmDeleteVariation}
                returnFocusTo={() =>
                    deleteOpener.current?.isConnected && !deleteOpener.current.disabled
                        ? deleteOpener.current
                        : currentMoveButton.current
                }
            />

            {variationConfirm && (
                <StudyAddVariationDialog
                    moves={variationConfirm.moves}
                    onCloseAutoFocus={restoreRowFocus}
                    onCancel={closeVariationConfirm}
                    onConfirm={() => editing.addPvAsVariation(variationConfirm.request)}
                />
            )}

            {pvPreview && (
                <PvPreviewDialog
                    onClose={() => setPvPreview(null)}
                    onCloseAutoFocus={restoreRowFocus}
                    pv={pvPreview.pv}
                    startPosition={pvPreview.startPosition}
                    ply={pvPreview.ply}
                    evalCp={pvPreview.evalCp}
                    evalMate={pvPreview.evalMate}
                    squareNotation={displaySettings.squareNotation}
                    moveNotation={moveNotation}
                    showBoardLabels={displaySettings.showBoardLabels}
                    flipBoard={flipBoard}
                    description={t("study.workspace.pvPlaybackDescription")}
                    firstMoveLabel={pvPreview.firstMoveLabel ?? undefined}
                />
            )}
        </TooltipProvider>
    );
}

/** 局面のほかに、ノートごとに覚えておく見せ方。 */
interface StudyDisplayView {
    /** 盤を反転しているか。 */
    flipBoard?: boolean;
    /** スマートフォンで開いているタブ。 */
    mobileTab?: StudyMobileTab;
}

/** ノートごとに覚えておく表示の状態。 */
export interface StudyWorkspaceViewState extends StudyDisplayView {
    /** 見ていた局面（保存用の `nodeId`）。 */
    currentNodeId: string | null;
    /** 観戦から指定された局面は、盤を表示してから通常の復帰先にする。 */
    rememberOnOpen?: boolean;
}

export interface StudyWorkspaceProps extends StudyWorkspaceCommonProps {
    onConvertLayers?: (selectedAi: string | null) => Promise<StudyDocument | null>;
    /** 解析に使えるエンジン（Web は内蔵の Wasm エンジン）。 */
    engineOptions: EngineOption[];
    /** NNUE プリセット manifest.json の URL。 */
    manifestUrl: string;
    /** 内蔵エンジンの識別情報（解析結果を「どの AI・どの設定か」で分けるのに使う）。 */
    engine: StudyEngineIdentity;
    defaultNnuePresetKey?: string;
    /** 解析の区切り（完了・中止）。送信待ちをすぐ流すのに使う。 */
    onFlush?: () => void;
    /**
     * 前回見ていた局面と見せ方。最初の表示にだけ使う。
     * 保存先は呼び出し側が持つ（Web は保存層の `getViewState` / `setViewState`）。
     */
    initialView?: StudyWorkspaceViewState | null;
    /** 表示の状態のうち `changed` の項目が変わった。呼び出し側が、ほかの項目を残して保存する。 */
    onViewChange?: (changed: Partial<StudyWorkspaceViewState>) => void;
    /**
     * 呼び出し側から出す通知（保存できなかった操作の理由など）。`id` が変わるたびに出す。
     */
    notice?: { id: number; text: string; type: Message["type"] } | null;
}

function useVisibleStudyTree(
    fullTree: KifuTree,
    stored: StudyDocument["tree"],
    editingDisabled: boolean,
) {
    "use memo";
    const [passEnabled, setPassEnabled] = useLocalStorage(STUDY_PASS_ENABLED_KEY, false);
    const showPass = passEnabled || editingDisabled;
    const hidden = hiddenStudyPassBranches(stored, showPass);
    return {
        tree: visibleStudyTree(fullTree, hidden.ancestors),
        hidden,
        visibleMainLine: showPass ? null : hidden.mainLine,
        passEnabled,
        setPassEnabled,
    };
}

function useMainLine(tree: KifuTree) {
    "use memo";
    return new Set(resolveStudyLine(tree, tree.rootId));
}

function useStudyGrid(board: Parameters<typeof boardToGrid>[0], flipBoard: boolean) {
    "use memo";
    const base = boardToGrid(board);
    return flipBoard ? [...base].reverse().map((row) => [...row].reverse()) : base;
}

// 解析の途中経過だけが変わったとき、解き直し用の保存済みの評価を全局面から集計し直さない。
function useSavedInsights(
    doc: StudyDocument,
    visibleNodes: KifuTree["nodes"],
    currentNodeId: string,
    results: ReturnType<typeof studyDisplayResults>,
) {
    "use memo";
    return deriveStudyPositionInsights({ doc, visibleNodes, currentNodeId, results });
}

// 描画中に ref を更新する StudyWorkspace は Compiler の最適化対象外なので、木の写しをこのフックで再利用する。
function useLayerTree(tree: KifuTree, doc: StudyDocument, layerId: string | null) {
    "use memo";
    return applyStudyLayerToTree(tree, doc, layerId);
}

/**
 * 研究ノートの画面。文書と保存の状態を受け取り、解析の実行（エンジン・NNUE）をつないで表示する。
 * `NnueProvider` の内側で使うこと。ノートを切り替えるときは `key={doc.id}` で作り直す。
 */
export function StudyWorkspace({
    doc,
    onConvertLayers,
    onApplyOps,
    engineOptions,
    manifestUrl,
    engine,
    defaultNnuePresetKey,
    onFlush,
    initialView,
    onViewChange,
    notice,
    locked = false,
    readOnly = false,
    ...viewProps
}: StudyWorkspaceProps): ReactElement {
    const [message, setMessage] = useState<Message | null>(null);
    useEffect(() => {
        const text = takeStudyImportNotice(doc.id);
        if (text) setMessage({ text, type: "warning" });
    }, [doc.id]);
    // 盤面の復元（全ノードの指し手の再生）は重いので、ツリーの形が変わったときだけやり直す。
    // コメント・しおり・解析結果の更新では、復元済みのツリーに評価値を重ねるだけにする。
    const structureRef = useRef<{ key: string; value: StudyStructureTree } | null>(null);
    const structureKey = studyStructureKey(doc);
    if (structureRef.current === null || structureRef.current.key !== structureKey) {
        structureRef.current = { key: structureKey, value: buildStudyStructureTree(doc) };
    }
    const structure = structureRef.current.value;
    const visibility = useVisibleStudyTree(structure.tree, doc.tree, locked || readOnly);
    const entryNodeId = initialView?.rememberOnOpen ? initialView.currentNodeId : null;
    const rememberEntryNode = useEffectEvent((nodeId: string) => {
        if (visibility.tree.nodes.has(nodeId)) onViewChange?.({ currentNodeId: nodeId });
    });
    useEffect(() => {
        if (entryNodeId) rememberEntryNode(entryNodeId);
    }, [entryNodeId]);
    const bookWrites = useRef(new Set<Promise<void>>());
    const { controller, download, switchToSimpleAi } = useStudyAnalysis({
        onBookWrite: (write) => {
            const writes = bookWrites.current;
            writes.add(write);
            void write.then(() => writes.delete(write));
        },
        saveBookReading:
            !readOnly && viewProps.bookStore?.appendBookReading
                ? async (reading, runId) => {
                      await viewProps.bookStore?.appendBookReading?.(doc.id, reading, runId);
                      window.dispatchEvent(
                          new CustomEvent("study-book-reading", {
                              detail: { studyId: doc.id, change: { reading, runId } },
                          }),
                      );
                  }
                : undefined,
        doc,
        tree: visibility.tree,
        onConvertLayers,
        engineOptions,
        manifestUrl,
        engine,
        defaultNnuePresetKey,
        onApplyOps,
        fetchLegalMoves: viewProps.fetchLegalMoves,
        onFlush,
        locked: locked || readOnly,
        setMessage,
    });

    const isMobile = useIsMobile();
    const displayLayerId = studyWorkspaceDisplayLayer(doc, controller, !isMobile);
    const tree = useLayerTree(structure.tree, doc, displayLayerId);

    // 通知は時間で消す（次の操作ですぐ消えないように）。
    useEffect(() => {
        if (message === null) return;
        const timer = setTimeout(
            () => setMessage((current) => (current === message ? null : current)),
            NOTICE_DURATION_MS[message.type],
        );
        return () => clearTimeout(timer);
    }, [message]);

    // 呼び出し側からの通知。
    const noticeId = notice?.id ?? null;
    const shownNoticeIdRef = useRef(noticeId);
    // biome-ignore lint/correctness/useExhaustiveDependencies: 同じ通知を出し直さないよう、id が変わったときだけ出す
    useEffect(() => {
        // 開いた時点で既にあった通知（前に開いていたノートのもの）は出さない。
        if (noticeId === shownNoticeIdRef.current) return;
        shownNoticeIdRef.current = noticeId;
        if (notice) setMessage({ text: notice.text, type: notice.type });
    }, [noticeId]);

    const mateEngine = engineOptions.find((option) => option.supportsMate);
    const mate = useStudyMate({
        engineOption: mateEngine,
        // スマートフォンはメモリが少ないので、置換表を小さくする
        hashMb: isMobile ? 32 : 64,
        threads: resolveStudyThreads(controller.form.settings.studyThreads, mateEngine?.maxThreads),
    });

    return (
        <>
            <StudyWorkspaceContent
                {...viewProps}
                waitForBookWrites={() => Promise.all(bookWrites.current)}
                locked={locked}
                readOnly={readOnly}
                doc={doc}
                tree={tree}
                visibility={{
                    ...visibility,
                    tree: visibleStudyTree(tree, visibility.hidden.ancestors),
                }}
                unrestoredCount={structure.unrestoredCount}
                onApplyOps={onApplyOps}
                displayLayerId={displayLayerId}
                analysis={controller}
                mate={readOnly ? undefined : mate}
                message={message}
                onMessageChange={setMessage}
                initialNodeId={initialView?.currentNodeId ?? null}
                onCurrentNodeChange={(nodeId) => onViewChange?.({ currentNodeId: nodeId })}
                initialDisplay={initialView ?? undefined}
                onDisplayChange={onViewChange}
            />
            <MatchNnueDownloadDialog
                state={download}
                purpose="analysis"
                alternative={{
                    label: t("study.workspace.useMaterialAiButton"),
                    onSelect: switchToSimpleAi,
                }}
            />
        </>
    );
}
