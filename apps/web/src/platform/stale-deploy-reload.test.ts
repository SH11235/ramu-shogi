import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
    assetReturnsNotOk,
    cancelStaleReload,
    installStaleDeployReloadHandlers,
    isStaleAssetError,
    reloadForStaleDeploy,
    reloadOnStaleAsset,
} from "./stale-deploy-reload";

const { dataset } = document.documentElement;

/** 読み直した先のページでは、前のページのタイマーも html 要素の印も消えている */
const openNextPage = () => {
    window.clearTimeout(Number(dataset.staleReload));
    delete dataset.staleReload;
    delete dataset.leftAt;
};

afterEach(openNextPage);

describe("isStaleAssetError", () => {
    it("wasm streaming compile の 404 メッセージを stale と判定する", () => {
        expect(
            isStaleAssetError(
                new Error(
                    "Failed to execute 'compile' on 'WebAssembly': HTTP status code is not ok",
                ),
            ),
        ).toBe(true);
    });

    it("dynamic import chunk 消失のメッセージを stale と判定する", () => {
        expect(
            isStaleAssetError(
                new Error("Failed to fetch dynamically imported module: /assets/x-abcd.js"),
            ),
        ).toBe(true);
        expect(isStaleAssetError(new Error("failed to fetch Wasm: 404 Not Found fetching"))).toBe(
            true,
        );
        expect(isStaleAssetError(new Error("failed to fetch Wasm: 503 fetching"))).toBe(false);
        expect(isStaleAssetError("error loading dynamically imported module")).toBe(true);
        expect(isStaleAssetError(new Error("Importing a module script failed."))).toBe(true);
        expect(isStaleAssetError(new Error("Unable to preload CSS for /assets/x.css"))).toBe(true);
    });

    it("一般的なネットワークエラーやその他は stale 扱いしない (誤 reload 防止)", () => {
        expect(isStaleAssetError(new Error("Failed to fetch"))).toBe(false);
        expect(
            isStaleAssetError(new Error("NetworkError when attempting to fetch resource.")),
        ).toBe(false);
        expect(isStaleAssetError(undefined)).toBe(false);
        expect(isStaleAssetError(null)).toBe(false);
    });
});

describe("reloadForStaleDeploy / reloadOnStaleAsset", () => {
    let reloadSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        window.sessionStorage.clear();
        reloadSpy = vi.spyOn(window.location, "reload").mockImplementation(() => undefined);
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    it("stale エラーで full reload を1回起動する", () => {
        expect(reloadOnStaleAsset(new Error("HTTP status code is not ok"))).toBe(true);
        expect(reloadSpy).toHaveBeenCalledTimes(1);
    });

    it("stale でないエラーでは reload しない", () => {
        expect(reloadOnStaleAsset(new Error("Failed to fetch"))).toBe(false);
        expect(reloadSpy).not.toHaveBeenCalled();
    });

    it("同じ画面で失敗が重なっても、読み直しは 1 回分だけ数える", () => {
        expect(reloadForStaleDeploy()).toBe(true);
        expect(reloadForStaleDeploy()).toBe(true);
        expect(reloadSpy).toHaveBeenCalledTimes(1);
        openNextPage();
        expect(reloadForStaleDeploy(true)).toBe(true);
        vi.advanceTimersByTime(1_000);
        expect(reloadSpy).toHaveBeenCalledTimes(2);
    });

    it("読み直した先でも失敗したら間を延ばして繰り返し、使い切ったら止める", () => {
        for (const [index, delay] of [0, 1_000, 2_000, 4_000, 8_000, 16_000].entries()) {
            expect(reloadForStaleDeploy(true)).toBe(true);
            if (delay > 0) {
                vi.advanceTimersByTime(delay - 1);
                expect(reloadSpy).toHaveBeenCalledTimes(index);
                vi.advanceTimersByTime(1);
            }
            expect(reloadSpy).toHaveBeenCalledTimes(index + 1);
            openNextPage();
        }
        expect(reloadForStaleDeploy(true)).toBe(false);
        expect(dataset.staleReload).toBeUndefined();
        vi.runAllTimers();
        expect(reloadSpy).toHaveBeenCalledTimes(6);
    });

    it("待つと伝えられていなければ、読み直した先の失敗では予約せず、回数も使わない", () => {
        reloadForStaleDeploy();
        openNextPage();
        expect(reloadForStaleDeploy()).toBe(false);
        expect(dataset.staleReload).toBeUndefined();
        vi.runAllTimers();
        expect(reloadSpy).toHaveBeenCalledTimes(1);

        expect(reloadForStaleDeploy(true)).toBe(true);
        vi.advanceTimersByTime(1_000);
        expect(reloadSpy).toHaveBeenCalledTimes(2);
    });

    it("予約をやめたら読み直さず、回数も使わない", () => {
        reloadForStaleDeploy();
        openNextPage();
        for (let i = 0; i < 6; i++) {
            expect(reloadForStaleDeploy(true)).toBe(true);
            cancelStaleReload();
        }
        expect(dataset.staleReload).toBeUndefined();
        vi.advanceTimersByTime(20_000);
        expect(reloadSpy).toHaveBeenCalledTimes(1);

        expect(reloadForStaleDeploy(true)).toBe(true);
        vi.advanceTimersByTime(1_000);
        expect(reloadSpy).toHaveBeenCalledTimes(2);
    });

    it("「戻る」で復元した画面から移っても、ほかのページで使った回数を減らさない", () => {
        reloadForStaleDeploy();
        openNextPage();
        // この予約を残したまま別のページへ移り、そこで 3 回目まで読み直して戻ってきた
        expect(reloadForStaleDeploy(true)).toBe(true);
        const used = `3:${Date.now()}`;
        window.sessionStorage.setItem("ramu-shogi:stale-asset-reloads", used);
        cancelStaleReload();
        expect(window.sessionStorage.getItem("ramu-shogi:stale-asset-reloads")).toBe(used);
    });

    it("「戻る」で復元した画面の読み直しは、ほかのページで使った回数に足す", () => {
        reloadForStaleDeploy();
        openNextPage();
        expect(reloadForStaleDeploy(true)).toBe(true);
        window.sessionStorage.setItem("ramu-shogi:stale-asset-reloads", `5:${Date.now()}`);
        vi.advanceTimersByTime(1_000);
        expect(reloadSpy).toHaveBeenCalledTimes(2);
        openNextPage();
        expect(reloadForStaleDeploy(true)).toBe(false);
    });

    it("読み直しを始めた直後に画面を移っても、使った回数を減らさない", () => {
        reloadForStaleDeploy();
        cancelStaleReload();
        expect(reloadForStaleDeploy()).toBe(false);
    });

    it("読み直しが取り消されて同じ画面が続いても、次の失敗からまた読み直せる", () => {
        reloadForStaleDeploy();
        expect(reloadSpy).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(10_000);
        expect(reloadSpy).toHaveBeenCalledTimes(1);
        expect(reloadForStaleDeploy(true)).toBe(true);
        vi.advanceTimersByTime(1_000);
        expect(reloadSpy).toHaveBeenCalledTimes(2);
    });

    it("別のページへ移り始めた直後は読み直しを先へ延ばし、裏の読み込みでは予約しない", () => {
        dataset.leftAt = String(Date.now());
        expect(reloadForStaleDeploy()).toBe(false);
        expect(reloadForStaleDeploy(true)).toBe(true);
        vi.advanceTimersByTime(9_999);
        expect(reloadSpy).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(reloadSpy).toHaveBeenCalledTimes(1);
    });

    it("圏外の失敗では読み直さず、回数も使わない", () => {
        vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
        for (let i = 0; i < 7; i++) expect(reloadForStaleDeploy(true)).toBe(false);
        vi.runAllTimers();
        expect(reloadSpy).not.toHaveBeenCalled();

        vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
        expect(reloadForStaleDeploy()).toBe(true);
        expect(reloadSpy).toHaveBeenCalledTimes(1);
    });

    it("読み直しを待つ間に圏外になったら、通信が戻ってから読み直す", () => {
        reloadForStaleDeploy();
        openNextPage();
        expect(reloadForStaleDeploy(true)).toBe(true);
        const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
        vi.advanceTimersByTime(11_000);
        expect(reloadSpy).toHaveBeenCalledTimes(1);
        online.mockReturnValue(true);
        vi.advanceTimersByTime(10_000);
        expect(reloadSpy).toHaveBeenCalledTimes(2);
    });

    it("圏外で予約を戻すと、通信が戻ってから 1 回だけ数えて読み直す", () => {
        const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
        expect(reloadForStaleDeploy(true, true)).toBe(true);
        vi.advanceTimersByTime(60_000);
        expect(reloadSpy).not.toHaveBeenCalled();
        online.mockReturnValue(true);
        vi.advanceTimersByTime(10_000);
        expect(reloadSpy).toHaveBeenCalledTimes(1);
        expect(window.sessionStorage.getItem("ramu-shogi:stale-asset-reloads")).toMatch(/^1:/);
    });

    it("圏外で戻した予約も、取り消せば通信が戻っても読み直さない", () => {
        const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
        reloadForStaleDeploy(true, true);
        expect(cancelStaleReload()).toBe(true);
        online.mockReturnValue(true);
        vi.advanceTimersByTime(60_000);
        expect(reloadSpy).not.toHaveBeenCalled();
    });

    it("最後の読み直しから 1 分経った失敗は、すぐ読み直すところから数え直す", () => {
        reloadForStaleDeploy();
        openNextPage();
        reloadForStaleDeploy(true);
        vi.advanceTimersByTime(1_000 + 60_000);
        openNextPage();
        reloadSpy.mockClear();
        expect(reloadForStaleDeploy()).toBe(true);
        expect(reloadSpy).toHaveBeenCalledTimes(1);
    });

    it("予約の後で回数を書き込めなくなっても、待ったまま止まらずに読み直す", () => {
        reloadForStaleDeploy();
        openNextPage();
        expect(reloadForStaleDeploy(true)).toBe(true);
        vi.spyOn(window.sessionStorage, "setItem").mockImplementationOnce(() => {
            throw new Error("quota exceeded");
        });
        vi.advanceTimersByTime(1_000);
        expect(reloadSpy).toHaveBeenCalledTimes(2);
    });

    it("sessionStorage の読み取りが不可なら reload しない", () => {
        // happy-dom の sessionStorage は Proxy で restoreAllMocks が効かないため Once で自己復帰させる
        vi.spyOn(window.sessionStorage, "getItem").mockImplementationOnce(() => {
            throw new Error("storage denied");
        });
        expect(reloadForStaleDeploy()).toBe(false);
        expect(reloadSpy).not.toHaveBeenCalled();
    });

    it("回数を書き込めないなら reload しない (ループ防止)", () => {
        vi.spyOn(window.sessionStorage, "setItem").mockImplementationOnce(() => {
            throw new Error("quota exceeded");
        });
        expect(reloadForStaleDeploy()).toBe(false);
        expect(reloadSpy).not.toHaveBeenCalled();
    });
});

describe("installStaleDeployReloadHandlers", () => {
    let reloadSpy: ReturnType<typeof vi.spyOn>;

    beforeAll(() => {
        installStaleDeployReloadHandlers();
    });

    beforeEach(() => {
        window.sessionStorage.clear();
        reloadSpy = vi.spyOn(window.location, "reload").mockImplementation(() => undefined);
        vi.spyOn(Date, "now").mockReturnValue(2_000_000);
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => new Response(null, { status: 404 })),
        );
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it("vite:preloadError で reload し、呼び出し側には元のエラーを渡す", async () => {
        const event = new Event("vite:preloadError", { cancelable: true });
        window.dispatchEvent(event);
        await vi.waitFor(() => expect(reloadSpy).toHaveBeenCalledTimes(1));
        expect(event.defaultPrevented).toBe(false);
    });

    it("stale な unhandledrejection で reload し、preventDefault する", async () => {
        const event = new Event("unhandledrejection", { cancelable: true });
        Object.assign(event, { reason: new Error("error loading dynamically imported module") });
        window.dispatchEvent(event);
        await vi.waitFor(() => expect(reloadSpy).toHaveBeenCalledTimes(1));
        expect(event.defaultPrevented).toBe(true);
    });

    it("stale な error イベントで reload し、preventDefault する", async () => {
        const event = new Event("error", { cancelable: true });
        Object.assign(event, { error: new Error("HTTP status code is not ok") });
        window.dispatchEvent(event);
        await vi.waitFor(() => expect(reloadSpy).toHaveBeenCalledTimes(1));
        expect(event.defaultPrevented).toBe(true);
    });

    it.each(["vite:preloadError", "unhandledrejection", "error"])(
        "圏外と分かる前に通信が切れて起きた %s では、使っている画面を読み直さない",
        async (type) => {
            const fetchMock = vi.fn(async () => {
                throw new TypeError("Failed to fetch");
            });
            vi.stubGlobal("fetch", fetchMock);
            const logged = vi.spyOn(console, "error").mockImplementation(() => {});
            const failure = new Error(
                "Failed to fetch dynamically imported module: /assets/x-abcd.js",
            );
            const event = new Event(type, { cancelable: true });
            Object.assign(event, { payload: failure, reason: failure, error: failure });
            window.dispatchEvent(event);
            await vi.waitFor(() =>
                expect(logged).toHaveBeenCalledWith(expect.any(String), failure),
            );
            expect(fetchMock).toHaveBeenCalledOnce();
            expect(reloadSpy).not.toHaveBeenCalled();
        },
    );

    it.each(["unhandledrejection", "error"])(
        "読み直した先でも起きた %s は、元のエラーを console に残す",
        async (type) => {
            reloadForStaleDeploy();
            openNextPage();
            reloadSpy.mockClear();
            const logged = vi.spyOn(console, "error").mockImplementation(() => {});
            const failure = new Error("HTTP status code is not ok");
            const event = new Event(type, { cancelable: true });
            Object.assign(event, { reason: failure, error: failure });
            window.dispatchEvent(event);
            await vi.waitFor(() =>
                expect(logged).toHaveBeenCalledWith(expect.any(String), failure),
            );
            expect(reloadSpy).not.toHaveBeenCalled();
        },
    );

    it.each(["vite:preloadError", "unhandledrejection", "error"])(
        "%s の後、サーバーの答えを待つ間に別の画面へ移ったら、移った先を読み直さない",
        async (type) => {
            let answer: (response: Response) => void = () => {};
            vi.stubGlobal(
                "fetch",
                vi.fn(() => new Promise<Response>((resolve) => (answer = resolve))),
            );
            const logged = vi.spyOn(console, "error").mockImplementation(() => {});
            const failure = new Error("Unable to preload CSS for /assets/x.css");
            const fail = () => {
                const event = new Event(type, { cancelable: true });
                Object.assign(event, { payload: failure, reason: failure, error: failure });
                window.dispatchEvent(event);
            };
            fail();
            // 予約した読み直しではないので、元の画面へ戻っても予約し直さない
            expect(cancelStaleReload()).toBe(false);
            answer(new Response(null, { status: 404 }));
            await vi.waitFor(() =>
                expect(logged).toHaveBeenCalledWith(expect.any(String), failure),
            );
            expect(reloadSpy).not.toHaveBeenCalled();

            // 移った先で起きた失敗からは回復する
            fail();
            answer(new Response(null, { status: 404 }));
            await vi.waitFor(() => expect(reloadSpy).toHaveBeenCalledOnce());
        },
    );

    it("stale でない unhandledrejection では reload せず preventDefault もしない", () => {
        const event = new Event("unhandledrejection", { cancelable: true });
        Object.assign(event, { reason: new Error("Failed to fetch") });
        window.dispatchEvent(event);
        expect(reloadSpy).not.toHaveBeenCalled();
        expect(event.defaultPrevented).toBe(false);
    });

    it("stale でない error イベントでは reload せず preventDefault もしない", () => {
        const event = new Event("error", { cancelable: true });
        Object.assign(event, { error: new Error("ResizeObserver loop limit exceeded") });
        window.dispatchEvent(event);
        expect(reloadSpy).not.toHaveBeenCalled();
        expect(event.defaultPrevented).toBe(false);
    });
});

describe("assetReturnsNotOk", () => {
    afterEach(() => {
        // restoreAllMocks は stubGlobal を巻き戻さないため fetch stub をリークさせる
        vi.unstubAllGlobals();
    });

    it("non-ok (404) を返すアセットは true", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => ({ ok: false, status: 404 }) as Response),
        );
        await expect(assetReturnsNotOk("/assets/x.wasm")).resolves.toBe(true);
    });

    it("ok (200) のアセットは false", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => ({ ok: true, status: 200 }) as Response),
        );
        await expect(assetReturnsNotOk("/assets/x.wasm")).resolves.toBe(false);
    });

    it("fetch 自体が失敗 (オフライン等) したら stale 断定せず false", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => {
                throw new TypeError("Failed to fetch");
            }),
        );
        await expect(assetReturnsNotOk("/assets/x.wasm")).resolves.toBe(false);
    });

    it("fetch 不在の環境では stale 断定せず false", async () => {
        vi.stubGlobal("fetch", undefined);
        await expect(assetReturnsNotOk("/assets/x.wasm")).resolves.toBe(false);
    });
});
