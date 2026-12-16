import { t } from "@shogi/i18n";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    Button,
} from "@shogi/ui";
import type { ReactElement } from "react";
import { PathText } from "./PathText";
import type { RunBlock } from "./preflight";
import { argLabel, dangerText } from "./toolCatalog";
import type { JobLauncher } from "./useJobLauncher";

const BLOCK_HINTS = {
    starting: "desktop.toolsPreflight.runStartingHint",
    checking: "desktop.toolsPreflight.runCheckingHint",
    required: "desktop.toolsPreflight.runRequiredHint",
    restore: "desktop.toolsPreflight.runRestoreHint",
    errors: "desktop.toolsPreflight.runDisabledHint",
    failed: "desktop.toolsPreflight.runFailedHint",
    space: "desktop.toolsPreflight.runSpaceHint",
} as const satisfies Record<RunBlock, string>;

export function runBlockHint(block: RunBlock | null): string | null {
    return block ? t(BLOCK_HINTS[block]) : null;
}

/** 朱の主ボタン。押せないときは、理由を隣の 1 行で言う (呼ぶ側が `runBlockHint` を並べる)。 */
export function RunButton({
    label,
    block,
    className,
    onRun,
}: {
    label: string;
    block: RunBlock | null;
    className?: string;
    onRun: () => void;
}): ReactElement {
    return (
        <Button className={className} disabled={block !== null} onClick={onRun}>
            {label}
        </Button>
    );
}

/** 上書きされる出力と、有効にした元に戻せない操作を出して、実行の前に 1 回確かめる。 */
export function RunConfirmDialog({
    launcher,
    toolName,
}: {
    launcher: JobLauncher;
    toolName: string;
}): ReactElement {
    const targets = launcher.confirming;
    return (
        <AlertDialog
            open={targets !== null}
            onOpenChange={(open) => {
                if (!open) launcher.cancelConfirm();
            }}
        >
            <AlertDialogContent className="w-[min(520px,calc(100%-32px))]">
                <AlertDialogHeader>
                    <AlertDialogTitle>
                        {t("desktop.toolsPreflight.overwriteTitle")}
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                        {t("desktop.toolsPreflight.overwriteDescription")}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <ul className="flex flex-col gap-1 border-y border-border py-2 text-sm text-destructive">
                    {targets?.paths.map((path) => (
                        <li key={path} className="min-w-0">
                            <PathText path={path} />
                        </li>
                    ))}
                    {targets?.dangerArgs.map((arg) => (
                        <li key={arg.id}>
                            {t("desktop.toolsPreflight.dangerArgMessage", {
                                name: argLabel(toolName, arg),
                                danger: dangerText(arg.ui.dangers[0] ?? ""),
                            })}
                        </li>
                    ))}
                </ul>
                <AlertDialogFooter>
                    <AlertDialogCancel>
                        {t("desktop.toolsPreflight.backToFormButton")}
                    </AlertDialogCancel>
                    <AlertDialogAction
                        disabled={launcher.block !== null}
                        onClick={launcher.confirmRun}
                    >
                        {t("desktop.toolsPreflight.overwriteButton")}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}

/**
 * 1 列になる幅では確認の欄がフォームの下へ回るので、要約と主ボタンを下端に残す帯。
 * 要約を押すと確認の欄へ移る。
 */
export function NarrowRunBar({
    launcher,
    runLabel,
    errorCount,
    warningCount,
    onShowPanel,
}: {
    launcher: JobLauncher;
    runLabel: string;
    errorCount: number;
    warningCount: number;
    onShowPanel: () => void;
}): ReactElement {
    const summary = [
        errorCount > 0 ? t("desktop.toolsPreflight.errorsMessage", { count: errorCount }) : null,
        warningCount > 0
            ? t("desktop.toolsPreflight.warningsMessage", { count: warningCount })
            : null,
    ].filter((part) => part !== null);
    return (
        <div className="sticky bottom-0 -mx-4 flex items-center gap-3 border-t border-border bg-background px-4 py-2.5 lg:hidden">
            <button
                type="button"
                className="flex min-w-0 flex-1 flex-col items-start rounded-md text-left text-xs text-wafuu-sumi-light focus-visible:focus-ring"
                onClick={onShowPanel}
            >
                <span className="text-sm text-wafuu-sumi">{t("desktop.toolsPreflight.title")}</span>
                <span
                    className={
                        errorCount > 0
                            ? "text-destructive"
                            : warningCount > 0
                              ? "text-status-warning"
                              : undefined
                    }
                >
                    {summary.length > 0
                        ? summary.join(t("desktop.toolsFormat.listSeparator"))
                        : (runBlockHint(launcher.block) ??
                          t("desktop.toolsPreflight.readyMessage"))}
                </span>
            </button>
            <RunButton label={runLabel} block={launcher.block} onRun={launcher.requestRun} />
        </div>
    );
}
