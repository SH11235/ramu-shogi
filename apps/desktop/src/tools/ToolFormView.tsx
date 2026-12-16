import { formatDateTime, t } from "@shogi/i18n";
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
    Input,
    PAGE_TITLE_CLASS,
} from "@shogi/ui";
import { type ReactElement, useEffect, useId, useRef, useState } from "react";
import { argFieldId } from "./ArgField";
import { useToolsRuntime } from "./client";
import { errorCode, errorDetail } from "./format";
import {
    activeArgs,
    draftToValues,
    type FormDraft,
    type RestoreIssue,
    restoreDraft,
    resumeArgValues,
} from "./formModel";
import { groupIssues, warningViews } from "./issueText";
import type { ToolFormRequest } from "./JobDetailView";
import { PathText } from "./PathText";
import { PreflightPanel } from "./PreflightPanel";
import { type ConfirmTargets, confirmTargets, needsConfirm, runBlock } from "./preflight";
import { RunButton, runBlockHint } from "./RunControl";
import { acquireStart } from "./startGate";
import { ToolForm } from "./ToolForm";
import { argLabel, dangerText, toolDisplayName } from "./toolCatalog";
import type { ToolDescription, ToolValues } from "./types";
import { useEngineChoices } from "./useEngineChoices";
import { useValidation } from "./useValidation";

interface ToolFormViewProps {
    request: ToolFormRequest;
    onBack: () => void;
    /** ジョブが始まった。ジョブの詳細へ移る。 */
    onStarted: (jobId: string) => void;
}

interface Loaded {
    description: ToolDescription;
    draft: FormDraft;
    /** 前の設定から戻せなかった値。欄を直すか空にすると、その欄の分が消える。 */
    restoreIssues: RestoreIssue[];
}

/** 引数の欄へ移る。畳んである節は、エラーがあれば開いている。 */
function jumpToArg(argId: string): void {
    const row = document.getElementById(argFieldId(argId));
    if (!row) return;
    row.scrollIntoView({ block: "center" });
    row.querySelector<HTMLElement>("input, select, button")?.focus({ preventScroll: true });
}

/** 設定の画面。左が引数定義から作るフォーム、右が実行前の確認。 */
export function ToolFormView({ request, onBack, onStarted }: ToolFormViewProps): ReactElement {
    const { client, now } = useToolsRuntime();
    const engines = useEngineChoices();
    const titleId = useId();
    const [loaded, setLoaded] = useState<Loaded | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [title, setTitle] = useState<string | null>(request.title);
    const [starting, setStarting] = useState(false);
    const [startError, setStartError] = useState<string | null>(null);
    const [confirm, setConfirm] = useState<{ key: string; targets: ConfirmTargets } | null>(null);
    const panel = useRef<HTMLElement>(null);
    const mounted = useRef(false);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);

    const { toolId, values: initialValues } = request;
    useEffect(() => {
        let current = true;
        client.tools_describe({ toolId }).then(
            (description) => {
                if (!current) return;
                const restored = restoreDraft(
                    initialValues,
                    activeArgs(description),
                    description.capabilities.resume.args,
                );
                setLoaded({ description, draft: restored.draft, restoreIssues: restored.issues });
            },
            (error: unknown) => {
                if (current) setLoadError(errorDetail(error));
            },
        );
        return () => {
            current = false;
        };
    }, [client, toolId, initialValues]);

    const args = loaded ? activeArgs(loaded.description) : [];
    const resume =
        loaded && request.resume ? resumeArgValues(request.values, loaded.description) : null;
    const values: ToolValues = loaded
        ? { ...draftToValues(loaded.draft, args), ...(resume?.values ?? {}) }
        : {};
    const validation = useValidation(toolId, values, loaded !== null);

    const toolName = loaded?.description.tool ?? toolId.replace(/^[a-z]+:/, "");
    const displayName = toolDisplayName(toolName);
    const defaultTitle = t("desktop.toolsForm.defaultTitleValue", {
        tool: displayName,
        date: formatDateTime(now(), {
            month: "numeric",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
        }),
    });

    const result = validation.response?.validation ?? null;
    const issues = groupIssues(result?.errors ?? [], args, toolName);
    const pristine = Object.keys(values).length === 0;
    const mismatches = (loaded?.restoreIssues ?? []).filter((issue) => issue.kind === "mismatch");
    const dropped = (loaded?.restoreIssues ?? []).filter((issue) => issue.kind === "dropped");
    const resumeInvalid = resume !== null && !resume.valid;
    const block = runBlock({
        validation,
        pristine,
        restoreBlocked: mismatches.length > 0 || resumeInvalid,
        starting,
    });
    const notices = [
        ...(resumeInvalid ? [t("desktop.toolsForm.resumeInvalidMessage")] : []),
        ...(dropped.length > 0
            ? [
                  t("desktop.toolsForm.restoreDroppedMessage", {
                      names: dropped
                          .map((issue) => issue.argId)
                          .join(t("desktop.toolsFormat.listSeparator")),
                  }),
              ]
            : []),
    ];
    const runLabel = t(
        request.resume
            ? "desktop.toolsPreflight.resumeRunButton"
            : "desktop.toolsPreflight.runButton",
    );

    const start = (confirmedOverwrites: string[], key: string) => {
        // 確かめた入力と、今から送る入力が同じで、その入力への検証が通っているときだけ送る。
        if (block !== null || key !== validation.key) return;
        const release = acquireStart(client);
        if (!release) {
            setStartError(t("desktop.toolsPreflight.startPendingMessage"));
            return;
        }
        setStarting(true);
        setStartError(null);
        client
            .tools_job_start({
                toolId,
                values,
                title: title?.trim() || defaultTitle,
                confirmedOverwrites,
                uses: { nnueIds: [] },
                parentJobId: request.parentJobId,
            })
            .then(
                (started) => {
                    release();
                    if (mounted.current) onStarted(started.job_id);
                },
                (error: unknown) => {
                    release();
                    if (!mounted.current) return;
                    setStartError(
                        errorCode(error) === "overwriteNotConfirmed"
                            ? t("desktop.toolsPreflight.overwriteChangedMessage")
                            : t("desktop.toolsPreflight.startError", {
                                  detail: errorDetail(error),
                              }),
                    );
                    setStarting(false);
                    setConfirm(null);
                    // 検証の後に出力ができた、などで断られたときに、今の状態で確認を作り直す。
                    validation.revalidate();
                },
            );
    };

    const requestRun = () => {
        if (block !== null) return;
        const targets = confirmTargets(result?.plan ?? null, values, args);
        if (needsConfirm(targets)) setConfirm({ key: validation.key, targets });
        else start([], validation.key);
    };

    const confirming = confirm !== null && confirm.key === validation.key ? confirm : null;
    const errorCount = pristine ? 0 : issues.all.length;
    const warningCount = warningViews(result?.warnings ?? []).length;
    const barSummary = [
        errorCount > 0 ? t("desktop.toolsPreflight.errorsMessage", { count: errorCount }) : null,
        warningCount > 0
            ? t("desktop.toolsPreflight.warningsMessage", { count: warningCount })
            : null,
    ].filter((part) => part !== null);

    return (
        <div className="flex flex-col gap-3">
            <div>
                <Button variant="outline" size="sm" onClick={onBack}>
                    {t("desktop.toolsForm.backButton")}
                </Button>
            </div>
            <header className="flex flex-col gap-1">
                <h1 className={PAGE_TITLE_CLASS}>{displayName}</h1>
                <p className="flex flex-wrap items-center gap-x-3 text-xs text-wafuu-sumi-light">
                    <span className="font-mono">{toolName}</span>
                    {request.resume && <span>{t("desktop.toolsForm.resumeMessage")}</span>}
                </p>
            </header>
            {loadError && (
                <p role="alert" className="text-sm text-destructive">
                    {t("desktop.toolsForm.loadError", { detail: loadError })}
                </p>
            )}
            {loaded && (
                <>
                    <div className="mt-2 grid items-start gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_360px]">
                        <ToolForm
                            toolName={toolName}
                            args={args}
                            draft={loaded.draft}
                            values={values}
                            errors={pristine ? new Map() : issues.byArg}
                            restoreIssues={mismatches}
                            engines={engines}
                            onDraftChange={(draft, changedId) =>
                                setLoaded({
                                    ...loaded,
                                    draft,
                                    restoreIssues: loaded.restoreIssues.filter(
                                        (issue) => issue.argId !== changedId,
                                    ),
                                })
                            }
                        />
                        <PreflightPanel
                            panelRef={panel}
                            validation={validation}
                            errors={issues.all}
                            notices={notices}
                            pristine={pristine}
                            block={block}
                            runLabel={runLabel}
                            startError={startError}
                            onRun={requestRun}
                            onJump={jumpToArg}
                            titleField={
                                <div className="flex flex-col gap-1 pb-1">
                                    <label
                                        htmlFor={titleId}
                                        className="text-xs text-wafuu-sumi-light"
                                    >
                                        {t("desktop.toolsForm.titleLabel")}
                                    </label>
                                    <Input
                                        id={titleId}
                                        value={title ?? ""}
                                        placeholder={defaultTitle}
                                        onChange={(event) => setTitle(event.target.value)}
                                        className="h-9 bg-background text-sm placeholder:text-wafuu-sumi-light/70"
                                    />
                                </div>
                            }
                        />
                    </div>
                    {/* 1 列になる幅では確認の欄がフォームの下へ回るので、要約と主ボタンを下端に残す。 */}
                    <div className="sticky bottom-0 -mx-4 flex items-center gap-3 border-t border-border bg-background px-4 py-2.5 lg:hidden">
                        <button
                            type="button"
                            className="flex min-w-0 flex-1 flex-col items-start rounded-md text-left text-xs text-wafuu-sumi-light focus-visible:focus-ring"
                            onClick={() => panel.current?.scrollIntoView({ block: "start" })}
                        >
                            <span className="text-sm text-wafuu-sumi">
                                {t("desktop.toolsPreflight.title")}
                            </span>
                            <span
                                className={
                                    errorCount > 0
                                        ? "text-destructive"
                                        : warningCount > 0
                                          ? "text-status-warning"
                                          : undefined
                                }
                            >
                                {barSummary.length > 0
                                    ? barSummary.join(t("desktop.toolsFormat.listSeparator"))
                                    : (runBlockHint(block) ??
                                      t("desktop.toolsPreflight.readyMessage"))}
                            </span>
                        </button>
                        <RunButton label={runLabel} block={block} onRun={requestRun} />
                    </div>
                </>
            )}

            <AlertDialog
                open={confirming !== null}
                onOpenChange={(open) => {
                    if (!open) setConfirm(null);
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
                        {confirming?.targets.paths.map((path) => (
                            <li key={path} className="min-w-0">
                                <PathText path={path} />
                            </li>
                        ))}
                        {confirming?.targets.dangerArgs.map((arg) => (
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
                            disabled={block !== null}
                            onClick={() => {
                                if (confirming) start(confirming.targets.paths, confirming.key);
                            }}
                        >
                            {t("desktop.toolsPreflight.overwriteButton")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
