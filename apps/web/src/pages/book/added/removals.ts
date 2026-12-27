import type { AddedGroup, OpenBook } from "@shogi/book-client";

/** 1 度に取り消したまとまりと、そのことを知らせる文。 */
export interface Removal {
    message: string;
    groups: AddedGroup[];
}

function createRemovals() {
    let all: readonly Removal[] = [];
    const listeners = new Set<() => void>();
    function set(next: readonly Removal[]) {
        all = next;
        for (const listener of [...listeners]) listener();
    }
    return {
        get: () => all,
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },
        add: (removal: Removal) => set([...all, removal]),
        drop: (removal: Removal) => set(all.filter((other) => other !== removal)),
    };
}

/** 取り消したものは、欄を閉じても、定跡を閉じるまで元に戻せる。 */
const stores = new WeakMap<OpenBook, ReturnType<typeof createRemovals>>();

export function removalsOf(book: OpenBook) {
    const found = stores.get(book);
    if (found) return found;
    const created = createRemovals();
    stores.set(book, created);
    return created;
}
