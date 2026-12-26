import { toBookFailure } from "./errors";

export const BOOKS_DIRECTORY = "books";

export type DeviceStorage = Pick<StorageManager, "getDirectory"> &
    Partial<Pick<StorageManager, "estimate" | "persist">>;

/** この端末にあとどれだけ置けるか。分からないブラウザでは、書いてみて確かめる。 */
export async function freeBytes(storage: Partial<DeviceStorage> | undefined) {
    const { quota, usage = 0 } = (await storage?.estimate?.()) ?? {};
    return quota === undefined ? Number.POSITIVE_INFINITY : quota - usage;
}

/** 消えるまでの待ち時間。計算中の Worker は、終わらせてもしばらくはファイルを開いたままでいる。 */
const REMOVE_RETRY_MS = [0, 500, 2000, 5000];

export type Files = ReturnType<typeof createFiles>;

/** 端末の中 (OPFS) の定跡ファイル。名前は無作為で、どの定跡のものかは IndexedDB が持つ。 */
export function createFiles(storage: Partial<DeviceStorage> | undefined) {
    async function directory() {
        // 使えないブラウザでは、口が無いか、呼ぶと投げる。
        const root = await storage?.getDirectory?.().catch(() => undefined);
        return root?.getDirectoryHandle(BOOKS_DIRECTORY, { create: true });
    }

    async function open(path: string): Promise<File | null> {
        try {
            const books = await directory();
            return books ? await (await books.getFileHandle(path)).getFile() : null;
        } catch (error) {
            if (toBookFailure(error).code === "gone") return null;
            throw error;
        }
    }

    async function remove(path: string) {
        for (const wait of REMOVE_RETRY_MS) {
            if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
            try {
                await (await directory())?.removeEntry(path);
                return;
            } catch (error) {
                if (toBookFailure(error).code === "gone") return;
            }
        }
    }

    return {
        available: async () => (await directory().catch(() => undefined)) !== undefined,
        free: () => freeBytes(storage),
        persist: async () => void (await storage?.persist?.().catch(() => false)),
        open,
        remove,
        /** `used` に無いファイルを消す。 */
        async sweep(used: Set<string>) {
            const books = await directory();
            if (!books) return;
            const names: string[] = [];
            for await (const name of books.keys()) names.push(name);
            for (const name of names) if (!used.has(name)) await remove(name);
        },
    };
}
