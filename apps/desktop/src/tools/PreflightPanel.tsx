import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { Button, SECTION_TITLE_CLASS } from "@shogi/ui";
import { type ReactElement, type ReactNode, useState } from "react";
import type { ValidateReport, ValidationPlan } from "./api";
import { type PlanInput, type PlanOutput, useToolsRuntime } from "./client";
import { errorText } from "./errorText";
import { formatBytes, formatCount } from "./format";
import { deferredText, type IssueView } from "./issueText";
import { type NnueNames, nnueDisplayText } from "./nnueNames";
import { PathText } from "./PathText";
import { PlainDialog } from "./PlainDialog";
import {
    freeSpaceEntry,
    overwrittenOutputs,
    preflightSectionId,
    type RunBlock,
    skippedOutputs,
    spaceShortages,
} from "./preflight";
import { RunButton, runBlockHint } from "./RunControl";
import type { ValidationState } from "./useValidation";

const INPUTS_SHOWN = 3;
const OUTPUTS_SHOWN = 3;

function freeSpaceFor(
    path: string | undefined,
    freeSpace: ValidateReport["free_space"],
): number | null {
    return freeSpaceEntry(path, freeSpace)?.available_bytes ?? null;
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
            return {
                text: t(
                    output.kind === "file"
                        ? "desktop.toolsPreflight.skipOutputMessage"
                        : "desktop.toolsPreflight.existingDirMessage",
                ),
                destructive: false,
            };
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

/** 見積もりの 1 行。量が分からないときも行を出して、そう言う (行の並びをどのツールでも同じにする)。 */
function Estimate({
    bytes,
    unknownText,
    free,
}: {
    bytes: number | null;
    /** 量が無いときの言葉。省くと「分かりません」。 */
    unknownText?: string;
    free?: number | null;
}): ReactElement {
    return (
        <p>
            {bytes === null ? (
                <span className="text-wafuu-sumi-light">
                    {unknownText ?? t("desktop.toolsPreflight.unknownValue")}
                </span>
            ) : (
                <span className="font-mono tabular-nums">
                    {t("desktop.toolsFormat.approxValue", { value: formatBytes(bytes) })}
                </span>
            )}
            {free != null && (
                <span
                    className={cn(
                        "ml-1.5 text-xs",
                        bytes !== null && free < bytes
                            ? "text-destructive"
                            : "text-wafuu-sumi-light",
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
    nnueNames,
}: {
    plan: ValidationPlan;
    freeSpace: ValidateReport["free_space"];
    nnueNames: NnueNames;
}): ReactElement {
    // 評価関数のファイルは呼び名で出す。進みの係数のファイルは、評価関数に付くものなので行にしない。
    const inputs: { input: PlanInput; name: string | null }[] = [];
    for (const input of new Map(plan.inputs.map((input) => [input.path, input])).values()) {
        const name = nnueDisplayText(input.path, nnueNames);
        if (name === null || /\.nnue$/.test(input.path)) inputs.push({ input, name });
    }
    const files = inputs.filter((entry) => entry.name === null);
    const shownInputs = inputs.slice(0, INPUTS_SHOWN);
    // ファイルごとの出力が並ぶツールでは、消える・断られる出力とフォルダを先に見せて、残りは件数にする。
    const rank = (output: PlanOutput) =>
        outputNote(output).destructive ? 0 : output.kind === "file" ? 2 : 1;
    const shownOutputs = [...plan.outputs]
        .sort((a, b) => rank(a) - rank(b))
        .slice(0, OUTPUTS_SHOWN);
    const hiddenInputs = inputs.length - shownInputs.length;
    const overwritten = overwrittenOutputs(plan).length;
    const skipped = skippedOutputs(plan).length;
    const usesTemp = plan.temp_dirs.length > 0 || plan.estimated_temp_bytes !== null;
    return (
        <dl className="grid tools-summary-columns gap-x-3 gap-y-2.5 text-sm text-wafuu-sumi">
            <Row label={t("desktop.toolsPreflight.readsLabel")}>
                {inputs.length === 0 && (
                    <p className="text-wafuu-sumi-light">
                        {t("desktop.toolsPreflight.nothingValue")}
                    </p>
                )}
                {shownInputs.map(({ input, name }) => {
                    const summary = inputSummary(input);
                    return (
                        <div key={input.path} className="min-w-0">
                            {name === null ? (
                                <PathText path={input.path} />
                            ) : (
                                <p className="break-words text-xs">
                                    {t("desktop.toolsPreflight.nnueInputValue", { name })}
                                </p>
                            )}
                            {summary && name === null && (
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
                {files.length > 1 && (
                    <p className="font-mono text-xs tabular-nums text-wafuu-sumi-light">
                        {t("desktop.toolsPreflight.inputsTotalMessage", {
                            count: formatCount(files.length),
                            bytes: formatBytes(
                                files.reduce((sum, entry) => sum + (entry.input.bytes ?? 0), 0),
                            ),
                        })}
                    </p>
                )}
                {plan.inputs_truncated && (
                    <p className="text-xs text-wafuu-sumi-light">
                        {t("desktop.toolsPreflight.inputsTruncatedMessage")}
                    </p>
                )}
            </Row>
            <div id={preflightSectionId("writes")} className="contents">
                <Row label={t("desktop.toolsPreflight.writesLabel")}>
                    {plan.outputs.length === 0 && (
                        <p className="text-wafuu-sumi-light">
                            {t("desktop.toolsPreflight.nothingValue")}
                        </p>
                    )}
                    {shownOutputs.map((output) => {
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
                    {plan.outputs.length > shownOutputs.length && (
                        <p className="text-xs text-wafuu-sumi-light">
                            {t("desktop.toolsPreflight.outputsTotalMessage", {
                                count: formatCount(plan.outputs.length),
                            })}
                        </p>
                    )}
                    {overwritten > 1 && (
                        <p className="text-xs text-destructive">
                            {t("desktop.toolsPreflight.overwriteCountMessage", {
                                count: formatCount(overwritten),
                            })}
                        </p>
                    )}
                    {skipped > 0 && (
                        <p className="text-xs text-wafuu-sumi">
                            {t("desktop.toolsPreflight.skipCountMessage", {
                                count: formatCount(skipped),
                            })}
                        </p>
                    )}
                </Row>
            </div>
            <Row label={t("desktop.toolsPreflight.outputSizeLabel")}>
                <Estimate
                    bytes={plan.estimated_output_bytes}
                    unknownText={
                        plan.outputs.length === 0
                            ? t("desktop.toolsPreflight.nothingValue")
                            : undefined
                    }
                    free={
                        plan.outputs.length === 0
                            ? null
                            : freeSpaceFor(plan.outputs[0]?.path, freeSpace)
                    }
                />
            </Row>
            <Row label={t("desktop.toolsPreflight.tempLabel")}>
                <Estimate
                    bytes={plan.estimated_temp_bytes}
                    unknownText={usesTemp ? undefined : t("desktop.toolsPreflight.notUsedValue")}
                    free={usesTemp ? freeSpaceFor(plan.temp_dirs[0], freeSpace) : null}
                />
            </Row>
            <Row label={t("desktop.toolsPreflight.memoryLabel")}>
                <Estimate bytes={plan.estimated_memory_bytes} />
            </Row>
        </dl>
    );
}

function IssueLine({
    issue,
    onJump,
}: {
    issue: IssueView;
    onJump?: (argId: string) => void;
}): ReactElement {
    const target = issue.argIds[0];
    return (
        <li className="flex flex-col">
            {onJump && target ? (
                <button
                    type="button"
                    className="rounded-md text-left underline-offset-2 hover:underline focus-visible:focus-ring"
                    onClick={() => onJump(target)}
                >
                    {issue.text}
                </button>
            ) : (
                <span>{issue.text}</span>
            )}
            {issue.detail && (
                <details className="wrap-anywhere text-xs text-wafuu-sumi-light">
                    <summary className="cursor-pointer">
                        {t("desktop.toolsIssue.toolNoticeLabel")}
                    </summary>
                    {issue.detail}
                </details>
            )}
        </li>
    );
}

interface PreflightPanelProps {
    validation: ValidationState;
    /** 検証のエラー (画面の文にしたもの)。押すと該当の欄へ移る。 */
    errors: readonly IssueView[];
    /** 検証の注意 (画面の文にしたもの)。 */
    warnings: readonly IssueView[];
    /** 評価関数の id → 呼び名。読むもの・書くものの中の評価関数のファイルを、呼び名で出す。 */
    nnueNames: NnueNames;
    /** 検証の外で見つけた、実行を止める問題の文 (前の設定から戻せなかった値など)。 */
    notices: readonly string[];
    /** 必須の項目がまだ空の、開いたばかりのフォームか。エラーとして数えずに、入力を促す。 */
    pristine: boolean;
    block: RunBlock | null;
    runLabel: string;
    startError: string | null;
    /** 開始を断った理由が、記録を読めないジョブにあるときの、そのジョブの id。 */
    unreadableJobId: string | null;
    /** 主ボタンの直前に置く行 (ジョブの名前)。 */
    titleField: ReactNode;
    /** 読む・書くの前に置く、その画面に固有の要約 (対局の組み合わせなど)。 */
    summary?: ReactNode;
    /** `notices` の問題を、設定を変えずに確かめ直す操作 (評価関数・エンジンの設定を読めなかったとき)。 */
    onRetry?: () => void;
    onRun: () => void;
    onJump: (argId: string) => void;
}

/**
 * 実行前の確認。読むもの・書くもの・見積もりと、検証の結果を並べ、朱の主ボタンをここに 1 つ置く。
 * 上書きなどの最後の確かめは、呼ぶ側が「実行する」の後に出す。
 */
export function PreflightPanel({
    validation,
    errors,
    warnings,
    nnueNames,
    notices,
    pristine,
    block,
    runLabel,
    startError,
    unreadableJobId,
    titleField,
    summary,
    onRetry,
    onRun,
    onJump,
}: PreflightPanelProps): ReactElement {
    const { client } = useToolsRuntime();
    const [showCommand, setShowCommand] = useState(false);
    const [revealError, setRevealError] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);
    const response = validation.response;
    const result = response?.validation ?? null;
    const conflicts = response?.conflicts ?? [];
    const showErrors = !pristine && errors.length > 0;
    const deferred = result?.deferred_checks ?? [];
    const plan = result?.ok ? result.plan : null;
    // 直す所を上の赤い文が言っているときは、ボタンの下に同じ理由を重ねない。
    const hint = block === "errors" && notices.length > 0 ? null : runBlockHint(block);
    const command = (response?.argv ?? []).join(" ");
    const shortages = result?.ok ? spaceShortages(plan, response?.free_space ?? []) : [];

    return (
        <aside className="flex flex-col gap-3.5 rounded-md bg-wafuu-washi-warm p-5 lg:sticky lg:top-4">
            <h2 className={SECTION_TITLE_CLASS}>{t("desktop.toolsPreflight.title")}</h2>
            {summary}
            {hasPlanContent(plan) ? (
                <PlanView
                    plan={plan}
                    freeSpace={response?.free_space ?? []}
                    nnueNames={nnueNames}
                />
            ) : (
                !summary && (
                    <p className="text-sm text-wafuu-sumi-light">
                        {t(
                            block === "errors"
                                ? "desktop.toolsPreflight.emptyErrorsMessage"
                                : "desktop.toolsPreflight.emptyMessage",
                        )}
                    </p>
                )
            )}
            {(showErrors ||
                notices.length > 0 ||
                shortages.length > 0 ||
                conflicts.length > 0 ||
                validation.error ||
                warnings.length > 0 ||
                deferred.length > 0) && (
                <div
                    id={preflightSectionId("issues")}
                    className="flex scroll-mt-4 flex-col gap-2.5 border-t border-border pt-3 text-sm text-wafuu-sumi"
                >
                    {validation.error && (
                        <div className="flex flex-col items-start gap-1.5">
                            <p role="alert" className="text-destructive">
                                {t("desktop.toolsPreflight.validateError", {
                                    detail: validation.error,
                                })}
                            </p>
                            <Button variant="outline" size="sm" onClick={validation.revalidate}>
                                {t("desktop.toolsPreflight.revalidateButton")}
                            </Button>
                        </div>
                    )}
                    {notices.map((notice) => (
                        <p key={notice} role="alert" className="text-destructive">
                            {notice}
                        </p>
                    ))}
                    {onRetry && (
                        <Button
                            variant="outline"
                            size="sm"
                            className="self-start"
                            onClick={onRetry}
                        >
                            {t("desktop.toolsPreflight.revalidateButton")}
                        </Button>
                    )}
                    {shortages.map((shortage) => (
                        <div key={shortage.path} role="alert" className="text-destructive">
                            <p>
                                {t("desktop.toolsPreflight.spaceShortMessage", {
                                    needed: formatBytes(shortage.neededBytes),
                                    available: formatBytes(shortage.availableBytes),
                                })}
                            </p>
                            <PathText path={shortage.path} />
                        </div>
                    ))}
                    {showErrors && (
                        <div>
                            <p className="font-semibold text-destructive">
                                {t("desktop.toolsPreflight.errorsMessage", {
                                    count: errors.length,
                                })}
                            </p>
                            <ul className="flex flex-col gap-1">
                                {errors.map((issue) => (
                                    <IssueLine key={issue.key} issue={issue} onJump={onJump} />
                                ))}
                            </ul>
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
                    {warnings.length > 0 && (
                        <div>
                            <p className="font-semibold text-status-warning">
                                {t("desktop.toolsPreflight.warningsMessage", {
                                    count: warnings.length,
                                })}
                            </p>
                            <ul className="flex flex-col gap-1">
                                {warnings.map((warning) => (
                                    <IssueLine key={warning.key} issue={warning} />
                                ))}
                            </ul>
                        </div>
                    )}
                    {deferred.length > 0 && (
                        <p className="text-xs text-wafuu-sumi-light">
                            {t("desktop.toolsPreflight.deferredMessage", {
                                items: deferred
                                    .map(deferredText)
                                    .join(t("desktop.toolsFormat.listSeparator")),
                            })}
                        </p>
                    )}
                </div>
            )}
            <div
                id={preflightSectionId("run")}
                className="flex scroll-mt-4 flex-col gap-2 border-t border-border pt-3.5"
            >
                {titleField}
                {/* 1 列になる幅では、主ボタンは下端の帯の 1 つだけにする (朱を 2 つ並べない)。 */}
                <RunButton
                    label={runLabel}
                    block={block}
                    className="w-full max-lg:hidden"
                    onRun={onRun}
                />
                {hint && <p className="text-xs text-wafuu-sumi-light max-lg:hidden">{hint}</p>}
                {startError && (
                    <p role="alert" className="text-xs text-destructive">
                        {startError}
                    </p>
                )}
                {startError && unreadableJobId !== null && (
                    <Button
                        variant="outline"
                        size="sm"
                        className="self-start"
                        onClick={() => {
                            client
                                .revealPath(unreadableJobId, "job_dir", null)
                                .catch((error: unknown) => setRevealError(errorText(error)));
                        }}
                    >
                        {t("desktop.toolsJob.openJobDirButton")}
                    </Button>
                )}
                {revealError && (
                    <p role="alert" className="text-xs text-destructive">
                        {t("desktop.toolsJob.revealError", { detail: revealError })}
                    </p>
                )}
                <Button
                    variant="outline"
                    className="w-full"
                    disabled={!validation.current}
                    onClick={() => {
                        setCopied(false);
                        setShowCommand(true);
                    }}
                >
                    {t("desktop.toolsPreflight.showCommandButton")}
                </Button>
            </div>

            <PlainDialog
                open={showCommand}
                onOpenChange={setShowCommand}
                title={t("desktop.toolsPreflight.commandTitle")}
                className="flex w-[min(720px,calc(100%-24px))] flex-col gap-4"
            >
                <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words border-t border-border pt-3 font-mono text-xs leading-normal text-wafuu-sumi">
                    {command}
                </pre>
                <div className="flex items-center gap-3">
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                            void navigator.clipboard.writeText(command).then(
                                () => setCopied(true),
                                () => setCopied(false),
                            );
                        }}
                    >
                        {t("desktop.toolsPreflight.copyCommandButton")}
                    </Button>
                    {copied && (
                        <span role="status" className="text-xs text-wafuu-sumi-light">
                            {t("desktop.toolsPreflight.copiedMessage")}
                        </span>
                    )}
                </div>
            </PlainDialog>
        </aside>
    );
}
