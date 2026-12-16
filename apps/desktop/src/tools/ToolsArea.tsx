import { type ReactElement, useState } from "react";
import { JobDetailView, type ToolFormRequest } from "./JobDetailView";
import { MatchFormView } from "./MatchFormView";
import { ToolFormView } from "./ToolFormView";
import { ToolsHomeView } from "./ToolsHomeView";
import { ToolsSettingsDialog } from "./ToolsSettingsDialog";
import { useToolList } from "./toolList";
import type { ToolsOverview } from "./useToolsOverview";

export type ToolsView =
    | { mode: "tools" }
    | { mode: "tool-form"; request: ToolFormRequest }
    | { mode: "tool-job"; jobId: string };

interface ToolsAreaProps {
    view: ToolsView;
    overview: ToolsOverview;
    onNavigate: (view: ToolsView) => void;
    onBackToLocal: () => void;
    /** 最初からツールの設定を開いておく (見本の描画用)。 */
    initialSettingsOpen?: boolean;
}

/** 対局評価は、続きからでも汎用のフォームの指定でもなければ、専用の画面で開く。 */
function usesMatchScreen(request: ToolFormRequest): boolean {
    return (
        request.toolId.replace(/^[a-z]+:/, "") === "tournament" &&
        request.screen !== "generic" &&
        !request.resume
    );
}

/** ツールの 3 つの画面 (入口と一覧・設定・ジョブの詳細) の切り替え。 */
export function ToolsArea({
    view,
    overview,
    onNavigate,
    onBackToLocal,
    initialSettingsOpen = false,
}: ToolsAreaProps): ReactElement {
    const toolList = useToolList();
    const [settingsOpen, setSettingsOpen] = useState(initialSettingsOpen);
    const backToTools = () => {
        overview.refresh();
        onNavigate({ mode: "tools" });
    };

    switch (view.mode) {
        case "tool-job":
            return (
                <JobDetailView
                    key={view.jobId}
                    jobId={view.jobId}
                    onBack={backToTools}
                    onOpenForm={(request) => onNavigate({ mode: "tool-form", request })}
                    onSeen={(jobId) => overview.markSeen([jobId])}
                />
            );
        case "tool-form":
            if (usesMatchScreen(view.request)) {
                return (
                    <MatchFormView
                        request={view.request}
                        onBack={backToTools}
                        onStarted={(jobId) => {
                            overview.refresh();
                            onNavigate({ mode: "tool-job", jobId });
                        }}
                        onOpenGeneric={(values) =>
                            onNavigate({
                                mode: "tool-form",
                                request: { ...view.request, values, screen: "generic" },
                            })
                        }
                    />
                );
            }
            return (
                <ToolFormView
                    request={view.request}
                    onBack={backToTools}
                    onStarted={(jobId) => {
                        overview.refresh();
                        onNavigate({ mode: "tool-job", jobId });
                    }}
                />
            );
        case "tools":
            return (
                <>
                    <ToolsHomeView
                        overview={overview}
                        toolList={toolList}
                        onBackToLocal={onBackToLocal}
                        onOpenSettings={() => setSettingsOpen(true)}
                        onOpenTool={(tool, screen) =>
                            onNavigate({
                                mode: "tool-form",
                                request: {
                                    toolId: tool.id,
                                    values: {},
                                    title: null,
                                    parentJobId: null,
                                    resume: false,
                                    screen,
                                },
                            })
                        }
                        onOpenJob={(jobId) => onNavigate({ mode: "tool-job", jobId })}
                    />
                    <ToolsSettingsDialog
                        open={settingsOpen}
                        onOpenChange={setSettingsOpen}
                        toolList={toolList}
                    />
                </>
            );
    }
}
