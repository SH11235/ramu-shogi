import type { RecentBook } from "@shogi/book-client";
import { describe, expect, it } from "vitest";
import { afterOpen } from "./afterOpen";

const row = (id: string, addedMoves = 0) => ({ id, addedMoves }) as RecentBook;
const file = new File([], "a.ybb");

describe("開いた後の知らせ", () => {
    it("選び直したファイルが違う定跡なら、前の足した手を引き継げる", () => {
        const source = { kind: "recent", id: "old", file } as const;
        const book = { id: "new", reopenable: true };
        expect(afterOpen(source, [row("old", 5)], book)).toEqual({
            different: true,
            inherit: { from: "old", moves: 5 },
            left: null,
            offersStore: false,
            given: null,
        });
        expect(afterOpen(source, [row("old")], book)).toMatchObject({
            different: true,
            inherit: null,
        });
        expect(afterOpen(source, [row("old", 5)], { ...book, id: "old" })).toMatchObject({
            different: false,
            inherit: null,
        });
    });

    it("ブラウザに残すかは、選び直しが要る定跡を初めて開いたときだけ尋ねる", () => {
        const source = { kind: "file", file } as const;
        const asks = (recent: RecentBook[], id: string, reopenable: boolean) =>
            afterOpen(source, recent, { id, reopenable }).offersStore;
        expect(asks([], "a", false)).toBe(true);
        expect(asks([row("a")], "a", false)).toBe(false);
        expect(asks([], "a", true)).toBe(false);
        expect(asks([], "sample", false)).toBe(false);
    });
});
