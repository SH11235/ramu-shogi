import { open, save } from "@tauri-apps/plugin-dialog";
import type { PathPickRequest, ToolsHost } from "../tools/client";

async function pickPath(request: PathPickRequest): Promise<string | null> {
    const filters =
        request.extensions.length > 0
            ? [{ name: request.extensions.join(", "), extensions: request.extensions }]
            : undefined;
    const defaultPath = request.currentPath ?? undefined;
    if (request.kind === "save_file") {
        return save({ filters, defaultPath });
    }
    const result = await open({
        filters,
        defaultPath,
        multiple: false,
        directory: request.kind === "open_dir",
    });
    return typeof result === "string" ? result : null;
}

/** Tauri のファイル選択を、ツールの画面が使う形にする。 */
export function createTauriToolsHost(): ToolsHost {
    return {
        pickPath,
        // OS の通知を出す plugin を入れていないので、入口の件数の変化だけで知らせる。
        notify: () => {},
    };
}
