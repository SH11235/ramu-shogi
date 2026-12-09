import { describe, expect, it } from "vitest";
import { parseRoomIdInput } from "./roomIdInput";

const LINK_MESSAGE = "届いた招待リンクを貼ると参加できます";
const ID_MESSAGE = "英数字 6 文字を入れると参加できます";

describe("parseRoomIdInput", () => {
    it("表示言語の接頭辞のついた招待リンクも同じ部屋として読む", () => {
        expect(parseRoomIdInput("https://ramu-shogi.sh11235.com/en/online/Ab12Cd")).toEqual({
            kind: "ok",
            roomId: "Ab12Cd",
        });
        expect(parseRoomIdInput("/zh-TW/online/Ab12Cd")).toEqual({ kind: "ok", roomId: "Ab12Cd" });
    });

    it("空白だけなら空として扱う", () => {
        expect(parseRoomIdInput("   ")).toEqual({ kind: "empty" });
    });

    it("英数字 6 文字の ID は前後の空白を除いてそのまま使う", () => {
        expect(parseRoomIdInput("  Ab12Cd ")).toEqual({ kind: "ok", roomId: "Ab12Cd" });
    });

    it.each([
        "https://ramu.example/online/Ab12Cd",
        "https://ramu.example/online/Ab12Cd/",
        "https://ramu.example/online/Ab12Cd?seat=w&name=x",
        "https://ramu.example/online/Ab12Cd#top",
        "http://localhost:5173/online/Ab12Cd",
        "ramu.example/online/Ab12Cd",
        "/online/Ab12Cd",
    ])("招待リンク %s から ID を取り出す", (input) => {
        expect(parseRoomIdInput(input)).toEqual({ kind: "ok", roomId: "Ab12Cd" });
    });

    it("「..」を含むリンクは、畳んだ後に着くルーム ID にする", () => {
        expect(parseRoomIdInput("https://ramu.example/online/Ab12Cd/../Ef34Gh")).toEqual({
            kind: "ok",
            roomId: "Ef34Gh",
        });
    });

    it.each([
        "https://ramu.example/help?next=/online/Ab12Cd",
        "https://ramu.example/online/Ab12Cd/extra",
        "https://ramu.example/x/online/Ab12Cd",
        "https://ramu.example/online/Ab12C",
        "https://ramu.example/online/Ab12Cd7",
        "https://ramu.example/online/create",
        "https://ramu.example/online/",
        "/online/create",
        "file:///online/Ab12Cd",
        "ftp://ramu.example/online/Ab12Cd",
        "javascript:alert(1)//online/Ab12Cd",
    ])("部屋の招待リンクの形でない %s は断る", (input) => {
        expect(parseRoomIdInput(input)).toEqual({ kind: "invalid", message: LINK_MESSAGE });
    });

    it.each(["Create", "CREATE"])("大文字を含む %s はルーム ID として通す", (input) => {
        expect(parseRoomIdInput(input)).toEqual({ kind: "ok", roomId: input });
    });

    it.each(["abc12", "abc1234", "ab-123", "部屋123", "create"])(
        "ID の形でない %s は断る",
        (input) => {
            expect(parseRoomIdInput(input)).toEqual({ kind: "invalid", message: ID_MESSAGE });
        },
    );
});
