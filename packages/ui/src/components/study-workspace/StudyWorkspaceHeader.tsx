import { STUDY_LIMITS } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import type { ReactElement, ReactNode } from "react";
import { useState } from "react";
import { PlusIcon, SettingsIcon, ShareIcon } from "./StudyIcons";
import { StudySettingsSummary } from "./StudySettingsSummary";
import type { StudyAnalysisSettingsSummary } from "./useStudyAnalysis";

const HEADER_BUTTON_CLASS =
    "flex h-10 shrink-0 items-center gap-2 rounded-md border border-border bg-background px-3 text-sm text-wafuu-sumi transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40";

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
            aria-label="研究ノートの表題"
            title="クリックして表題を編集"
            value={draft}
            readOnly={disabled}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => {
                // 編集できない間は、保存を試みない（入力は元に戻す）。
                if (disabled) setDraft(title);
                else commit();
            }}
            onKeyDown={(event) => {
                if (event.key === "Enter") {
                    event.currentTarget.blur();
                } else if (event.key === "Escape") {
                    setDraft(title);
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
    /** 「新しいノート」のモーダルを開く。渡さなければ出さない。 */
    onOpenNewNote?: () => void;
    settingsSummary: StudyAnalysisSettingsSummary;
    onOpenSettings: () => void;
    metaRow: ReactNode;
}): ReactElement {
    return (
        <header className="flex flex-col gap-1">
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
                        type="button"
                        onClick={onOpenNewNote}
                        aria-haspopup="dialog"
                        className={cn(HEADER_BUTTON_CLASS, navigation && "max-lg:px-2")}
                    >
                        <PlusIcon />
                        新しいノート
                    </button>
                )}
                {onOpenShare && (
                    <button
                        type="button"
                        onClick={onOpenShare}
                        aria-haspopup="dialog"
                        className={HEADER_BUTTON_CLASS}
                    >
                        <ShareIcon />
                        共有
                    </button>
                )}
                {/* 解析に使う評価関数とスレッド数は読みの強さを大きく左右するので、アイコンだけにせず
                    いまの値を見せ、押せば変えられるようにする。 */}
                {!readOnly && (
                    <button
                        type="button"
                        onClick={onOpenSettings}
                        aria-haspopup="dialog"
                        disabled={locked}
                        title={`${settingsSummary.aiName}・${settingsSummary.threads} スレッド`}
                        className={cn(HEADER_BUTTON_CLASS, "max-w-[45%]")}
                    >
                        <SettingsIcon />
                        <span className="text-xs text-muted-foreground">解析の設定</span>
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
