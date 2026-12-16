import { cn } from "@shogi/design-system";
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
import { formatBytes } from "./format";
import { PathText } from "./PathText";
import {
    leadSection,
    type PreflightLead,
    preflightLead,
    preflightSectionId,
    type RunBlock,
} from "./preflight";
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
            <AlertDialogContent className="flex max-h-[calc(100dvh-32px)] w-[min(520px,calc(100%-32px))] flex-col">
                <AlertDialogHeader>
                    <AlertDialogTitle>
                        {t("desktop.toolsPreflight.overwriteTitle")}
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                        {t("desktop.toolsPreflight.overwriteDescription", {
                            count: (targets?.paths.length ?? 0) + (targets?.dangerArgs.length ?? 0),
                        })}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                {/* 対象が多くても、確かめるボタンが窓の外へ出ないように、一覧だけを送って見せる。 */}
                <ul className="flex min-h-12 flex-col gap-1 overflow-y-auto border-y border-border py-2 text-sm text-destructive">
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

function leadText(lead: PreflightLead, startError: string | null): string {
    switch (lead.kind) {
        case "start_error":
            return startError ?? "";
        case "errors":
            return t("desktop.toolsPreflight.errorsMessage", { count: lead.count });
        case "refused":
            return t("desktop.toolsPreflight.refuseOutputMessage");
        case "conflict":
            return t("desktop.toolsPreflight.conflictLeadMessage");
        case "space":
            return t("desktop.toolsPreflight.spaceShortMessage", {
                needed: formatBytes(lead.shortage.neededBytes),
                available: formatBytes(lead.shortage.availableBytes),
            });
        case "block":
            return runBlockHint(lead.block) ?? "";
        case "overwrite":
            return t("desktop.toolsPreflight.overwriteLeadMessage", { count: lead.count });
        case "warnings":
            return t("desktop.toolsPreflight.warningsMessage", { count: lead.count });
        case "ready":
            return t("desktop.toolsPreflight.readyMessage");
    }
}

const LEAD_TONES: Record<PreflightLead["kind"], string | undefined> = {
    start_error: "text-destructive",
    errors: "text-destructive",
    refused: "text-destructive",
    conflict: "text-destructive",
    space: "text-destructive",
    overwrite: "text-destructive",
    warnings: "text-status-warning",
    block: undefined,
    ready: undefined,
};

/**
 * 1 列になる幅では確認の欄がフォームの下へ回るので、今いちばん大事な 1 つと主ボタンを下端に残す帯。
 * 文を押すと、確認の欄の該当の所へ移る。この幅の主ボタンはここの 1 つだけ。
 */
export function NarrowRunBar({
    launcher,
    runLabel,
    errorCount,
    warningCount,
}: {
    launcher: JobLauncher;
    runLabel: string;
    /** 確認の欄に出しているエラーの件数。 */
    errorCount: number;
    warningCount: number;
}): ReactElement {
    const lead = preflightLead({
        validation: launcher.validation,
        errorCount,
        warningCount,
        block: launcher.block,
        startError: launcher.startError,
    });
    return (
        <div className="sticky bottom-0 -mx-4 flex items-center gap-3 border-t border-border bg-background px-4 py-2.5 lg:hidden">
            <button
                type="button"
                className="flex min-w-0 flex-1 flex-col items-start rounded-md text-left text-xs text-wafuu-sumi-light focus-visible:focus-ring"
                onClick={() =>
                    document
                        .getElementById(preflightSectionId(leadSection(lead)))
                        ?.scrollIntoView({ block: "center" })
                }
            >
                <span className="text-sm text-wafuu-sumi">{t("desktop.toolsPreflight.title")}</span>
                <span className={cn("line-clamp-2", LEAD_TONES[lead.kind])}>
                    {leadText(lead, launcher.startError)}
                </span>
            </button>
            <RunButton
                label={runLabel}
                block={launcher.block}
                className="shrink-0"
                onRun={launcher.requestRun}
            />
        </div>
    );
}
