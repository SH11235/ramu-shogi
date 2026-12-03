import { describe, expect, it } from "vitest";
import { formatFileSize } from "./utils";

describe("formatFileSize", () => {
    it("MB は 1024 換算の整数にする", () => {
        expect(formatFileSize(116_651_869)).toBe("111 MB");
        expect(formatFileSize(64_217_089)).toBe("61 MB");
        expect(formatFileSize(1024 * 1024)).toBe("1 MB");
    });

    it("1 MB 未満は KB（1 未満は 1 KB）にする", () => {
        expect(formatFileSize(300)).toBe("1 KB");
        expect(formatFileSize(350 * 1024)).toBe("350 KB");
        expect(formatFileSize(1024 * 1024 - 1)).toBe("1 MB");
    });

    it("1 GB 以上は小数 1 桁の GB にする", () => {
        expect(formatFileSize(1024 ** 3)).toBe("1.0 GB");
        expect(formatFileSize(1.25 * 1024 ** 3)).toBe("1.3 GB");
        expect(formatFileSize(1024 ** 3 - 1)).toBe("1.0 GB");
    });

    it("0 は 0 B にする", () => {
        expect(formatFileSize(0)).toBe("0 B");
    });
});
