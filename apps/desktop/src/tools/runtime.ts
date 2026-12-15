import { createTauriToolsHost } from "../platform/toolsHost";
import type { ToolsRuntime } from "./client";

/**
 * ツールの画面が使う Rust 側との窓口。Rust 側の command がそろうまでは null を返し、入口を出さない
 * (存在しない command を呼ばないため)。開発中は `VITE_TOOLS_FAKE=1` で、メモリの中で進む偽物を使える。
 */
export async function loadToolsRuntime(): Promise<ToolsRuntime | null> {
    if (!import.meta.env.DEV || import.meta.env.VITE_TOOLS_FAKE !== "1") return null;
    const { createPreviewRuntime } = await import("./preview/previewRuntime");
    return createPreviewRuntime(createTauriToolsHost());
}
