import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadTurnstile, startTurnstileCheck, type TurnstileApi } from "./turnstile";

type RenderOptions = Parameters<TurnstileApi["render"]>[1];

async function startWithFakeApi() {
    const rendered: RenderOptions[] = [];
    const api = {
        render: vi.fn((_container: HTMLElement, options: RenderOptions) => {
            rendered.push(options);
            return "widget-1";
        }),
        reset: vi.fn(),
        remove: vi.fn(),
    };
    const onStatusChange = vi.fn();
    const check = startTurnstileCheck(
        document.createElement("div"),
        "sitekey",
        onStatusChange,
        async () => api,
    );
    await vi.advanceTimersByTimeAsync(0);
    const options = rendered[0];
    if (!options) throw new Error("widget was not rendered");
    return { api, check, options, onStatusChange };
}

describe("startTurnstileCheck", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("始めた時点で判定し、取り出す前に届いたトークンを渡す", async () => {
        const { check, options, onStatusChange } = await startWithFakeApi();
        expect(options).toMatchObject({ sitekey: "sitekey", appearance: "interaction-only" });
        options.callback?.("token-1");
        expect(onStatusChange).toHaveBeenLastCalledWith("passed");
        await expect(check.take()).resolves.toBe("token-1");
    });

    it("判定中に取り出したら、届くまで待つ", async () => {
        const { check, options } = await startWithFakeApi();
        const taken = check.take();
        options.callback?.("token-1");
        await expect(taken).resolves.toBe("token-1");
    });

    it("同じトークンは 2 回渡さず、取り直したものを渡す", async () => {
        const { api, check, options } = await startWithFakeApi();
        options.callback?.("token-1");
        await check.take();
        check.renew();
        expect(api.reset).toHaveBeenCalledExactlyOnceWith("widget-1");
        const taken = check.take();
        expect(api.reset).toHaveBeenCalledTimes(1);
        options.callback?.("token-2");
        await expect(taken).resolves.toBe("token-2");
    });

    it("待ちを打ち切った後に届いたトークンは、取り直さずに次で渡す", async () => {
        const { api, check, options } = await startWithFakeApi();
        const taken = check.take();
        options["error-callback"]?.("110200");
        await taken;
        options.callback?.("late-token");
        check.renew();
        expect(api.reset).not.toHaveBeenCalled();
        await expect(check.take()).resolves.toBe("late-token");
    });

    it("期限切れを知らされたら、自動更新のトークンを待つ", async () => {
        const { api, check, options } = await startWithFakeApi();
        options.callback?.("token-1");
        options["expired-callback"]?.();
        const taken = check.take();
        options.callback?.("token-2");
        await expect(taken).resolves.toBe("token-2");
        expect(api.reset).not.toHaveBeenCalled();
    });

    it("期限切れの知らせが遅れても、古いトークンは渡さず取り直す", async () => {
        const { api, check, options } = await startWithFakeApi();
        options.callback?.("token-1");
        vi.setSystemTime(Date.now() + 10 * 60_000);
        const taken = check.take();
        expect(api.reset).toHaveBeenCalledTimes(1);
        options.callback?.("token-2");
        await expect(taken).resolves.toBe("token-2");
    });

    it.each(["error-callback", "timeout-callback"] as const)(
        "待つ間に %s が来たらトークンなしで返し、送信の判断をサーバーに任せる",
        async (name) => {
            const { check, options, onStatusChange } = await startWithFakeApi();
            const taken = check.take();
            if (name === "error-callback") options[name]?.("110200");
            else options[name]?.();
            await expect(taken).resolves.toBeUndefined();
            expect(onStatusChange).toHaveBeenLastCalledWith("failed");
        },
    );

    it("押す前に失敗していたら、取り出すときに判定し直す", async () => {
        const { api, check, options } = await startWithFakeApi();
        options["error-callback"]?.("110200");
        const taken = check.take();
        expect(api.reset).toHaveBeenCalledTimes(1);
        options.callback?.("token-1");
        await expect(taken).resolves.toBe("token-1");
    });

    it("対応していないブラウザでは、待たせずトークンなしで返す", async () => {
        const { api, check, options } = await startWithFakeApi();
        options["unsupported-callback"]?.();
        await expect(check.take()).resolves.toBeUndefined();
        expect(api.reset).not.toHaveBeenCalled();
    });

    it("操作の要らない判定が期限までに終わらなければトークンなしで返す", async () => {
        const { check } = await startWithFakeApi();
        const taken = check.take();
        vi.advanceTimersByTime(15_000);
        await expect(taken).resolves.toBeUndefined();
    });

    it("操作を求められたら知らせ、期限で打ち切らない", async () => {
        const { check, options, onStatusChange } = await startWithFakeApi();
        const taken = check.take();
        options["before-interactive-callback"]?.();
        expect(onStatusChange).toHaveBeenLastCalledWith("interactive");
        vi.advanceTimersByTime(60_000);
        options.callback?.("token-after-click");
        await expect(taken).resolves.toBe("token-after-click");
    });

    it("操作が済んだ後に結果が届かなければ、期限でトークンなしにする", async () => {
        const { check, options, onStatusChange } = await startWithFakeApi();
        const taken = check.take();
        options["before-interactive-callback"]?.();
        vi.advanceTimersByTime(60_000);
        options["after-interactive-callback"]?.();
        expect(onStatusChange).toHaveBeenLastCalledWith("pending");
        vi.advanceTimersByTime(15_000);
        await expect(taken).resolves.toBeUndefined();
    });

    it("判定が通った後に操作の終わりを知らされても、済んだままにする", async () => {
        const { check, options, onStatusChange } = await startWithFakeApi();
        options["before-interactive-callback"]?.();
        options.callback?.("token-1");
        options["after-interactive-callback"]?.();
        expect(onStatusChange).toHaveBeenLastCalledWith("passed");
        await expect(check.take()).resolves.toBe("token-1");
    });

    it("取り直しの中ですぐ届いたトークンも渡す", async () => {
        const { api, check, options } = await startWithFakeApi();
        options["error-callback"]?.("110200");
        api.reset.mockImplementation(() => options.callback?.("token-1"));
        await expect(check.take()).resolves.toBe("token-1");
    });

    it("片付けたら待ちをトークンなしで終え、ウィジェットを外す", async () => {
        const { api, check, options, onStatusChange } = await startWithFakeApi();
        const taken = check.take();
        check.dispose();
        await expect(taken).resolves.toBeUndefined();
        expect(api.remove).toHaveBeenCalledExactlyOnceWith("widget-1");
        options.callback?.("late-token");
        expect(onStatusChange).not.toHaveBeenCalled();
    });

    it("script を読めなかったら、取り出すときに読み直す", async () => {
        const load = vi.fn(async (): Promise<TurnstileApi> => {
            throw new Error("blocked");
        });
        const check = startTurnstileCheck(
            document.createElement("div"),
            "sitekey",
            () => undefined,
            load,
        );
        await vi.advanceTimersByTimeAsync(0);
        await expect(check.take()).resolves.toBeUndefined();
        expect(load).toHaveBeenCalledTimes(2);
    });
});

describe("loadTurnstile", () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it("script が期限までに読めなければ失敗し、次の呼び出しで読み直す", async () => {
        vi.useFakeTimers();
        // 応答が返らない読み込みを再現するため、head には入れずに受け取るだけにする
        const appended: Node[] = [];
        vi.spyOn(document.head, "appendChild").mockImplementation(<T extends Node>(node: T) => {
            appended.push(node);
            return node;
        });
        const first = loadTurnstile(1000);
        vi.advanceTimersByTime(1000);
        await expect(first).rejects.toThrow("timed out");

        const second = loadTurnstile(1000);
        expect(second).not.toBe(first);
        expect(appended).toHaveLength(2);
        vi.advanceTimersByTime(1000);
        await expect(second).rejects.toThrow("timed out");
    });
});
