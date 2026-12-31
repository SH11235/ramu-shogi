/**
 * エンジンが使っている評価関数のファイルを、ほかのタブやほかの処理が整理で消さないための約束。
 *
 * エンジンは、止めた後や作り直しのときに同じ ID のファイルを読み直す。読み込みが済んでいても、
 * 使っている間はファイルが要る。ロックの無い環境では守れないので、そのまま進める。
 */

/** タブをまたぐロック。ブラウザの `navigator.locks` を、使う側が渡す。 */
export interface NnueLocks {
    request(
        name: string,
        options: { mode?: "shared"; ifAvailable?: boolean; signal?: AbortSignal },
        work: (lock: unknown) => Promise<void>,
    ): Promise<unknown>;
}

const lockName = (id: string) => `shogi-nnue-in-use:${id}`;

/** 評価関数を使い始める。返した関数で使い終わる。順番を待たないので、読み込みを遅らせない。 */
function hold(locks: NnueLocks | undefined, id: string): () => void {
    if (!locks) return () => {};
    const waiting = new AbortController();
    let finish: () => void = () => {};
    const finished = new Promise<void>((resolve) => {
        finish = resolve;
    });
    void locks
        .request(lockName(id), { mode: "shared", signal: waiting.signal }, () => finished)
        .catch(() => {});
    return () => {
        waiting.abort();
        finish();
    };
}

/** エンジン 1 つが使っている評価関数の印。最後に読み込めたものを、`release` まで使っているとみなす。 */
export function createNnueHold(locks: NnueLocks | undefined) {
    let current: { id: string; finish: () => void } | null = null;
    let releases = 0;
    return {
        /** `load` の間も印を付け、読み込めたら前の評価関数の印と入れ替える。 */
        async during<T>(id: string, load: () => Promise<T>): Promise<T> {
            const startedAt = releases;
            const next = current?.id === id ? current : { id, finish: hold(locks, id) };
            let loaded = false;
            try {
                const result = await load();
                loaded = releases === startedAt;
                return result;
            } finally {
                if (loaded && current !== next) {
                    current?.finish();
                    current = next;
                } else if (current !== next) {
                    next.finish();
                }
            }
        },
        release() {
            releases += 1;
            current?.finish();
            current = null;
        },
    };
}

/**
 * 使われていなければ消し、使われていれば消さずに終わる。使い終わるのを待って消すと、待つ間に
 * 使い始めたエンジンのファイルまで消えるので、残した分は次の整理に任せる。
 */
export async function deleteUnusedNnue(
    locks: NnueLocks | undefined,
    id: string,
    remove: () => Promise<void>,
): Promise<void> {
    if (!locks) return remove();
    await locks.request(lockName(id), { ifAvailable: true }, async (lock) => {
        if (lock) await remove();
    });
}
