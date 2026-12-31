import { type SimpleMessageId, t } from "@shogi/i18n";
import {
    Button,
    ChoiceGroup,
    ListPageButton,
    ListRow,
    ListRows,
    ListRowText,
    listRowTargetClassName,
    PAGE_TITLE_CLASS,
    SECTION_TITLE_CLASS,
} from "@shogi/ui";
import { type ReactElement, useEffect, useRef, useState } from "react";
import type { JobSummary, ToolSummary } from "./api";
import { JobRow } from "./JobRow";
import { isActiveKind, type JobFilter, jobKind, matchesFilter, sortJobs } from "./jobState";
import { PlainDialog } from "./PlainDialog";
import {
    hasGenericEntry,
    TOOL_GROUPS,
    type ToolGroup,
    toolDisplayName,
    toolGroup,
    toolPurpose,
} from "./toolCatalog";
import type { ToolList } from "./toolList";
import { useNow } from "./useJobDetail";
import {
    isUnseenSettled,
    settledBreakdown,
    summarizeSettled,
    type ToolsOverview,
} from "./useToolsOverview";

interface ToolsHomeViewProps {
    overview: ToolsOverview;
    toolList: ToolList;
    onBackToLocal: () => void;
    onOpenSettings: () => void;
    /** `generic` は、専用の画面を持つツールを汎用のフォームで開く。 */
    onOpenTool: (tool: ToolSummary, screen?: "generic") => void;
    onOpenJob: (jobId: string) => void;
}

function StartList({
    tools,
    onOpenTool,
    loading,
    heading = true,
}: {
    tools: ToolSummary[];
    onOpenTool: (tool: ToolSummary, screen?: "generic") => void;
    loading: boolean;
    /** 見出しを出すか (ダイアログでは題が同じ言葉を言うので出さない)。 */
    heading?: boolean;
}): ReactElement {
    const groups = TOOL_GROUPS.map(({ group, label }) => ({
        group,
        label,
        tools: tools.filter((tool) => toolGroup(tool.name) === (group satisfies ToolGroup)),
        // 専用の画面を持つツールは、引数を全部並べたフォームもここから開ける。
        generic:
            group === "other"
                ? tools.filter((tool) => tool.available && hasGenericEntry(tool.name))
                : [],
    })).filter((entry) => entry.tools.length + entry.generic.length > 0);
    return (
        <section className="flex flex-col">
            {heading && (
                <h2 className={SECTION_TITLE_CLASS}>{t("desktop.toolsHome.startTitle")}</h2>
            )}
            {loading && (
                <p role="status" className="pt-3 text-sm text-wafuu-sumi-light">
                    {t("desktop.toolsHome.preparingMessage")}
                </p>
            )}
            {groups.map((entry) => (
                <div key={entry.group} className="flex flex-col">
                    <h3 className="px-2 pb-1 pt-3 text-xs text-wafuu-sumi-light">
                        {t(entry.label)}
                    </h3>
                    <ListRows>
                        {entry.tools.map((tool) => (
                            <ListRow key={tool.id}>
                                <button
                                    type="button"
                                    className={listRowTargetClassName}
                                    disabled={!tool.available}
                                    onClick={() => onOpenTool(tool)}
                                >
                                    <ListRowText
                                        title={toolDisplayName(tool.name)}
                                        meta={
                                            tool.available
                                                ? toolPurpose(tool.name, tool.about)
                                                : (tool.unavailable_reason ??
                                                  t("desktop.toolsHome.toolUnavailableMessage"))
                                        }
                                        className={tool.available ? undefined : "opacity-50"}
                                    />
                                </button>
                            </ListRow>
                        ))}
                        {entry.generic.map((tool) => (
                            <ListRow key={`generic:${tool.id}`}>
                                <button
                                    type="button"
                                    className={listRowTargetClassName}
                                    onClick={() => onOpenTool(tool, "generic")}
                                >
                                    <ListRowText
                                        title={t("desktop.toolsHome.genericEntryName", {
                                            name: toolDisplayName(tool.name),
                                        })}
                                        meta={t("desktop.toolsHome.genericEntryDescription")}
                                    />
                                </button>
                            </ListRow>
                        ))}
                    </ListRows>
                </div>
            ))}
        </section>
    );
}

const FILTERS: readonly { value: JobFilter; label: SimpleMessageId }[] = [
    { value: "all", label: "desktop.toolsHome.allFilterButton" },
    { value: "active", label: "desktop.toolsHome.activeFilterButton" },
    { value: "completed", label: "desktop.toolsHome.completedFilterButton" },
    { value: "trouble", label: "desktop.toolsHome.troubleFilterButton" },
];

/** ツールの入口とジョブの一覧。主役は右のジョブの一覧で、この画面に朱の主ボタンは置かない。 */
export function ToolsHomeView({
    overview,
    toolList,
    onBackToLocal,
    onOpenSettings,
    onOpenTool,
    onOpenJob,
}: ToolsHomeViewProps): ReactElement {
    const now = useNow();
    const [filter, setFilter] = useState<JobFilter>("all");
    const [startOpen, setStartOpen] = useState(false);
    const [awayJobs, setAwayJobs] = useState<JobSummary[]>([]);
    const [unseenIds, setUnseenIds] = useState<ReadonlySet<string>>(new Set());
    const acknowledged = useRef(false);

    // この画面を開いた時点の「まだ見ていない終了」を控えてから見た印を付ける。
    // 印 (金の点と知らせ) は、この画面を離れるまで出したままにする。
    const { loaded, jobs, awayJobs: pendingAway, markSeen, acknowledgeAway } = overview;
    useEffect(() => {
        if (!loaded || acknowledged.current) return;
        acknowledged.current = true;
        const unseen = jobs.filter(isUnseenSettled);
        setUnseenIds(new Set(unseen.map((job) => job.job_id)));
        setAwayJobs(pendingAway);
        markSeen(unseen.map((job) => job.job_id));
        acknowledgeAway();
    }, [loaded, jobs, pendingAway, markSeen, acknowledgeAway]);

    const sorted = sortJobs(overview.jobs);
    const counts: Record<JobFilter, number> = { all: 0, active: 0, completed: 0, trouble: 0 };
    for (const job of sorted) {
        const kind = jobKind(job);
        for (const { value } of FILTERS) if (matchesFilter(kind, value)) counts[value] += 1;
    }
    const visible = sorted.filter((job) => matchesFilter(jobKind(job), filter));
    const away = summarizeSettled(awayJobs);

    return (
        <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
                <Button variant="outline" size="sm" onClick={onBackToLocal}>
                    {t("desktop.toolsHome.backButton")}
                </Button>
                <div className="flex items-center gap-2">
                    {/* 1 列になる幅では「始める」を一覧の下へ送らず、ここから開く。 */}
                    <Button
                        variant="outline"
                        size="sm"
                        className="lg:hidden"
                        onClick={() => setStartOpen(true)}
                    >
                        {t("desktop.toolsHome.startNewButton")}
                    </Button>
                    <Button variant="outline" size="sm" onClick={onOpenSettings}>
                        {t("desktop.toolsHome.settingsButton")}
                    </Button>
                </div>
            </div>
            <h1 className={PAGE_TITLE_CLASS}>{t("desktop.toolsHome.title")}</h1>

            <div className="mt-1 grid items-start gap-x-10 gap-y-8 lg:grid-cols-[300px_minmax(0,1fr)]">
                <div className="flex flex-col gap-2 max-lg:hidden">
                    <StartList
                        loading={!toolList.settings && !toolList.error}
                        tools={toolList.tools}
                        onOpenTool={onOpenTool}
                    />
                    {toolList.error && (
                        <p role="alert" className="text-xs text-destructive">
                            {t("desktop.toolsHome.loadError", { detail: toolList.error })}
                        </p>
                    )}
                </div>

                <section className="flex min-w-0 flex-col gap-2.5">
                    <div className="flex min-h-10 flex-wrap items-center justify-between gap-x-4 gap-y-2">
                        <h2 className={SECTION_TITLE_CLASS}>{t("desktop.toolsHome.jobsTitle")}</h2>
                        {sorted.length > 0 && (
                            <ChoiceGroup
                                options={FILTERS.map(({ value, label }) => ({
                                    value,
                                    label:
                                        // 続きを読み込む前の数は全体の数でないので、件数を付けない。
                                        value === "all" || counts[value] === 0 || overview.hasMore
                                            ? t(label)
                                            : t("desktop.toolsHome.filterCountLabel", {
                                                  label: t(label),
                                                  count: counts[value],
                                              }),
                                }))}
                                value={filter}
                                onChange={setFilter}
                            />
                        )}
                    </div>
                    {away.count > 0 && (
                        <p className="flex items-center gap-2.5 rounded-md bg-wafuu-washi-warm px-3.5 py-2.5 text-sm text-wafuu-sumi">
                            <span
                                aria-hidden="true"
                                className="h-2 w-2 shrink-0 rounded-full bg-wafuu-kin shadow-indicator"
                            />
                            {t("desktop.toolsHome.unseenMessage", {
                                count: away.count,
                                breakdown: settledBreakdown(away),
                            })}
                        </p>
                    )}
                    {overview.error && (
                        <p role="alert" className="text-xs text-destructive">
                            {t("desktop.toolsHome.loadError", { detail: overview.error })}
                        </p>
                    )}
                    {overview.loaded && sorted.length === 0 ? (
                        <p className="border-t border-border pt-3 text-sm text-wafuu-sumi-light">
                            {t("desktop.toolsHome.emptyMessage")}
                        </p>
                    ) : visible.length === 0 && overview.loaded ? (
                        <p className="border-t border-border pt-3 text-sm text-wafuu-sumi-light">
                            {t("desktop.toolsHome.filterEmptyMessage")}
                        </p>
                    ) : (
                        <ListRows>
                            {visible.map((job) => (
                                <JobRow
                                    key={job.job_id}
                                    job={job}
                                    now={now}
                                    unseen={
                                        unseenIds.has(job.job_id) && !isActiveKind(jobKind(job))
                                    }
                                    onOpen={() => onOpenJob(job.job_id)}
                                />
                            ))}
                        </ListRows>
                    )}
                    {overview.hasMore && (
                        <div className="flex justify-center">
                            <ListPageButton
                                onClick={overview.loadMore}
                                disabled={overview.isLoadingMore}
                            >
                                {overview.isLoadingMore
                                    ? t("common.loadingMessage")
                                    : t("common.loadMoreButton")}
                            </ListPageButton>
                        </div>
                    )}
                </section>
            </div>
            <PlainDialog
                open={startOpen}
                onOpenChange={setStartOpen}
                title={t("desktop.toolsHome.startTitle")}
                className="flex max-h-[calc(100%-32px)] w-[min(480px,calc(100%-24px))] flex-col gap-2 overflow-y-auto"
            >
                <StartList
                    loading={!toolList.settings && !toolList.error}
                    tools={toolList.tools}
                    onOpenTool={onOpenTool}
                    heading={false}
                />
            </PlainDialog>
        </div>
    );
}
