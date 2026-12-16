import { createEngineRegistryService } from "@shogi/engine-tauri";
import { open, save } from "@tauri-apps/plugin-dialog";
import type { PathPickRequest, ToolsHost } from "../tools/client";
import { isPathOption, parentPath, type SavedEngineOptions } from "../tools/matchModel";
import { nnueStorage } from "./engineClient";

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

async function pickFiles(request: {
    extensions: string[];
    currentPath: string | null;
}): Promise<string[]> {
    const result = await open({
        filters:
            request.extensions.length > 0
                ? [{ name: request.extensions.join(", "), extensions: request.extensions }]
                : undefined,
        defaultPath: request.currentPath ?? undefined,
        multiple: true,
        directory: false,
    });
    if (result === null) return [];
    return Array.isArray(result) ? result : [result];
}

const registry = createEngineRegistryService();

async function engineOptions(engineId: string): Promise<SavedEngineOptions> {
    const registration = (await registry.list()).find((entry) => entry.id === engineId);
    if (!registration) throw new Error(`engine is not registered: ${engineId}`);
    const pathOptions = new Set(
        registration.options
            .filter((option) => isPathOption(option.name, option.type))
            .map((option) => option.name),
    );
    const saved = await registry.loadOptions(engineId);
    return {
        engineDir: parentPath(registration.path) ?? "",
        options: saved.map((option) => ({ ...option, isPath: pathOptions.has(option.name) })),
    };
}

/** Tauri のファイル選択と、Desktop の保存 (評価関数・登録済みのエンジン) を、ツールの画面が使う形にする。 */
export function createTauriToolsHost(): ToolsHost {
    return {
        pickPath,
        pickFiles,
        listNnues: () => nnueStorage.listMeta(),
        engineOptions,
        // OS の通知を出す plugin を入れていないので、終わったジョブは画面の中の知らせだけで伝える。
        notify: () => {},
    };
}
