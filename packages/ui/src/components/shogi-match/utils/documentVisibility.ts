/**
 * タブが表に出ていれば true で解決する（隠れていなければすぐ）。`signal` で待つのをやめると false で解決する。
 * 隠れたタブではタイマーが間引かれ、利用者も盤を見ていないので、時計を動かし始めるのを表に戻るまで待たせる。
 */
export function whenDocumentVisible(signal?: AbortSignal): Promise<boolean> {
    if (signal?.aborted) return Promise.resolve(false);
    if (typeof document === "undefined" || document.visibilityState !== "hidden") {
        return Promise.resolve(true);
    }
    return new Promise((resolve) => {
        const finish = (visible: boolean) => {
            document.removeEventListener("visibilitychange", onChange);
            signal?.removeEventListener("abort", onAbort);
            resolve(visible);
        };
        const onChange = () => {
            if (document.visibilityState !== "hidden") finish(true);
        };
        const onAbort = () => finish(false);
        document.addEventListener("visibilitychange", onChange);
        signal?.addEventListener("abort", onAbort, { once: true });
    });
}
