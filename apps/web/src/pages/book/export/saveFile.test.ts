import { afterEach, describe, expect, it, vi } from "vitest";
import { chooseDestination } from "./saveFile";

afterEach(() => vi.unstubAllGlobals());

function stubPicker(existing = 0) {
    const written: Uint8Array[] = [];
    const remove = vi.fn(async () => undefined);
    const handle = {
        name: "picked.ybb",
        getFile: async () => ({ size: existing }),
        createWritable: async () =>
            new WritableStream<Uint8Array>({ write: (chunk) => void written.push(chunk) }),
        remove,
    };
    vi.stubGlobal("showSaveFilePicker", async () => handle);
    return { handle, written, remove };
}

describe("chooseDestination", () => {
    it("選んだ保存先へ全部を書き、割合を戻さずに伝える", async () => {
        const { handle, written } = stubPicker();
        const destination = await chooseDestination("a.ybb");
        const percents: number[] = [];
        await destination?.write(new File(["12345678"], "a.ybb"), {
            onProgress: (percent) => percents.push(percent),
        });
        expect(destination?.handle).toBe(handle);
        expect(written.reduce((sum, { length }) => sum + length, 0)).toBe(8);
        expect(percents.at(-1)).toBe(100);
        expect(percents).toEqual([...percents].sort((a, b) => a - b));
    });

    it("選ぶ画面を閉じたら null", async () => {
        vi.stubGlobal("showSaveFilePicker", async () => {
            throw new DOMException("", "AbortError");
        });
        expect(await chooseDestination("a.ybb")).toBeNull();
    });

    it.each([
        [0, 1],
        [120, 0],
    ])("書かずに終わるとき、中身が %i バイトのファイルを %i 回消す", async (bytes, times) => {
        const { remove } = stubPicker(bytes);
        await (await chooseDestination("a.ybb"))?.discard();
        expect(remove).toHaveBeenCalledTimes(times);
    });
});
