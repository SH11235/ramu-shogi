import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useIsOnline } from "./useIsOnline";

const fetchMock = vi.fn<typeof fetch>();
let onLine: ReturnType<typeof vi.spyOn>;

const settle = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));
const claim = (value: boolean) =>
    act(async () => {
        onLine.mockReturnValue(value);
        window.dispatchEvent(new Event(value ? "online" : "offline"));
    });

beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset().mockRejectedValue(new TypeError("Failed to fetch"));
    onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

it("つながっていると答える間は、サーバーへ確かめに行かない", async () => {
    onLine.mockReturnValue(true);
    const { result } = renderHook(useIsOnline);
    await settle(60_000);
    expect(result.current).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
});

it("圏外と答え、サーバーにも届かない間は、圏外とみなす", async () => {
    const { result } = renderHook(useIsOnline);
    await settle(20_000);
    expect(result.current).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(5);
});

it("圏外と答え続けても、サーバーに届く間は、つながっているとみなす", async () => {
    const { result } = renderHook(useIsOnline);
    await settle();
    expect(result.current).toBe(false);
    fetchMock.mockResolvedValue(new Response());
    await settle(5_000);
    expect(result.current).toBe(true);
    // 圏外と答えたまま、本当に切れる
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    await settle(5_000);
    expect(result.current).toBe(false);
});

it("エラーの応答は、届いたとみなさない", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 503 }));
    const { result } = renderHook(useIsOnline);
    await settle(5_000);
    expect(result.current).toBe(false);
});

it("応答が無いままなら圏外とみなし、打ち切って確かめ直す", async () => {
    fetchMock.mockResolvedValueOnce(new Response());
    fetchMock.mockImplementation(
        (_url, init) =>
            new Promise((_resolve, reject) =>
                init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)),
            ),
    );
    const { result } = renderHook(useIsOnline);
    await settle();
    expect(result.current).toBe(true);
    await settle(10_000);
    expect(result.current).toBe(false);
    fetchMock.mockResolvedValue(new Response());
    await settle(5_000);
    expect(result.current).toBe(true);
});

it("次に圏外になったときは、前に届いた結果を使わない", async () => {
    fetchMock.mockResolvedValueOnce(new Response());
    const { result } = renderHook(useIsOnline);
    await settle();
    expect(result.current).toBe(true);
    await claim(true);
    await claim(false);
    expect(result.current).toBe(false);
});

it("画面を閉じたら、確かめるのをやめる", async () => {
    const { unmount } = renderHook(useIsOnline);
    unmount();
    expect(fetchMock.mock.lastCall?.[1]?.signal?.aborted).toBe(true);
    await settle(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
});
