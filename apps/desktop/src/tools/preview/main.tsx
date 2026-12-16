import { createTranslator, isLocale, loadCatalog, setActiveTranslator } from "@shogi/i18n";
import { type ReactElement, StrictMode, useState } from "react";
import ReactDOM from "react-dom/client";
import "../../index.css";
import { type ToolsRuntime, ToolsRuntimeProvider } from "../client";
import { createFakeToolsClient } from "../fakeClient";
import { ToolsArea, type ToolsView } from "../ToolsArea";
import { ToolsCloseGuard } from "../ToolsCloseGuard";
import { useToolsOverview } from "../useToolsOverview";
import {
    PREVIEW_DESCRIPTIONS,
    PREVIEW_ENGINE_OPTIONS,
    PREVIEW_NNUES,
    PREVIEW_NOW,
    PREVIEW_SCENES,
    type PreviewScene,
} from "./scenes";

// 開発用の入口。偽物の ToolsClient で画面を描く (`?scene=job-running&lang=en`)。製品の入口からは読まない。
const params = new URLSearchParams(window.location.search);
const scene = PREVIEW_SCENES[params.get("scene") ?? "job-running"] ?? PREVIEW_SCENES["job-running"];
const lang = params.get("lang");
const locale = isLocale(lang) ? lang : "ja";

const fake = createFakeToolsClient({
    now: PREVIEW_NOW,
    descriptions: PREVIEW_DESCRIPTIONS,
    ...scene.fake,
});

const runtime: ToolsRuntime = {
    client: fake.client,
    host: {
        pickPath: async (request) =>
            request.kind === "open_dir"
                ? "/data/shogi/teachers/picked"
                : "/data/shogi/teachers/picked/picked.psv",
        pickFiles: async () => [
            "/data/shogi/teachers/picked/picked_000.bin",
            "/data/shogi/teachers/picked/picked_001.bin",
        ],
        listNnues: async () => scene.nnues ?? PREVIEW_NNUES,
        engineOptions: async (engineId) => {
            const saved = PREVIEW_ENGINE_OPTIONS[engineId];
            if (!saved) throw new Error(`engine is not registered: ${engineId}`);
            return saved;
        },
        notify: () => {},
    },
    now: () => PREVIEW_NOW,
};

// 時計を進めるボタンと、ウィンドウを閉じる操作の代わり (ブラウザには閉じる要求が無い)。
Object.assign(window, {
    toolsPreview: {
        advance: (seconds: number) => fake.advance(seconds),
        requestClose: () => fake.requestClose(),
    },
});

function initialView(view: PreviewScene["view"]): ToolsView {
    if (view.mode !== "tool-form") return view;
    return {
        mode: "tool-form",
        request: {
            toolId: view.toolId,
            values: view.values,
            title: null,
            parentJobId: view.resume ?? null,
            resume: view.resume !== undefined,
            screen: view.screen,
        },
    };
}

function PreviewApp(): ReactElement {
    const overview = useToolsOverview();
    const [view, setView] = useState<ToolsView>(() => initialView(scene.view));
    return (
        <>
            <main className="mx-auto flex max-w-[1100px] flex-col gap-3 p-4 md:px-5">
                <ToolsArea
                    view={view}
                    overview={overview}
                    onNavigate={setView}
                    onBackToLocal={() => setView({ mode: "tools" })}
                    initialSettingsOpen={scene.openSettings}
                />
            </main>
            <ToolsCloseGuard overview={overview} />
        </>
    );
}

void loadCatalog(locale).then((catalog) => {
    document.documentElement.lang = locale;
    setActiveTranslator(createTranslator(locale, catalog));
    ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
        <StrictMode>
            <ToolsRuntimeProvider value={runtime}>
                <PreviewApp />
            </ToolsRuntimeProvider>
        </StrictMode>,
    );
});
