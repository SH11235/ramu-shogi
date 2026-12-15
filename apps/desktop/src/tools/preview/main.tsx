import { createTranslator, isLocale, loadCatalog, setActiveTranslator } from "@shogi/i18n";
import { StrictMode } from "react";
import ReactDOM from "react-dom/client";
import "../../index.css";
import { type ToolsRuntime, ToolsRuntimeProvider } from "../client";
import { createFakeToolsClient } from "../fakeClient";
import { JobDetailView } from "../JobDetailView";
import { PREVIEW_DESCRIPTIONS, PREVIEW_NOW, PREVIEW_SCENES } from "./scenes";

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
        pickPath: async () => "/mnt/data/shogi/teachers/picked.psv",
        onCloseRequested: () => () => {},
        closeWindow: async () => {},
    },
    now: () => PREVIEW_NOW,
};

void loadCatalog(locale).then((catalog) => {
    document.documentElement.lang = locale;
    setActiveTranslator(createTranslator(locale, catalog));
    ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
        <StrictMode>
            <ToolsRuntimeProvider value={runtime}>
                <main className="mx-auto flex max-w-[1100px] flex-col gap-3 p-4 md:px-5">
                    {scene.view.mode === "tool-job" && (
                        <JobDetailView
                            jobId={scene.view.jobId}
                            onBack={() => {}}
                            onOpenForm={() => {}}
                        />
                    )}
                </main>
            </ToolsRuntimeProvider>
        </StrictMode>,
    );
});
