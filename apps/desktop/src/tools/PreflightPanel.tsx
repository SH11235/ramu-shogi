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
    Dialog,
    DialogClose,
    DialogContent,
    DialogHeader,
    DialogTitle,
    SECTION_TITLE_CLASS,
} from "@shogi/ui";
import { type ReactElement, type ReactNode, useState } from "react";
import { formatBytes, formatCount } from "./format";
import { PathText } from "./PathText";
import type { PlanInput, PlanOutput, ValidateResponse, ValidationPlan } from "./types";
import type { ValidationState } from "./useValidation";

const INPUTS_SHOWN = 3;

/** 実行すると元の中身が残らない出力 (実行の前に 1 回確かめる対象)。 */
export function overwrittenOutputs(plan: ValidationPlan | null): PlanOutput[] {
    return (plan?.outputs ?? []).filter(
        (output) => output.exists && output.on_existing === "overwrite",
    );
}

function refusedOutputs(plan: ValidationPlan | null): PlanOutput[] {
    return (plan?.outputs ?? []).filter(
        (output) => output.exists && output.on_existing === "refuse",
    );
}

/** パスが載っている場所の空き。いちばん深く一致する置き場のものを使う。 */
function freeSpaceFor(
    path: string | undefined,
    freeSpace: ValidateResponse["free_space"],
): number | null {
    if (!path) return freeSpace.length === 1 ? freeSpace[0].available_bytes : null;
    const match = freeSpace
        .filter((entry) => path === entry.path || path.startsWith(entry.path.replace(/\/?$/, "/")))
        .sort((a, b) => b.path.length - a.path.length)[0];
    return match?.available_bytes ?? null;
}

function inputSummary(input: PlanInput): string | null {
    if (input.bytes !== null && input.records !== null) {
        return t("desktop.toolsPreflight.inputSummaryMessage", {
            bytes: formatBytes(input.bytes),
            records: formatCount(input.records),
        });
    }
    return input.bytes !== null ? formatBytes(input.bytes) : null;
}

function outputNote(output: PlanOutput): { text: string; destructive: boolean } {
    if (!output.exists) {
        return { text: t("desktop.toolsPreflight.newOutputMessage"), destructive: false };
    }
    switch (output.on_existing) {
        case "resume":
            return { text: t("desktop.toolsPreflight.resumeOutputMessage"), destructive: false };
        case "skip":
            return { text: t("desktop.toolsPreflight.skipOutputMessage"), destructive: false };
        case "refuse":
            return { text: t("desktop.toolsPreflight.refuseOutputMessage"), destructive: true };
        default:
            return { text: t("desktop.toolsPreflight.overwriteOutputMessage"), destructive: true };
    }
}

function Row({ label, children }: { label: string; children: ReactNode }): ReactElement {
    return (
        <div className="contents">
            <dt className="text-xs leading-5 text-wafuu-sumi-light">{label}</dt>
            <dd className="flex min-w-0 flex-col gap-1.5">{children}</dd>
        </div>
    );
}

function Estimate({ bytes, free }: { bytes: number; free: number | null }): ReactElement {
    return (
        <p>
            <span className="font-mono tabular-nums">
                {t("desktop.toolsFormat.approxValue", { value: formatBytes(bytes) })}
            </span>
            {free !== null && (
                <span
                    className={cn(
                        "ml-1.5 text-xs",
                        free < bytes ? "text-destructive" : "text-wafuu-sumi-light",
                    )}
                >
                    {t("desktop.toolsPreflight.freeSpaceMessage", { value: formatBytes(free) })}
                </span>
            )}
        </p>
    );
}

function hasPlanContent(plan: ValidationPlan | null): plan is ValidationPlan {
    if (!plan) return false;
    return (
        plan.inputs.length > 0 ||
        plan.outputs.length > 0 ||
        plan.estimated_memory_bytes !== null ||
        plan.estimated_temp_bytes !== null ||
        plan.estimated_output_bytes !== null
    );
}

function PlanView({
    plan,
    freeSpace,
}: {
    plan: ValidationPlan;
    freeSpace: ValidateResponse["free_space"];
}): ReactElement {
    const shownInputs = plan.inputs.slice(0, INPUTS_SHOWN);
    const hiddenInputs = plan.inputs.length - shownInputs.length;
    return (
        <dl className="grid grid-cols-[4.75rem_minmax(0,1fr)] gap-x-3 gap-y-2.5 text-sm text-wafuu-sumi">
            {plan.inputs.length > 0 && (
                <Row label={t("desktop.toolsPreflight.readsLabel")}>
                    {shownInputs.map((input) => {
                        const summary = inputSummary(input);
                        return (
                            <div key={input.path} className="min-w-0">
                                <PathText path={input.path} />
                                {summary && (
                                    <p className="font-mono text-xs tabular-nums text-wafuu-sumi-light">
                                        {summary}
                                    </p>
                                )}
                            </div>
                        );
                    })}
                    {hiddenInputs > 0 && (
                        <p className="text-xs text-wafuu-sumi-light">
                            {t("desktop.toolsPreflight.moreItemsMessage", { count: hiddenInputs })}
                        </p>
                    )}
                    {plan.inputs_truncated && (
                        <p className="text-xs text-wafuu-sumi-light">
                            {t("desktop.toolsPreflight.inputsTruncatedMessage")}
                        </p>
                    )}
                </Row>
            )}
            {plan.outputs.length > 0 && (
                <Row label={t("desktop.toolsPreflight.writesLabel")}>
                    {plan.outputs.map((output) => {
                        const note = outputNote(output);
                        return (
                            <div
                                key={output.path}
                                className={cn("min-w-0", note.destructive && "text-destructive")}
                            >
                                <PathText path={output.path} />
                                <p
                                    className={cn(
                                        "text-xs",
                                        !note.destructive && "text-wafuu-sumi-light",
                                    )}
                                >
                                    {note.text}
                                </p>
                            </div>
                        );
                    })}
                </Row>
            )}
            {plan.estimated_memory_bytes !== null && (
                <Row label={t("desktop.toolsPreflight.memoryLabel")}>
                    <Estimate bytes={plan.estimated_memory_bytes} free={null} />
                </Row>
            )}
            {plan.estimated_temp_bytes !== null && (
                <Row label={t("desktop.toolsPreflight.tempLabel")}>
                    <Estimate
                        bytes={plan.estimated_temp_bytes}
                        free={freeSpaceFor(plan.temp_dirs[0], freeSpace)}
                    />
                </Row>
            )}
            {plan.estimated_output_bytes !== null && (
                <Row label={t("desktop.toolsPreflight.outputSizeLabel")}>
                    <Estimate
                        bytes={plan.estimated_output_bytes}
                        free={freeSpaceFor(plan.outputs[0]?.path, freeSpace)}
                    />
                </Row>
            )}
        </dl>
    );
}

interface PreflightPanelProps {
    validation: ValidationState;
    /** 欄に結び付かないエラーの文 (欄に結び付くものは、その欄の直下に出す)。 */
    generalErrors: readonly string[];
    /** 必須の項目がまだ空の、開いたばかりのフォームか。エラーとして数えずに、入力を促す。 */
    pristine: boolean;
    resume: boolean;
    starting: boolean;
    startError: string | null;
    onRun: (confirmedOverwrites: string[]) => void;
}

/**
 * 実行前の確認。読むもの・書くもの・見積もりと、検証の結果を並べ、朱の主ボタンをここに 1 つ置く。
 * 上書きがあるときだけ、押した後にもう 1 回確かめる。
 */
export function PreflightPanel({
    validation,
    generalErrors,
    pristine,
    resume,
    starting,
    startError,
    onRun,
}: PreflightPanelProps): ReactElement {
    const [confirming, setConfirming] = useState(false);
    const [showCommand, setShowCommand] = useState(false);
    const response = validation.response;
    const result = response?.validation ?? null;
    const errorCount = result?.errors.length ?? 0;
    const conflicts = response?.conflicts ?? [];
    const refused = refusedOutputs(result?.plan ?? null);
    const overwrites = overwrittenOutputs(result?.plan ?? null);
    const blocked = !result?.ok || conflicts.length > 0 || refused.length > 0;
    const canRun = !validation.checking && !validation.error && !blocked && !starting;
    const showErrors = !pristine && errorCount > 0;

    const hint = canRun
        ? null
        : validation.checking || !response
          ? t("desktop.toolsPreflight.runCheckingHint")
          : pristine
            ? t("desktop.toolsPreflight.runRequiredHint")
            : blocked
              ? t("desktop.toolsPreflight.runDisabledHint")
              : null;

    const plan = result?.plan ?? null;

    return (
        <aside className="flex flex-col gap-3.5 rounded-md bg-wafuu-washi-warm p-5 lg:sticky lg:top-4">
            <h2 className={SECTION_TITLE_CLASS}>{t("desktop.toolsPreflight.title")}</h2>
            {hasPlanContent(plan) ? (
                <PlanView plan={plan} freeSpace={response?.free_space ?? []} />
            ) : (
                <p className="text-sm text-wafuu-sumi-light">
                    {t("desktop.toolsPreflight.emptyMessage")}
                </p>
            )}
            {(showErrors ||
                conflicts.length > 0 ||
                validation.error ||
                (result && (result.warnings.length > 0 || result.deferred_checks.length > 0))) && (
                <div className="flex flex-col gap-2 border-t border-border pt-3 text-sm">
                    {validation.error && (
                        <p role="alert" className="text-destructive">
                            {t("desktop.toolsPreflight.validateError", {
                                detail: validation.error,
                            })}
                        </p>
                    )}
                    {showErrors && (
                        <div className="text-destructive">
                            <p className="font-semibold">
                                {t("desktop.toolsPreflight.errorsMessage", { count: errorCount })}
                            </p>
                            {generalErrors.map((message) => (
                                <p key={message}>{message}</p>
                            ))}
                        </div>
                    )}
                    {conflicts.map((conflict) => (
                        <div
                            key={`${conflict.job_id}:${conflict.path}`}
                            className="text-destructive"
                        >
                            <p>
                                {t("desktop.toolsPreflight.conflictMessage", {
                                    title: conflict.title,
                                })}
                            </p>
                            <PathText path={conflict.path} />
                        </div>
                    ))}
                    {result && result.warnings.length > 0 && (
                        <div className="text-status-warning">
                            <p className="font-semibold">
                                {t("desktop.toolsPreflight.warningsMessage", {
                                    count: result.warnings.length,
                                })}
                            </p>
                            {result.warnings.map((warning) => (
                                <p key={warning.message}>{warning.message}</p>
                            ))}
                        </div>
                    )}
                    {result && result.deferred_checks.length > 0 && (
                        <div className="text-xs text-wafuu-sumi-light">
                            <p>{t("desktop.toolsPreflight.deferredTitle")}</p>
                            <ul className="list-disc pl-4">
                                {result.deferred_checks.map((check) => (
                                    <li key={check.code}>{check.message}</li>
                                ))}
                            </ul>
                        </div>
                    )}
                </div>
            )}
            <div className="flex flex-col gap-2">
                <Button
                    className="w-full"
                    disabled={!canRun}
                    onClick={() => {
                        if (overwrites.length > 0) setConfirming(true);
                        else onRun([]);
                    }}
                >
                    {t(
                        resume
                            ? "desktop.toolsPreflight.resumeRunButton"
                            : "desktop.toolsPreflight.runButton",
                    )}
                </Button>
                {hint && <p className="text-xs text-wafuu-sumi-light">{hint}</p>}
                {startError && (
                    <p role="alert" className="text-xs text-destructive">
                        {t("desktop.toolsPreflight.startError", { detail: startError })}
                    </p>
                )}
                <Button
                    variant="outline"
                    className="w-full"
                    disabled={!response}
                    onClick={() => setShowCommand(true)}
                >
                    {t("desktop.toolsPreflight.showCommandButton")}
                </Button>
            </div>

            <AlertDialog open={confirming} onOpenChange={setConfirming}>
                <AlertDialogContent className="w-[min(520px,calc(100%-32px))]">
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {t("desktop.toolsPreflight.overwriteTitle")}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            {t("desktop.toolsPreflight.overwriteDescription")}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <ul className="flex flex-col gap-1 border-y border-border py-2 text-destructive">
                        {overwrites.map((output) => (
                            <li key={output.path} className="min-w-0">
                                <PathText path={output.path} />
                            </li>
                        ))}
                    </ul>
                    <AlertDialogFooter>
                        <AlertDialogCancel>
                            {t("desktop.toolsPreflight.backToFormButton")}
                        </AlertDialogCancel>
                        <AlertDialogAction
                            onClick={() => onRun(overwrites.map((output) => output.path))}
                        >
                            {t("desktop.toolsPreflight.overwriteButton")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            <Dialog open={showCommand} onOpenChange={setShowCommand}>
                <DialogContent className="flex w-[min(720px,calc(100%-24px))] flex-col gap-4">
                    <DialogHeader className="flex-row items-center justify-between gap-3">
                        <DialogTitle>{t("desktop.toolsPreflight.commandTitle")}</DialogTitle>
                        <DialogClose asChild>
                            <Button variant="ghost" size="sm">
                                {t("common.closeButton")}
                            </Button>
                        </DialogClose>
                    </DialogHeader>
                    <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-all border-t border-border pt-3 font-mono text-xs leading-normal text-wafuu-sumi">
                        {(response?.argv ?? []).join(" ")}
                    </pre>
                </DialogContent>
            </Dialog>
        </aside>
    );
}
