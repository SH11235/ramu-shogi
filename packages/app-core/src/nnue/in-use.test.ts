import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNnueHold, deleteUnusedNnue } from "./in-use";

/** 使っている数だけを数える Web Locks（順番待ちは扱わない） */
function createLocks() {
    const held = new Map<string, number>();
    return {
        async request(
            name: string,
            options: { mode?: string; ifAvailable?: boolean },
            work: (lock: unknown) => Promise<unknown>,
        ) {
            const holders = held.get(name) ?? 0;
            if (options.ifAvailable && options.mode !== "shared" && holders > 0) return work(null);
            held.set(name, holders + 1);
            try {
                return await work({ name });
            } finally {
                held.set(name, (held.get(name) ?? 1) - 1);
            }
        },
    };
}

beforeEach(() => {
    vi.stubGlobal("navigator", { locks: createLocks() });
});
afterEach(() => {
    vi.unstubAllGlobals();
});

/** 消せたら true */
async function tryDelete(id: string): Promise<boolean> {
    // 使い終わりは、ロックの処理が進んでから伝わる。
    await new Promise((resolve) => setTimeout(resolve));
    const remove = vi.fn(async () => {});
    await deleteUnusedNnue(id, remove);
    return remove.mock.calls.length > 0;
}
const loaded = async () => {};

describe("使っている評価関数を整理で消さない", () => {
    it("どれか 1 つのエンジンが使っている間は消さず、全部が使い終われば消す", async () => {
        const [first, second] = [createNnueHold(), createNnueHold()];
        await first.during("old", loaded);
        await second.during("old", loaded);
        expect(await tryDelete("old")).toBe(false);
        expect(await tryDelete("other")).toBe(true);
        first.release();
        expect(await tryDelete("old")).toBe(false);
        second.release();
        expect(await tryDelete("old")).toBe(true);
    });

    it("読み込みの途中から守り、読み込めたら前の評価関数は消せる", async () => {
        const engine = createNnueHold();
        await engine.during("old", loaded);
        let finish: () => void = () => {};
        const loading = engine.during("new", () => new Promise<void>((done) => (finish = done)));
        expect(await tryDelete("new")).toBe(false);
        expect(await tryDelete("old")).toBe(false);
        finish();
        await loading;
        expect(await tryDelete("new")).toBe(false);
        expect(await tryDelete("old")).toBe(true);
    });

    it("読み込めなければ、使っていた評価関数だけを守り続ける", async () => {
        const engine = createNnueHold();
        await engine.during("old", loaded);
        const failure = () => Promise.reject(new Error("broken"));
        await expect(engine.during("new", failure)).rejects.toThrow("broken");
        await expect(engine.during("old", failure)).rejects.toThrow("broken");
        expect(await tryDelete("new")).toBe(true);
        expect(await tryDelete("old")).toBe(false);
    });

    it("読み込みの途中で使い終わったら、読み込めても守らない", async () => {
        const engine = createNnueHold();
        await engine.during("old", async () => engine.release());
        expect(await tryDelete("old")).toBe(true);
    });

    it("Web Locks の無い環境では、そのまま消す", async () => {
        vi.stubGlobal("navigator", {});
        const engine = createNnueHold();
        await engine.during("old", loaded);
        expect(await tryDelete("old")).toBe(true);
        engine.release();
    });
});
