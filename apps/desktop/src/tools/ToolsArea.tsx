import { type ReactElement, useState } from "react";
import { DataFormView } from "./DataFormView";
import { dataToolSpec } from "./dataModel";
import { GensfenFormView } from "./GensfenFormView";
import { JobDetailView, type ToolFormRequest } from "./JobDetailView";
import { MatchFormView } from "./MatchFormView";
import { ResumeFormView } from "./ResumeFormView";
import { ToolFormView } from "./ToolFormView";
import { ToolsHomeView } from "./ToolsHomeView";
import { ToolsSettingsDialog } from "./ToolsSettingsDialog";
import { type ToolScreen, toolScreen } from "./toolCatalog";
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

/** 設定を開く画面。汎用のフォームの指定があればそれに従い、無ければツールごとの専用の画面を使う。 */
function formScreen(request: ToolFormRequest): ToolScreen | null {
    if (request.screen === "generic") return null;
    return toolScreen(request.toolId.replace(/^[a-z]+:/, ""));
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
                    onOpenJob={(jobId) => onNavigate({ mode: "tool-job", jobId })}
                    onOpenForm={(request) => onNavigate({ mode: "tool-form", request })}
                    onSeen={(jobId) => overview.markSeen([jobId])}
                />
            );
        case "tool-form": {
            const started = (jobId: string) => {
                overview.refresh();
                onNavigate({ mode: "tool-job", jobId });
            };
            // 続きからは、どのツールでも前回の設定を変えられない確認の画面にする。
            if (view.request.resume) {
                return (
                    <ResumeFormView
                        request={view.request}
                        onBack={backToTools}
                        onStarted={started}
                    />
                );
            }
            const screen = formScreen(view.request);
            const dataSpec =
                screen === "data"
                    ? dataToolSpec(view.request.toolId.replace(/^[a-z]+:/, ""))
                    : null;
            if (dataSpec) {
                return (
                    <DataFormView
                        key={view.request.toolId}
                        request={view.request}
                        spec={dataSpec}
                        onBack={backToTools}
                        onStarted={started}
                    />
                );
            }
            if (screen === "gensfen") {
                return (
                    <GensfenFormView
                        request={view.request}
                        onBack={backToTools}
                        onStarted={started}
                    />
                );
            }
            if (screen === "match") {
                return (
                    <MatchFormView
                        request={view.request}
                        onBack={backToTools}
                        onStarted={started}
                        onOpenGeneric={(values) => {
                            // 記録した足した分は元の値の先頭の話なので、画面で組み直した値には持っていかない。
                            const { savedEngineOptions, ...request } = view.request;
                            onNavigate({
                                mode: "tool-form",
                                request: {
                                    ...request,
                                    ...(values === view.request.values &&
                                        savedEngineOptions && { savedEngineOptions }),
                                    values,
                                    screen: "generic",
                                },
                            });
                        }}
                    />
                );
            }
            return <ToolFormView request={view.request} onBack={backToTools} onStarted={started} />;
        }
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
