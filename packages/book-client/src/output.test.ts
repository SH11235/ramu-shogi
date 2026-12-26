import { expect, it } from "vitest";
import { createOutput } from "./output";

it("書き込みの口が Promise を返すブラウザでも、1 つずつ終わるのを待つ", async () => {
    const calls: string[] = [];
    let busy = false;
    const slow = (name: string) => async () => {
        expect(busy).toBe(false);
        busy = true;
        await new Promise((resolve) => setTimeout(resolve));
        busy = false;
        calls.push(name);
    };
    const access = {
        truncate: slow("truncate"),
        flush: slow("flush"),
        close: slow("close"),
        write(bytes: Uint8Array) {
            expect(busy).toBe(false);
            calls.push("write");
            return bytes.length;
        },
    };
    const file = new File([], "a");
    const handle = {
        createSyncAccessHandle: async () => access,
        async getFile() {
            calls.push("getFile");
            return file;
        },
    };
    const books = { getFileHandle: async () => handle };
    const root = { getDirectoryHandle: async () => books } as unknown as FileSystemDirectoryHandle;
    const output = await createOutput(async () => root, "a", "a");
    output.write(new Uint8Array(3));
    await expect(output.finish()).resolves.toBe(file);
    await output.close();
    expect(calls).toEqual(["truncate", "write", "flush", "close", "getFile"]);
});
