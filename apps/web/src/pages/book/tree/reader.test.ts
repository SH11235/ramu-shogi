import type { BookPosition } from "@shogi/book-client";
import { expect, it, vi } from "vitest";
import { deferred } from "../book-test-support";
import { createTreeReader } from "./reader";

function setup() {
    const asked: { sfen: string; signal?: AbortSignal; end(ok: boolean): Promise<void> }[] = [];
    const onRead = vi.fn();
    const reader = createTreeReader((sfen, signal) => {
        const { promise, resolve, reject } = deferred<BookPosition>();
        asked.push({
            sfen,
            signal,
            async end(ok) {
                if (ok) resolve({ sfen, turn: "sente", known: true, moves: [] });
                else reject(new Error("read"));
                await new Promise((done) => setTimeout(done));
            },
        });
        return promise;
    }, onRead);
    return { asked, onRead, reader, sfens: () => asked.map(({ sfen }) => sfen).join("") };
}

it("同時に読むのは 4 局面までで、終わるたびに次を読む", async () => {
    const { asked, onRead, reader, sfens } = setup();
    reader.want([..."abcdef"]);
    expect(sfens()).toBe("abcd");
    await asked[1].end(true);
    expect(onRead).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ sfen: "b" }));
    expect(sfens()).toBe("abcde");
});

it("見えなくなった局面は、読むのをやめる", async () => {
    const { asked, onRead, reader, sfens } = setup();
    reader.want([..."abcdef"]);
    reader.want([..."cdxy"]);
    expect(asked.map(({ signal }) => signal?.aborted)).toEqual([
        true,
        true,
        false,
        false,
        false,
        false,
    ]);
    expect(sfens()).toBe("abcdxy");
    await asked[0].end(true);
    expect(onRead).not.toHaveBeenCalled();
    expect(sfens()).toBe("abcdxy");
});

it("待たせている間は、読みかけの分だけを終わらせる", async () => {
    const { asked, onRead, reader, sfens } = setup();
    reader.want([..."abcdef"]);
    reader.hold();
    await asked[0].end(true);
    expect(onRead).toHaveBeenCalledTimes(1);
    expect(sfens()).toBe("abcd");
});

it("読めなかった局面は、頼まれるたびに読み直さない", async () => {
    const { asked, reader, sfens } = setup();
    reader.want(["a"]);
    await asked[0].end(false);
    reader.want(["a", "b"]);
    expect(sfens()).toBe("ab");
});
