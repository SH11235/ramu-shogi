import { formatDateTime, t } from "@shogi/i18n";
import { Button, Input, PAGE_TITLE_CLASS } from "@shogi/ui";
import { type ReactElement, useEffect, useId, useState } from "react";
import { useToolsRuntime } from "./client";
import { errorDetail } from "./format";
import { activeArgs, draftToValues, type FormDraft, groupIssues, valuesToDraft } from "./formModel";
import type { ToolFormRequest } from "./JobDetailView";
import { PreflightPanel } from "./PreflightPanel";
import { ToolForm } from "./ToolForm";
import { toolDisplayName } from "./toolCatalog";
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
}

/** 続きから実行のときに画面が自分で付ける引数 (フォームには並べない)。 */
function resumeValues(request: ToolFormRequest, description: ToolDescription): ToolValues {
    if (!request.resume) return {};
    const values: ToolValues = {};
    for (const id of description.capabilities.resume.args) {
        const value = request.values[id];
        if (value !== undefined) values[id] = value;
    }
    return values;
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

    const { toolId, values: initialValues } = request;
    useEffect(() => {
        let current = true;
        client.tools_describe({ toolId }).then(
            (description) => {
                if (!current) return;
                setLoaded({
                    description,
                    draft: valuesToDraft(initialValues, activeArgs(description)),
                });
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
    const values: ToolValues = loaded
        ? { ...draftToValues(loaded.draft, args), ...resumeValues(request, loaded.description) }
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

    const issues = groupIssues(validation.response?.validation.errors ?? [], args);
    const pristine = Object.keys(values).length === 0;

    const start = (confirmedOverwrites: string[]) => {
        if (starting) return;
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
                (started) => onStarted(started.job_id),
                (error: unknown) => {
                    setStartError(errorDetail(error));
                    setStarting(false);
                },
            );
    };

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
                <div className="mt-2 grid items-start gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_360px]">
                    <ToolForm
                        toolName={toolName}
                        args={args}
                        draft={loaded.draft}
                        values={values}
                        errors={pristine ? new Map() : issues.byArg}
                        engines={engines}
                        onDraftChange={(draft) => setLoaded({ ...loaded, draft })}
                        leading={
                            <div className="grid gap-x-3 gap-y-1 border-l-2 border-l-transparent pl-2.5 sm:grid-cols-[13.75rem_minmax(0,1fr)_4.75rem]">
                                <label
                                    htmlFor={titleId}
                                    className="flex min-h-9 items-center text-sm text-wafuu-sumi-light"
                                >
                                    {t("desktop.toolsForm.titleLabel")}
                                </label>
                                <Input
                                    id={titleId}
                                    value={title ?? ""}
                                    placeholder={defaultTitle}
                                    onChange={(event) => setTitle(event.target.value)}
                                    className="h-9 max-w-md bg-background text-sm"
                                />
                            </div>
                        }
                    />
                    <PreflightPanel
                        validation={validation}
                        generalErrors={issues.general}
                        pristine={pristine}
                        resume={request.resume}
                        starting={starting}
                        startError={startError}
                        onRun={start}
                    />
                </div>
            )}
        </div>
    );
}
