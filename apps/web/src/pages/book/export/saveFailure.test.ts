import { expect, it, vi } from "vitest";
import { saveFailureOf, saveFailureText } from "./saveFailure";

const file = new File(["book"], "a.db");
const dom = (name: string) => new DOMException("", name);

it.each([
    ["QuotaExceededError", "full"],
    ["NotAllowedError", "denied"],
    ["NoModificationAllowedError", "denied"],
    ["NotFoundError", "missing"],
    ["UnknownError", "other"],
])("%s は %s", async (name, failure) => {
    await expect(saveFailureOf(dom(name), file)).resolves.toBe(failure);
});

it("中身を読めなくなっていれば、保存先の失敗と取り違えない", async () => {
    const gone = new File(["book"], "a.db");
    vi.spyOn(gone, "slice").mockReturnValue({
        arrayBuffer: () => Promise.reject(dom("NotFoundError")),
    } as unknown as Blob);
    await expect(saveFailureOf(dom("NotFoundError"), gone)).resolves.toBe("lost");
    const error = Object.assign(new Error(), { name: "BookError", code: "gone" });
    await expect(saveFailureOf(error, null)).resolves.toBe("lost");
});

it("空きが足りないときだけ、必要な量を添える", () => {
    expect(saveFailureText("full", 2 ** 30)).toBe("保存先の空きが足りません（約1.0 GB 必要）");
    expect(saveFailureText("denied", 2 ** 30)).toBe("保存先に書き込めません");
});
