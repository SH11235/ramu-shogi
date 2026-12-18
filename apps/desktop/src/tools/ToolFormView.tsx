import { formatDateTime, t } from "@shogi/i18n";
import { Button, PAGE_TITLE_CLASS } from "@shogi/ui";
import { type ReactElement, useEffect, useState } from "react";
import type { ToolDescribe, ToolValues } from "./api";
import { useToolsRuntime } from "./client";
import { errorText } from "./errorText";
import { FormLayout } from "./FormLayout";
import {
    activeArgs,
    draftToValues,
    type FormDraft,
    type RestoreIssue,
    restoreDraft,
} from "./formModel";
import { groupIssues, type IssueView, warningViews } from "./issueText";
import type { ToolFormRequest } from "./JobDetailView";
import type { SavedEngineOptions } from "./matchModel";
import { nnueNamesOf } from "./nnueNames";
import {
    registeredEngineIds,
    withoutAddedEngineOptions,
    withoutSavedEngineOptions,
    withSavedEngineOptions,
} from "./savedEngineArgs";
import { ToolForm } from "./ToolForm";
import { toolDisplayName } from "./toolCatalog";
import { useEngineChoices } from "./useEngineChoices";
import { useEvaluatorResources } from "./useEvaluatorResources";
import { useJobLauncher } from "./useJobLauncher";
import { useNnues } from "./useNnues";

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

/** 設定の画面。左が引数定義から作るフォーム、右が実行前の確認。 */
export function ToolFormView({ request, onBack, onStarted }: ToolFormViewProps): ReactElement {
    const { client, host, now } = useToolsRuntime();
    const engines = useEngineChoices();
    const nnues = useNnues();
    const [loaded, setLoaded] = useState<Loaded | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [title, setTitle] = useState<string | null>(request.title);

    const { toolId, values: initialValues, savedEngineOptions: recorded } = request;
    useEffect(() => {
        let current = true;
        client
            .describeTool(toolId)
            .then(async (description) => {
                const describedArgs = activeArgs(description);
                // 実行したジョブの値には、登録済みのエンジンの保存済みのオプションが足されている。
                // そのまま欄に入れると、送るときにもう一度足されて重なり、後から変えた保存済みの値より
                // 古い値が優先されてしまう。ジョブの記録に足した分があればそれだけを外す。
                const exact = recorded && withoutAddedEngineOptions(initialValues, recorded);
                if (exact) return { description, describedArgs, stripped: exact };
                // 記録のない前のジョブは、読めたエンジンの今の保存済みのオプションの名前から推定して外す。
                const saved = new Map<string, SavedEngineOptions>();
                await Promise.all(
                    registeredEngineIds(initialValues, describedArgs).map((engineId) =>
                        host.engineOptions(engineId).then(
                            (options) => {
                                saved.set(engineId, options);
                            },
                            () => {},
                        ),
                    ),
                );
                return {
                    description,
                    describedArgs,
                    stripped: withoutSavedEngineOptions(initialValues, describedArgs, saved),
                };
            })
            .then(
                ({ description, describedArgs, stripped }) => {
                    if (!current) return;
                    const restored = restoreDraft(
                        stripped,
                        describedArgs,
                        description.capabilities.resume.args,
                    );
                    setLoaded({
                        description,
                        draft: restored.draft,
                        restoreIssues: restored.issues,
                    });
                },
                (error: unknown) => {
                    if (current) setLoadError(errorText(error));
                },
            );
        return () => {
            current = false;
        };
    }, [client, host, toolId, initialValues, recorded]);

    const args = loaded ? activeArgs(loaded.description) : [];
    const typed: ToolValues = loaded ? draftToValues(loaded.draft, args) : {};
    const engineIds = registeredEngineIds(typed, args);
    const resources = useEvaluatorResources([], engineIds);
    const expanded = withSavedEngineOptions(typed, args, resources.engineOptions);
    const values = expanded.values;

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

    const [missingOnly, setMissingOnly] = useState(false);
    // 必須の欄がまだ空なだけの間は、赤いエラーにせず主ボタンの隣の 1 行で促す。
    const pristine = Object.keys(typed).length === 0 || missingOnly;
    const mismatches = (loaded?.restoreIssues ?? []).filter((issue) => issue.kind === "mismatch");
    const dropped = (loaded?.restoreIssues ?? []).filter((issue) => issue.kind === "dropped");
    const engineFailure = engineIds.find((id) => resources.engineErrors.has(id));
    const launcher = useJobLauncher({
        toolId,
        values,
        enabled: loaded !== null && !expanded.loading,
        args,
        pristine,
        blocked:
            mismatches.length > 0 || expanded.invalid || engineFailure !== undefined
                ? "errors"
                : expanded.loading
                  ? "required"
                  : null,
        title: title?.trim() || defaultTitle,
        nnueIds: [],
        parentJobId: request.parentJobId,
        savedEngineOptions: expanded.added,
        onStarted,
    });
    const { validation } = launcher;
    const result = validation.response?.validation ?? null;
    const onlyMissing =
        validation.current &&
        result !== null &&
        result.errors.length > 0 &&
        result.errors.every((issue) => issue.code === "missing");
    if (onlyMissing !== missingOnly) setMissingOnly(onlyMissing);
    const issues = groupIssues(result?.errors ?? [], args, toolName);
    const notices = [
        ...(expanded.invalid ? [t("desktop.toolsMatch.optionInvalidProblem")] : []),
        ...(engineFailure !== undefined
            ? [
                  t("desktop.toolsEvaluator.engineOptionsError", {
                      detail: resources.engineErrors.get(engineFailure) ?? "",
                  }),
              ]
            : []),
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
    // 登録済みのエンジンを選んだ欄の下に、保存済みのオプションも渡すことを言う。
    const engineNotes: Record<string, string | undefined> = Object.fromEntries(
        args
            .filter((arg) => arg.ui.role === "engine_executable")
            .filter((arg) => registeredEngineIds({ [arg.id]: typed[arg.id] }, [arg]).length > 0)
            .map((arg) => [arg.id, t("desktop.toolsEvaluator.savedOptionsAddedNote")]),
    );
    const errorsByArg: Map<string, IssueView[]> = pristine ? new Map() : issues.byArg;

    return (
        <div className="flex flex-col gap-3">
            <div>
                <Button variant="outline" size="sm" onClick={onBack}>
                    {t("desktop.toolsForm.backButton")}
                </Button>
            </div>
            <header className="flex flex-col gap-1">
                <h1 className={PAGE_TITLE_CLASS}>{displayName}</h1>
                <p className="font-mono text-xs text-wafuu-sumi-light">{toolName}</p>
            </header>
            {loadError && (
                <p role="alert" className="text-sm text-destructive">
                    {t("desktop.toolsForm.loadError", { detail: loadError })}
                </p>
            )}
            {loaded && (
                <FormLayout
                    toolName={toolName}
                    launcher={launcher}
                    runLabel={t("desktop.toolsPreflight.runButton")}
                    errors={issues.all}
                    warnings={warningViews(result?.warnings ?? [], args)}
                    notices={notices}
                    pristine={pristine}
                    title={title}
                    defaultTitle={defaultTitle}
                    nnueNames={nnueNamesOf(nnues.nnues)}
                    onTitleChange={setTitle}
                >
                    <ToolForm
                        toolName={toolName}
                        args={args}
                        draft={loaded.draft}
                        values={typed}
                        errors={errorsByArg}
                        restoreIssues={mismatches}
                        engines={engines}
                        caveats={engineNotes}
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
                </FormLayout>
            )}
        </div>
    );
}
