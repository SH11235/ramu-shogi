/**
 * 同じ `name` の処理を、開いているタブの間でも 1 つずつ行う。Web Locks の無い環境ではそのまま行う。
 * `signal` で、順番を待つのをやめる（始まった `work` は止めない）。
 */
export async function withWebLock<T>(
    name: string,
    work: () => Promise<T>,
    signal?: AbortSignal,
): Promise<T> {
    const locks = globalThis.navigator?.locks;
    return locks ? locks.request(name, { signal }, work) : work();
}
