/**
 * PC版レイアウト
 *
 * 3カラム構成: 左サイドバー | 将棋盤 | 棋譜セクション
 * ダイアログ類も含む
 *
 * Context の前提:
 * - MatchSettingsContext: 親で Provider 済み
 * - AnalysisContext: 親で Provider 済み
 * - MatchStateContext: 親で Provider 済み
 * - NavigationContext: 親で Provider 済み
 */

import type {
    EngineControllerErrorLog,
    EngineControllerEvent,
    EngineErrorDetails,
} from "@shogi/app-controller";
import type { Player } from "@shogi/app-core";
import type { ReactElement, ReactNode } from "react";
import { DisplaySettingsPanel } from "../components/DisplaySettingsPanel";
import { EngineLogsPanel } from "../components/EngineLogsPanel";
import { ImportDialog } from "../components/ImportDialog";
import { KifuImportPanel } from "../components/KifuImportPanel";
import { LeftSidebar } from "../components/LeftSidebar";
import { PassRightsSettingsDialog } from "../components/PassRightsSettingsDialog";
import { PCBoardSection } from "../components/PCBoardSection";
import { PCKifuSection } from "../components/PCKifuSection";
import { VIEWER_LAYOUT_CLASSES, VIEWER_SCOREBOARD_LAYOUT_CLASSES } from "../constants";
import { useMatchSettings } from "../contexts/MatchSettingsContext";
import { useMatchState } from "../contexts/MatchStateContext";
import type { PassRightsSettings } from "../types";
import type { ImportKifHandler, ImportSfenHandler } from "../utils/kifuImport";
import { ReviewColumns } from "./ReviewColumns";

/**
 * PCLayout 固有の Props
 *
 * Context では取得できない、PCLayout 特有の機能用の Props
 */
interface PCLayoutProps {
    /** レイアウトクラス */
    matchLayoutClasses: string;

    /** 候補手の注釈（盤面表示用） */
    candidateNote: string | null;

    /** 棋譜/局面インポートのダイアログの開閉状態 */
    isImportDialogOpen: boolean;
    onImportDialogOpenChange: (open: boolean) => void;

    /** SFENインポート時のコールバック */
    importSfen: ImportSfenHandler;

    /** KIFインポート時のコールバック */
    importKif: ImportKifHandler;

    /** 局面が準備完了しているか */
    positionReady: boolean;

    /** 開発者モード */
    isDevMode: boolean;

    /** エンジンログ */
    eventLogs: EngineControllerEvent[];
    errorLogs: EngineControllerErrorLog[];
    engineErrorDetails?: Record<Player, EngineErrorDetails | null>;
    retryEngine: (side: Player) => Promise<void>;
    isRetrying?: Record<Player, boolean>;

    /** サイドバーの表示設定 */
    isDisplaySettingsOpen: boolean;
    onDisplaySettingsOpenChange: (open: boolean) => void;

    /** パス権設定ダイアログ */
    isPassRightsSettingsOpen: boolean;
    onPassRightsSettingsOpenChange: (open: boolean) => void;
    handlePassRightsSettingsChange: (settings: PassRightsSettings) => void;
    /** 棋譜検討モード: 対局設定サイドバーを非表示にする */
    reviewMode?: boolean;
    /** 棋譜検討モード時に左サイドバー位置に表示するコンテンツ */
    reviewLeftContent?: ReactNode;
    /** 棋譜検討モードの主な操作（「研究ノートで開く」） */
    reviewPrimaryAction?: ReactNode;
    /** 棋譜検討モードのほかの操作（「この局面から対局」など）。主な操作の下、対局情報の上に置く */
    reviewSecondaryActions?: ReactNode;
    /** 棋譜検討モード時に 3 カラムの上部へ全幅で表示するコンテンツ（観戦スコアボード等） */
    reviewTopContent?: ReactNode;
    onOpenAbout: () => void;
}

/**
 * PC版3カラムレイアウト
 */
export function PCLayout({
    matchLayoutClasses,
    candidateNote,
    isImportDialogOpen,
    onImportDialogOpenChange,
    importSfen,
    importKif,
    positionReady,
    isDevMode,
    eventLogs,
    errorLogs,
    engineErrorDetails,
    retryEngine,
    isRetrying,
    isDisplaySettingsOpen,
    onDisplaySettingsOpenChange,
    isPassRightsSettingsOpen,
    onPassRightsSettingsOpenChange,
    handlePassRightsSettingsChange,
    reviewMode,
    reviewLeftContent,
    reviewPrimaryAction,
    reviewSecondaryActions,
    reviewTopContent,
    onOpenAbout,
}: PCLayoutProps): ReactElement {
    // Context から状態を取得
    const matchSettings = useMatchSettings();

    // MatchSettingsContext から取得
    const { passRightsSettings, settingsLocked } = matchSettings;

    const { displaySettings, onDisplaySettingsChange } = useMatchState();

    return (
        <section
            className={
                reviewMode
                    ? reviewTopContent
                        ? VIEWER_SCOREBOARD_LAYOUT_CLASSES
                        : VIEWER_LAYOUT_CLASSES
                    : matchLayoutClasses
            }
        >
            {reviewMode ? (
                <ReviewColumns
                    leftContent={reviewLeftContent}
                    primaryAction={reviewPrimaryAction}
                    secondaryActions={reviewSecondaryActions}
                    topContent={reviewTopContent}
                    candidateNote={candidateNote}
                    onOpenAbout={onOpenAbout}
                />
            ) : (
                <div className="@container w-full">
                    <div className="flex flex-wrap items-start justify-center gap-4 py-2 @max-[960px]:[--local-board-width:410px] @max-[960px]:[--panel-width:310px] @max-[960px]:[--shogi-cell-size:40px]">
                        <PCBoardSection candidateNote={candidateNote} />
                        <PCKifuSection />
                        <div className="shrink-0 @min-[1380px]:order-first">
                            <LeftSidebar
                                displaySettingsOpen={isDisplaySettingsOpen}
                                onDisplaySettingsToggle={() =>
                                    onDisplaySettingsOpenChange(!isDisplaySettingsOpen)
                                }
                                displaySettingsPanel={
                                    isDisplaySettingsOpen ? (
                                        <DisplaySettingsPanel
                                            settings={displaySettings}
                                            onChange={onDisplaySettingsChange}
                                        />
                                    ) : null
                                }
                            />
                        </div>
                    </div>
                </div>
            )}

            {/* 棋譜/局面インポート（開発モードではエンジンログも） */}
            <ImportDialog open={isImportDialogOpen} onOpenChange={onImportDialogOpenChange}>
                <div className="flex flex-col gap-6">
                    {/* インポート */}
                    <KifuImportPanel
                        onImportSfen={importSfen}
                        onImportKif={importKif}
                        positionReady={positionReady}
                    />

                    {/* エンジンログ（開発モード） */}
                    {isDevMode && (
                        <EngineLogsPanel
                            eventLogs={eventLogs}
                            errorLogs={errorLogs}
                            engineErrorDetails={engineErrorDetails}
                            onRetry={retryEngine}
                            isRetrying={isRetrying}
                        />
                    )}
                </div>
            </ImportDialog>

            {/* 変則ルールダイアログ */}
            {passRightsSettings && (
                <PassRightsSettingsDialog
                    open={isPassRightsSettingsOpen}
                    onOpenChange={onPassRightsSettingsOpenChange}
                    passRightsSettings={passRightsSettings}
                    onChange={handlePassRightsSettingsChange}
                    settingsLocked={settingsLocked}
                />
            )}
        </section>
    );
}
