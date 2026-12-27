import { formatDateTime, type SimpleMessageId, t } from "@shogi/i18n";
import { Button, PAGE_TITLE_CLASS } from "@shogi/ui";
import { type ReactElement, useEffect, useState } from "react";
import type { JobDetail, ToolDescribe, ToolValues } from "./api";
import { useToolsRuntime } from "./client";
import { errorText } from "./errorText";
import { FormLayout } from "./FormLayout";
import { formatCount, formatProgressFigure, progressUnitLabel } from "./format";
import { activeArgs, resumeArgValues } from "./formModel";
import { GensfenLockNote, hasLockedLog } from "./GensfenLockNote";
import { groupIssues, warningViews } from "./issueText";
import type { ToolFormRequest } from "./JobDetailView";
import { JobSettings } from "./JobSettings";
import { nnueNamesOf } from "./nnueNames";
import { toolDisplayName } from "./toolCatalog";
import { useJobLauncher } from "./useJobLauncher";
import { useNnues } from "./useNnues";

/**
 * 開始が、出力先に残った印・同じ出力先を使うほかの実行のせいで断られたときの失敗の code。
 * 二重押しや閉じる途中の断りでは、印を手で消す案内を出さない。
 */
const LOCK_START_CODES: ReadonlySet<string> = new Set([
    "validationFailed",
    "outputConflict",
    "jobActive",
]);

/** 続きからで何が起きるかの 1 文。ツールごとに、続きの決まり方が違う。 */
const RESUME_MESSAGES: Record<string, SimpleMessageId> = {
    gensfen: "desktop.toolsGensfen.resumeMessage",
    rescore_psv: "desktop.toolsData.rescoreResumeMessage",
};

interface Loaded {
    description: ToolDescribe;
    parent: JobDetail | null;
}

/**
 * 止まったジョブの続きからの確認の画面。前回と同じ設定をそのまま送るので、設定の欄は出さず、
 * 前回の設定・どこまで済んでいるか・実行前の確認だけを出す (続きの途中で条件を変えると、
 * 前半と後半で中身の違う出力になる)。
 */
export function ResumeFormView({
    request,
    onBack,
    onStarted,
}: {
    request: ToolFormRequest;
    onBack: () => void;
    onStarted: (jobId: string) => void;
}): ReactElement {
    const { client, now } = useToolsRuntime();
    const nnues = useNnues();
    const [loaded, setLoaded] = useState<Loaded | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [title, setTitle] = useState<string | null>(request.title);

    const { toolId, parentJobId } = request;
    useEffect(() => {
        let current = true;
        const parent =
            parentJobId === null
                ? Promise.resolve(null)
                : client.getJob(parentJobId).catch(() => null);
        Promise.all([client.describeTool(toolId), parent]).then(
            ([description, found]) => {
                if (current) setLoaded({ description, parent: found });
            },
            (error: unknown) => {
                if (current) setLoadError(errorText(error));
            },
        );
        return () => {
            current = false;
        };
    }, [client, toolId, parentJobId]);

    const toolName = loaded?.description.tool ?? toolId.replace(/^[a-z]+:/, "");
    const displayName = toolDisplayName(toolName);
    const args = loaded ? activeArgs(loaded.description) : [];
    const resume = loaded ? resumeArgValues(request.values, loaded.description) : null;
    const values: ToolValues = resume?.valid ? request.values : {};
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
    const launcher = useJobLauncher({
        toolId,
        values,
        enabled: loaded !== null && resume?.valid === true,
        args,
        pristine: false,
        blocked: resume !== null && !resume.valid ? "restore" : null,
        title: title?.trim() || defaultTitle,
        nnueIds: loaded?.parent?.request.resources.nnue_ids ?? [],
        parentJobId,
        savedEngineOptions: request.savedEngineOptions,
        onStarted,
    });

    const header = (
        <>
            <div>
                <Button variant="outline" size="sm" onClick={onBack}>
                    {t("desktop.toolsForm.backButton")}
                </Button>
            </div>
            <header className="flex flex-col gap-1">
                <h1 className={PAGE_TITLE_CLASS}>{displayName}</h1>
                <p className="flex flex-wrap items-center gap-x-3 text-xs text-wafuu-sumi-light">
                    <span className="font-mono">{toolName}</span>
                    <span>{t("desktop.toolsForm.resumeMessage")}</span>
                </p>
            </header>
        </>
    );
    if (!loaded) {
        return (
            <div className="flex flex-col gap-3">
                {header}
                {loadError && (
                    <p role="alert" className="text-sm text-destructive">
                        {t("desktop.toolsForm.loadError", { detail: loadError })}
                    </p>
                )}
            </div>
        );
    }

    const result = launcher.validation.response?.validation ?? null;
    const grouped = groupIssues(result?.errors ?? [], args, toolName);
    // 前の実行の印で断られたエラーは、案内と同じ言葉で言う (ツールの文は補足に残る)。
    const issues = {
        ...grouped,
        all: grouped.all.map((issue) =>
            hasLockedLog(issue.detail ?? issue.text)
                ? { ...issue, text: t("desktop.toolsGensfen.lockRefusedMessage") }
                : issue,
        ),
    };
    // 前の実行の印は、ふつう開始のときに自動で外れる。手で消す案内は、検証か開始が印のせいで
    // 通らなかったときにだけ出す。
    const lockRefused =
        (result?.errors ?? []).some((issue) => hasLockedLog(issue.message)) ||
        (toolName === "gensfen" &&
            launcher.startErrorCode !== null &&
            LOCK_START_CODES.has(launcher.startErrorCode));
    const outDir = typeof request.values.out_dir === "string" ? request.values.out_dir : null;
    const notices =
        resume !== null && !resume.valid ? [t("desktop.toolsForm.resumeInvalidMessage")] : [];
    const shownValues = Object.fromEntries(
        Object.entries(request.values).filter(
            ([id]) => !loaded.description.capabilities.resume.args.includes(id),
        ),
    );
    const done = loaded.parent?.progress ?? null;
    // ファイルごとに「済み」を決めるツールは、書きかけのファイルをやり直すので、済んだファイルの数で言う。
    const parentMetrics = loaded.parent?.status?.metrics ?? {};
    const filesDone =
        parentMetrics.files_finished !== undefined && parentMetrics.files_total !== undefined
            ? { finished: parentMetrics.files_finished, total: parentMetrics.files_total }
            : null;
    const names = nnueNamesOf(nnues.nnues);

    return (
        <div className="flex flex-col gap-3">
            {header}
            <FormLayout
                toolName={toolName}
                launcher={launcher}
                runLabel={t("desktop.toolsPreflight.resumeRunButton")}
                errors={issues.all}
                warnings={warningViews(result?.warnings ?? [], args)}
                notices={notices}
                pristine={false}
                title={title}
                defaultTitle={defaultTitle}
                nnueNames={names}
                onTitleChange={setTitle}
            >
                <div className="flex min-w-0 flex-col gap-5">
                    <div className="flex flex-col gap-1.5">
                        <p className="text-sm text-wafuu-sumi">
                            {t(
                                RESUME_MESSAGES[toolName] ??
                                    "desktop.toolsForm.resumeLockedMessage",
                            )}
                        </p>
                        {filesDone ? (
                            <p className="text-sm text-wafuu-sumi">
                                {t("desktop.toolsForm.resumeDoneLabel")}
                                <span className="ml-2 font-mono font-semibold tabular-nums">
                                    {t("desktop.toolsFormat.progressOfTotalValue", {
                                        completed: formatCount(filesDone.finished),
                                        total: formatCount(filesDone.total),
                                    })}
                                </span>
                                <span className="ml-1 text-xs text-wafuu-sumi-light">
                                    {progressUnitLabel("files")}
                                </span>
                            </p>
                        ) : (
                            done && (
                                <p className="text-sm text-wafuu-sumi">
                                    {t("desktop.toolsForm.resumeDoneLabel")}
                                    <span className="ml-2 font-mono font-semibold tabular-nums">
                                        {formatProgressFigure(done)}
                                    </span>
                                    <span className="ml-1 text-xs text-wafuu-sumi-light">
                                        {progressUnitLabel(done.unit)}
                                    </span>
                                </p>
                            )
                        )}
                    </div>
                    {request.unlocks && !lockRefused && (
                        <p className="text-sm text-wafuu-sumi">
                            {t("desktop.toolsForm.resumeUnlocksMessage")}
                        </p>
                    )}
                    {lockRefused && (
                        <GensfenLockNote
                            jobId={parentJobId}
                            outDir={outDir}
                            onRecheck={launcher.validation.revalidate}
                        />
                    )}
                    <JobSettings
                        title={t("desktop.toolsGensfen.resumeSettingsTitle")}
                        toolName={toolName}
                        values={shownValues}
                        description={loaded.description}
                        nnueNames={names}
                    />
                </div>
            </FormLayout>
        </div>
    );
}
