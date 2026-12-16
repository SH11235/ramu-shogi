import { createTauriToolsHost } from "../platform/toolsHost";
import { createToolsApi } from "./api";
import { createToolsClient, type ToolsRuntime } from "./client";

/**
 * ツールの画面が使う Rust 側との窓口。開発中は `VITE_TOOLS_FAKE=1` で、メモリの中で進む偽物に
 * 差し替えられる (ツールを build していない環境で画面だけを触るため)。
 */
export async function loadToolsRuntime(): Promise<ToolsRuntime> {
    const host = createTauriToolsHost();
    if (import.meta.env.DEV && import.meta.env.VITE_TOOLS_FAKE === "1") {
        const { createPreviewRuntime } = await import("./preview/previewRuntime");
        return createPreviewRuntime(host);
    }
    return { client: createToolsClient(createToolsApi()), host, now: () => new Date() };
}
