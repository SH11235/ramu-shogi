import { describe, expect, it, vi } from "vitest";
import { subscribe } from "./subscription";

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("subscribe", () => {
    it("登録の完了より先に外しても、後から届いた購読を必ず外す", async () => {
        const log: string[] = [];
        const owner = {};
        const dispose = subscribe(owner, async () => {
            await tick();
            log.push("registered");
            return () => log.push("unregistered");
        });
        await Promise.resolve();
        dispose();
        await tick();
        await tick();
        expect(log).toEqual(["registered", "unregistered"]);
    });

    it("始まる前に外した登録は行わない", async () => {
        const log: string[] = [];
        const owner = {};
        subscribe(owner, async () => {
            await tick();
            return () => {};
        });
        const dispose = subscribe(owner, async () => {
            log.push("second");
            return () => {};
        });
        dispose();
        await tick();
        await tick();
        expect(log).toEqual([]);
    });

    it("付け直したとき、前の解除を済ませてから次を登録する (StrictMode の 2 回の実行)", async () => {
        const log: string[] = [];
        const owner = {};
        const register = (name: string) => async () => {
            await tick();
            log.push(`ready:${name}`);
            return () => log.push(`unready:${name}`);
        };
        const disposeFirst = subscribe(owner, register("1"));
        await Promise.resolve();
        await Promise.resolve();
        disposeFirst();
        subscribe(owner, register("2"));
        await tick();
        await tick();
        await tick();
        expect(log).toEqual(["ready:1", "unready:1", "ready:2"]);
    });

    it("登録に失敗しても、次の登録は行う", async () => {
        const log: string[] = [];
        const owner = {};
        const reported = vi.spyOn(console, "error").mockImplementation(() => {});
        subscribe(owner, async () => {
            throw new Error("listen failed");
        });
        subscribe(owner, async () => {
            log.push("second");
            return () => {};
        });
        await tick();
        expect(log).toEqual(["second"]);
        expect(reported).toHaveBeenCalledOnce();
        reported.mockRestore();
    });
});
