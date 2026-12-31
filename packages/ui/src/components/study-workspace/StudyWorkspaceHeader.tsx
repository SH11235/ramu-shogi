import { STUDY_LIMITS } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";
import { useRef, useState } from "react";
import { KifuKeyboardHelpButton } from "../KifuKeyboardHelp";
import { PlusIcon, SettingsIcon, ShareIcon } from "./StudyIcons";
import { StudySettingsSummary } from "./StudySettingsSummary";
import type { StudyAnalysisSettingsSummary } from "./useStudyAnalysis";

const HEADER_BUTTON_CLASS =
    "flex h-9 pointer-coarse:min-h-11 shrink-0 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-wafuu-sumi transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40";

function TitleInput({
    title,
    onCommit,
    disabled,
}: {
    title: string;
    onCommit: (title: string) => void;
    disabled: boolean;
}): ReactElement {
    const [draft, setDraft] = useState(title);
    // 欄を離れる処理は、やめた入力がまだ draft に残っている間に走る。
    const cancelledRef = useRef(false);
    const commit = (): void => {
        const next = Array.from(draft.trim()).slice(0, STUDY_LIMITS.titleLength).join("");
        if (next === "") {
            setDraft(title);
            return;
        }
        setDraft(next);
        if (next !== title) onCommit(next);
    };
    return (
        <input
            type="text"
            aria-label={t("study.workspaceHeader.titleInputLabel")}
            title={t("study.workspaceHeader.editTitleTooltip")}
            value={draft}
            readOnly={disabled}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => {
                // 編集できない間は、保存を試みない（入力は元に戻す）。
                if (disabled || cancelledRef.current) setDraft(title);
                else commit();
                cancelledRef.current = false;
            }}
            onKeyDown={(event) => {
                // 変換の確定・取り消しに使ったキーは、欄の操作にしない。
                if (event.nativeEvent.isComposing) return;
                if (event.key === "Enter") {
                    event.currentTarget.blur();
                } else if (event.key === "Escape") {
                    event.stopPropagation();
                    cancelledRef.current = true;
                    event.currentTarget.blur();
                }
            }}
            className="min-w-0 flex-1 truncate rounded-md border border-transparent bg-transparent px-1.5 py-0.5 font-display text-lg font-bold text-wafuu-sumi transition-colors hover:border-border focus:border-border focus:bg-background focus:outline-none focus:ring-2 focus:ring-ring md:text-xl"
        />
    );
}

/** PC・タブレットの表題の行（表題・共有・解析の設定）と、出典・保存先の行。 */
export function StudyWorkspaceHeader({
    navigation,
    title,
    locked,
    readOnly,
    onCommitTitle,
    onOpenShare,
    shareButtonId,
    onOpenNewNote,
    settingsSummary,
    onOpenSettings,
    metaRow,
}: {
    navigation?: ReactNode;
    title: string;
    locked: boolean;
    readOnly: boolean;
    onCommitTitle: (title: string) => void;
    /** 公開設定・共有リンクを開く。渡さなければ出さない（閲覧のみのノートなど）。 */
    onOpenShare?: () => void;
    /** 「共有」のボタンの id（ダイアログを閉じたとき、フォーカスを戻す先）。 */
    shareButtonId?: string;
    /** 「新しいノート」のモーダルを開く。渡さなければ出さない。 */
    onOpenNewNote?: () => void;
    settingsSummary: StudyAnalysisSettingsSummary;
    onOpenSettings: () => void;
    metaRow: ReactNode;
}): ReactElement {
    return (
        <header className="flex flex-col gap-1 border-b border-border pb-2">
            <div className="flex items-center gap-2">
                {navigation && (
                    <div className="shrink-0 border-r border-border pr-2">{navigation}</div>
                )}
                {readOnly ? (
                    <h1 className="min-w-0 flex-1 truncate font-display text-lg font-bold text-wafuu-sumi md:text-xl">
                        {title}
                    </h1>
                ) : (
                    <TitleInput
                        key={title}
                        title={title}
                        disabled={locked}
                        onCommit={onCommitTitle}
                    />
                )}
                {onOpenNewNote && (
                    <button
                        data-usage-action="study.new_note"
                        type="button"
                        onClick={onOpenNewNote}
                        aria-haspopup="dialog"
                        className={HEADER_BUTTON_CLASS}
                    >
                        <PlusIcon />
                        {t("study.workspaceHeader.newNoteButton")}
                    </button>
                )}
                {onOpenShare && (
                    <button
                        id={shareButtonId}
                        data-usage-action="study.share"
                        type="button"
                        onClick={onOpenShare}
                        aria-haspopup="dialog"
                        className={HEADER_BUTTON_CLASS}
                    >
                        <ShareIcon />
                        {t("study.workspaceHeader.shareButton")}
                    </button>
                )}
                <KifuKeyboardHelpButton />
                {/* 解析に使う評価関数とスレッド数は読みの強さを大きく左右するので、アイコンだけにせず
                    いまの値を見せ、押せば変えられるようにする。 */}
                {!readOnly && (
                    <button
                        data-usage-action="study.analysis_settings"
                        type="button"
                        onClick={onOpenSettings}
                        aria-haspopup="dialog"
                        disabled={locked}
                        title={t("study.workspaceHeader.settingsTooltip", {
                            ai: settingsSummary.aiName,
                            threads: settingsSummary.threads,
                        })}
                        className={cn(HEADER_BUTTON_CLASS, "max-w-[45%]")}
                    >
                        <SettingsIcon />
                        <span className="shrink-0">
                            {t("study.workspaceHeader.settingsButton")}
                        </span>
                        <StudySettingsSummary
                            summary={settingsSummary}
                            className={cn("font-medium", navigation && "max-lg:sr-only")}
                        />
                    </button>
                )}
            </div>
            {/* 出典・保存先は表題の下の行に置く（表題の行は、表題と解析の設定で使う）。 */}
            {metaRow}
        </header>
    );
}
