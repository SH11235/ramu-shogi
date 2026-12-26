import type { BookFailure } from "./errors";
import { BOOKS_DIRECTORY } from "./files";
import type { ByteSink } from "./wasm";

/** DOM の型の定義は、Worker の中だけの口を持たない。 */
interface SyncAccessHandle {
    write(bytes: Uint8Array, options: { at: number }): number;
    // 古いブラウザでは、この 3 つが Promise を返す。
    truncate(size: number): void | Promise<void>;
    flush(): void | Promise<void>;
    close(): void | Promise<void>;
}

type SyncFileHandle = FileSystemFileHandle & {
    createSyncAccessHandle?: () => Promise<SyncAccessHandle>;
};

export interface Output extends ByteSink {
    finish(): Promise<File>;
    /** 書きかけのまま手を離す。`finish` の後なら何もしない。 */
    close(): Promise<void>;
}

function createMemoryOutput(name: string): Output {
    const parts: Blob[] = [];
    return {
        // 渡されたそばから Blob へ移すと、大きなファイルでも JS のメモリに全部は残らない。
        write: (bytes) => void parts.push(new Blob([new Uint8Array(bytes)])),
        finish: async () => new File(parts, name),
        close: async () => undefined,
    };
}

async function createFileOutput(handle: SyncFileHandle): Promise<Output> {
    if (!handle.createSyncAccessHandle) throw { code: "noOpfs" } satisfies BookFailure;
    const access = await handle.createSyncAccessHandle();
    let at = 0;
    let open = true;
    async function close() {
        if (!open) return;
        open = false;
        await access.close();
    }
    await access.truncate(0);
    return {
        write(bytes) {
            const written = access.write(bytes, { at });
            if (written < bytes.length) throw { code: "tooLittleStorage" } satisfies BookFailure;
            at += written;
        },
        async finish() {
            await access.flush();
            await close();
            return handle.getFile();
        },
        close,
    };
}

/** `path` があれば端末の中のファイルへ、無ければメモリへ書く。 */
export async function createOutput(
    directory: () => Promise<FileSystemDirectoryHandle>,
    path: string | null,
    name: string,
): Promise<Output> {
    if (path === null) return createMemoryOutput(name);
    const root = await directory();
    const books = await root.getDirectoryHandle(BOOKS_DIRECTORY, { create: true });
    return createFileOutput(await books.getFileHandle(path, { create: true }));
}
