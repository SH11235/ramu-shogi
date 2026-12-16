import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createValidationScheduler } from "./validationScheduler";

function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

describe("createValidationScheduler", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it("入力が落ち着くまで呼ばず、最後の入力で 1 回だけ呼ぶ", async () => {
        const run = vi.fn(async (input: string) => input.toUpperCase());
        const onResult = vi.fn();
        const scheduler = createValidationScheduler({
            delayMs: 300,
            run,
            onResult,
            onError: vi.fn(),
        });

        scheduler.request("a");
        vi.advanceTimersByTime(200);
        scheduler.request("ab");
        vi.advanceTimersByTime(200);
        scheduler.request("abc");
        expect(run).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(300);
        expect(run).toHaveBeenCalledTimes(1);
        expect(run).toHaveBeenCalledWith("abc");
        expect(onResult).toHaveBeenCalledWith("ABC", "abc");
    });

    it("先に出した要求の応答が後から届いても捨てる", async () => {
        const first = deferred<string>();
        const second = deferred<string>();
        const run = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
        const onResult = vi.fn();
        const scheduler = createValidationScheduler({
            delayMs: 100,
            run,
            onResult,
            onError: vi.fn(),
        });

        scheduler.request("old");
        await vi.advanceTimersByTimeAsync(100);
        scheduler.request("new");
        await vi.advanceTimersByTimeAsync(100);
        expect(run).toHaveBeenCalledTimes(2);

        second.resolve("new result");
        await vi.advanceTimersByTimeAsync(0);
        first.resolve("old result");
        await vi.advanceTimersByTimeAsync(0);

        expect(onResult).toHaveBeenCalledTimes(1);
        expect(onResult.mock.calls[0][0]).toBe("new result");
    });

    it("古い要求の失敗も捨てる", async () => {
        const first = deferred<string>();
        const run = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValueOnce("ok");
        const onError = vi.fn();
        const onResult = vi.fn();
        const scheduler = createValidationScheduler({ delayMs: 100, run, onResult, onError });

        scheduler.request("old");
        await vi.advanceTimersByTimeAsync(100);
        scheduler.request("new");
        await vi.advanceTimersByTimeAsync(100);
        first.reject(new Error("late"));
        await vi.advanceTimersByTimeAsync(0);

        expect(onError).not.toHaveBeenCalled();
        expect(onResult).toHaveBeenCalledWith("ok", "new");
    });

    it("破棄した後は呼ばず、届いた応答も渡さない", async () => {
        const pending = deferred<string>();
        const run = vi.fn().mockReturnValue(pending.promise);
        const onResult = vi.fn();
        const scheduler = createValidationScheduler({
            delayMs: 100,
            run,
            onResult,
            onError: vi.fn(),
        });

        scheduler.request("waiting");
        scheduler.dispose();
        await vi.advanceTimersByTimeAsync(500);
        expect(run).not.toHaveBeenCalled();

        const second = createValidationScheduler({ delayMs: 100, run, onResult, onError: vi.fn() });
        second.request("in flight");
        await vi.advanceTimersByTimeAsync(100);
        second.dispose();
        pending.resolve("late");
        await vi.advanceTimersByTimeAsync(0);
        expect(onResult).not.toHaveBeenCalled();
    });
});
