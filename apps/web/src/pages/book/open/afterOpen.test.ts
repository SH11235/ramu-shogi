import type { RecentBook } from "@shogi/book-client";
import { describe, expect, it } from "vitest";
import { afterOpen } from "./afterOpen";

const row = (id: string, addedMoves = 0, rest: Partial<RecentBook> = {}) =>
    ({ id, addedMoves, name: `${id}.ybb`, stored: false, ...rest }) as RecentBook;
const file = new File([], "a.ybb");

describe("開いた後の知らせ", () => {
    it("選び直したファイルが違う定跡なら、前の足した手を引き継げる", () => {
        const source = { kind: "recent", id: "old", file } as const;
        const book = { id: "new", name: "a.ybb", reopenable: true };
        expect(afterOpen(source, [row("old", 5)], book)).toEqual({
            different: true,
            inherit: { from: "old", moves: 5 },
            left: null,
            unstored: null,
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
            afterOpen(source, recent, { id, name: "a.ybb", reopenable }).offersStore;
        expect(asks([], "a", false)).toBe(true);
        expect(asks([row("a")], "a", false)).toBe(false);
        expect(asks([], "a", true)).toBe(false);
        expect(asks([], "sample", false)).toBe(false);
    });

    it("残してあった写しが使えなくなったら、残し直すかを尋ねる", () => {
        const source = { kind: "file", file } as const;
        const book = { id: "a", name: "a.ybb", reopenable: false };
        const kept = [row("a", 0, { stored: true })];
        expect(afterOpen(source, kept, book).offersStore).toBe(true);
        expect(afterOpen(source, kept, { ...book, reopenable: true }).offersStore).toBe(false);
    });

    it("初めて開いた定跡なら、同じ名前の最後に開いた定跡の足した手を引き継げる", () => {
        const source = { kind: "file", file } as const;
        const book = { id: "new", name: "a.ybb", reopenable: true };
        const same = (id: string, added: number) => row(id, added, { name: "a.ybb" });
        const inherit = (recent: RecentBook[], made = false) => {
            const after = afterOpen(source, recent, book, { made });
            expect(after.different).toBe(false);
            return after.inherit;
        };
        const recent = [row("other", 9), same("empty", 0), same("last", 3), same("older", 5)];
        expect(inherit(recent)).toEqual({ from: "last", moves: 3 });
        expect(inherit([...recent, same("new", 0)])).toBeNull();
        // 書き出した定跡には、足した手がもう入っている。
        expect(inherit(recent, true)).toBeNull();
    });

    it("ブラウザに残せずに開いた切り出しは、残すかでなく、ファイルに保存するかを尋ねる", () => {
        const source = { kind: "file", file } as const;
        const book = { id: "cut", name: "a.ybb", reopenable: false };
        expect(afterOpen(source, [], book, { made: true })).toMatchObject({
            unstored: file,
            offersStore: false,
        });
        expect(afterOpen(source, [], { ...book, reopenable: true }, { made: true })).toMatchObject({
            unstored: null,
        });
    });
});
