import { getCurrentWindow } from "@tauri-apps/api/window";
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

/** Tauri のウィンドウとファイル選択を、ツールの画面が使う形にする。 */
export function createTauriToolsHost(): ToolsHost {
    return {
        pickPath,
        onCloseRequested(listener) {
            let disposed = false;
            let unlisten: (() => void) | null = null;
            void getCurrentWindow()
                .onCloseRequested((event) => {
                    event.preventDefault();
                    listener();
                })
                .then((stop) => {
                    if (disposed) stop();
                    else unlisten = stop;
                });
            return () => {
                disposed = true;
                unlisten?.();
            };
        },
        // close() は閉じる要求をもう一度起こして確認に戻ってしまうので、確認を済ませた後は destroy() で閉じる。
        closeWindow: () => getCurrentWindow().destroy(),
    };
}
