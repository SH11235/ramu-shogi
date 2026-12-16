const queues = new WeakMap<object, Promise<void>>();

/**
 * 非同期に登録する購読を、エフェクトの後始末でそのまま外せる形にする。
 * 同じ `owner` への登録と解除は頼んだ順に 1 つずつ行う。解除が前の登録を追い越すと、
 * 「閉じる確認の用意ができた」の申告が、後から届いた古い解除で取り消されてしまう。
 */
export function subscribe(owner: object, register: () => Promise<() => void>): () => void {
    let disposed = false;
    let unlisten: (() => void) | null = null;
    const enqueue = (step: () => Promise<void> | void) => {
        const next = (queues.get(owner) ?? Promise.resolve()).then(step).catch((error: unknown) => {
            console.error("[tools] failed to subscribe", error);
        });
        queues.set(owner, next);
    };
    enqueue(async () => {
        if (disposed) return;
        unlisten = await register();
    });
    return () => {
        disposed = true;
        enqueue(() => {
            unlisten?.();
            unlisten = null;
        });
    };
}
