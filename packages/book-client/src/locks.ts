/** 同じ名前を使うタブのうち、1 つだけが持てるもの。 */
export interface Claim {
    /** 頼んだときに、すぐ取れたか。 */
    held: boolean;
    /** 手放す。取れるのを待っていれば、待つのをやめる。 */
    release(): Promise<void>;
}

/** ロックを取る。ほかのタブが持っていれば、空くのを待って `onGranted` を呼ぶ。 */
export async function claimLock(
    locks: LockManager | undefined,
    name: string,
    onGranted: () => void,
    mode: LockMode = "exclusive",
): Promise<Claim> {
    if (!locks) return { held: true, release: async () => undefined };
    const waiting = new AbortController();
    let release = () => {};
    const released = new Promise<void>((resolve) => {
        release = resolve;
    });
    let finished: Promise<unknown> = Promise.resolve();
    const held = await new Promise<boolean>((resolve) => {
        finished = locks
            .request(name, { ifAvailable: true, mode }, (lock) => {
                resolve(lock !== null);
                return lock ? released : undefined;
            })
            // ロックの口を使わせないページでは、口の無いブラウザと同じに扱う。
            .catch(() => resolve(true));
    });
    if (!held) {
        finished = locks
            .request(name, { signal: waiting.signal, mode }, () => {
                onGranted();
                return released;
            })
            .catch(() => undefined);
    }
    return {
        held,
        async release() {
            waiting.abort();
            release();
            await finished;
        },
    };
}

/** 同じ名前の仕事を、ほかのタブのものも含めて 1 つずつ行う。 */
export async function runInTurn<T>(
    locks: LockManager | undefined,
    name: string,
    work: () => Promise<T>,
    signal?: AbortSignal,
): Promise<T> {
    let started: Promise<T> | undefined;
    const start = () => {
        started ??= work();
        return started;
    };
    await locks?.request(name, { signal }, start).catch(() => signal?.throwIfAborted());
    // ロックの口が無いか、使わせないページでは、そのまま行う。
    return start();
}

/** 誰もロックを持っていなければ `work` を終えてから返る。持たれていれば、空いたときに行うことにして返る。 */
export async function runWhenFree(
    locks: LockManager | undefined,
    name: string,
    work: () => Promise<void>,
): Promise<void> {
    const attempt = async (lock: Lock | null) => {
        if (lock) await work();
        return lock !== null;
    };
    const done = await locks?.request(name, { ifAvailable: true }, attempt).catch(() => undefined);
    if (done === undefined) await work();
    else if (!done) void locks?.request(name, work).catch(() => undefined);
}
