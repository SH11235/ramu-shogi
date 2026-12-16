import { formatDateTime, t } from "@shogi/i18n";
import { Button, Input, PAGE_TITLE_CLASS } from "@shogi/ui";
import { type ReactElement, useEffect, useId, useRef, useState } from "react";
import { argFieldId } from "./ArgField";
import type { ToolDescribe, ToolValues } from "./api";
import { useToolsRuntime } from "./client";
import { errorText } from "./errorText";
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
import { PreflightPanel } from "./PreflightPanel";
import { NarrowRunBar, RunConfirmDialog } from "./RunControl";
import { ToolForm } from "./ToolForm";
import { toolDisplayName } from "./toolCatalog";
import { useEngineChoices } from "./useEngineChoices";
import { useJobLauncher } from "./useJobLauncher";

interface ToolFormViewProps {
    request: ToolFormRequest;
    onBack: () => void;
    /** ジョブが始まった。ジョブの詳細へ移る。 */
    onStarted: (jobId: string) => void;
}

interface Loaded {
    description: ToolDescribe;
    draft: FormDraft;
    /** 前の設定から戻せなかった値。欄を直すか空にすると、その欄の分が消える。 */
    restoreIssues: RestoreIssue[];
}

/** 引数の欄へ移る。畳んである節は、エラーがあれば開いている。 */
export function jumpToArg(argId: string): void {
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
    const panel = useRef<HTMLElement>(null);

    const { toolId, values: initialValues } = request;
    useEffect(() => {
        let current = true;
        client.describeTool(toolId).then(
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
                if (current) setLoadError(errorText(error));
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

    const pristine = Object.keys(values).length === 0;
    const mismatches = (loaded?.restoreIssues ?? []).filter((issue) => issue.kind === "mismatch");
    const dropped = (loaded?.restoreIssues ?? []).filter((issue) => issue.kind === "dropped");
    const resumeInvalid = resume !== null && !resume.valid;
    const launcher = useJobLauncher({
        toolId,
        values,
        enabled: loaded !== null,
        args,
        pristine,
        blocked: mismatches.length > 0 || resumeInvalid ? "restore" : null,
        title: title?.trim() || defaultTitle,
        nnueIds: [],
        parentJobId: request.parentJobId,
        onStarted,
    });
    const { validation } = launcher;
    const result = validation.response?.validation ?? null;
    const issues = groupIssues(result?.errors ?? [], args, toolName);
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
                            block={launcher.block}
                            runLabel={runLabel}
                            startError={launcher.startError}
                            unreadableJobId={launcher.unreadableJobId}
                            onRun={launcher.requestRun}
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
                    <NarrowRunBar
                        launcher={launcher}
                        runLabel={runLabel}
                        errorCount={pristine ? 0 : issues.all.length}
                        warningCount={warningViews(result?.warnings ?? []).length}
                        onShowPanel={() => panel.current?.scrollIntoView({ block: "start" })}
                    />
                </>
            )}
            <RunConfirmDialog launcher={launcher} toolName={toolName} />
        </div>
    );
}
