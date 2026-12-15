import { type ReactElement, useState } from "react";
import { JobDetailView, type ToolFormRequest } from "./JobDetailView";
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
                        onOpenTool={(tool) =>
                            onNavigate({
                                mode: "tool-form",
                                request: {
                                    toolId: tool.id,
                                    values: {},
                                    title: null,
                                    parentJobId: null,
                                    resume: false,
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
