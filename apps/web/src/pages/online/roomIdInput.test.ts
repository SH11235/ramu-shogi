import { describe, expect, it } from "vitest";
import { parseRoomIdInput } from "./roomIdInput";

describe("parseRoomIdInput", () => {
    it("空白だけなら空として扱う", () => {
        expect(parseRoomIdInput("   ")).toEqual({ kind: "empty" });
    });

    it("英数字 6 文字の ID は前後の空白を除いてそのまま使う", () => {
        expect(parseRoomIdInput("  Ab12Cd ")).toEqual({ kind: "ok", roomId: "Ab12Cd" });
    });

    it.each([
        "https://ramu.example/online/Ab12Cd",
        "https://ramu.example/online/Ab12Cd?seat=w&name=x",
        "https://ramu.example/online/Ab12Cd#top",
        "ramu.example/online/Ab12Cd/",
    ])("招待リンク %s から ID を取り出す", (input) => {
        expect(parseRoomIdInput(input)).toEqual({ kind: "ok", roomId: "Ab12Cd" });
    });

    it("リンクの形でも ID が 6 文字の英数字でなければ、リンクを貼り直すよう伝える", () => {
        const result = parseRoomIdInput("https://ramu.example/online/Ab12C");
        expect(result.kind).toBe("invalid");
        expect(result.kind === "invalid" && result.message).toMatch(/招待リンクの形ではありません/);
    });

    it.each(["abc12", "abc1234", "ab-123", "部屋123"])("ID の形でない %s は断る", (input) => {
        const result = parseRoomIdInput(input);
        expect(result.kind).toBe("invalid");
        expect(result.kind === "invalid" && result.message).toBe(
            "招待リンクか、英数字 6 文字の ID を入れてください",
        );
    });
});
