import { t } from "@shogi/i18n";
import { Input } from "@shogi/ui";
import { type ReactElement, type ReactNode, useId } from "react";
import type { IssueView } from "./issueText";
import type { NnueNames } from "./nnueNames";
import { PreflightPanel } from "./PreflightPanel";
import { NarrowRunBar, RunConfirmDialog } from "./RunControl";
import type { JobLauncher } from "./useJobLauncher";

/** 引数の欄へ移る。畳んである節は、エラーがあれば開いている。 */
export function jumpToArg(argId: string): void {
    const row = document.getElementById(`tool-arg-${argId}`);
    if (!row) return;
    row.scrollIntoView({ block: "center" });
    row.querySelector<HTMLElement>("input, select, button")?.focus({ preventScroll: true });
}

/**
 * 設定の画面の割り方。左に設定、右に実行前の確認、1 列になる幅では下端に帯。
 * どのツールの設定の画面も (続きからの確認の画面も) これを使い、確認の欄・帯・最後の確かめの
 * 出し方と、エラーの数え方を同じにする。
 */
export function FormLayout({
    toolName,
    launcher,
    runLabel,
    errors,
    warnings,
    notices,
    pristine,
    title,
    defaultTitle,
    nnueNames,
    summary,
    onRetry,
    onTitleChange,
    children,
}: {
    toolName: string;
    launcher: JobLauncher;
    runLabel: string;
    /** 検証のエラー (画面の文にしたもの)。 */
    errors: readonly IssueView[];
    warnings: readonly IssueView[];
    /** 検証の外で見つけた、実行を止める問題の文。 */
    notices: readonly string[];
    /** 必須の項目がまだ空で、検証のエラーを数えない間か。 */
    pristine: boolean;
    title: string | null;
    defaultTitle: string;
    nnueNames: NnueNames;
    /** 読む・書くの前に置く、その画面に固有の要約。 */
    summary?: ReactNode;
    /** 評価関数・エンジンの設定を読めなかったときの、読み直し。 */
    onRetry?: () => void;
    onTitleChange: (title: string) => void;
    children: ReactNode;
}): ReactElement {
    const titleId = useId();
    return (
        <>
            <div className="mt-2 grid items-start gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_360px]">
                {children}
                <PreflightPanel
                    validation={launcher.validation}
                    errors={errors}
                    warnings={warnings}
                    nnueNames={nnueNames}
                    notices={notices}
                    pristine={pristine}
                    block={launcher.block}
                    runLabel={runLabel}
                    startError={launcher.startError}
                    unreadableJobId={launcher.unreadableJobId}
                    summary={summary}
                    onRetry={onRetry}
                    onRun={launcher.requestRun}
                    onJump={jumpToArg}
                    titleField={
                        <div className="flex flex-col gap-1 pb-1">
                            <label htmlFor={titleId} className="text-xs text-wafuu-sumi-light">
                                {t("desktop.toolsForm.titleLabel")}
                            </label>
                            <Input
                                id={titleId}
                                value={title ?? ""}
                                placeholder={defaultTitle}
                                onChange={(event) => onTitleChange(event.target.value)}
                                className="h-9 bg-background text-sm placeholder:text-wafuu-sumi-light/70"
                            />
                        </div>
                    }
                />
            </div>
            <NarrowRunBar
                launcher={launcher}
                runLabel={runLabel}
                errorCount={(pristine ? 0 : errors.length) + notices.length}
                warningCount={warnings.length}
            />
            <RunConfirmDialog launcher={launcher} toolName={toolName} />
        </>
    );
}
