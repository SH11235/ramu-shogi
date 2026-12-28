import { useSyncExternalStore } from "react";

interface Store<T> {
    read: () => T;
    change: (next: (old: T) => T) => void;
    subscribe: (listener: () => void) => () => void;
}

function createStore<T>(initial: T): Store<T> {
    let value = initial;
    const listeners = new Set<() => void>();
    return {
        read: () => value,
        change(next) {
            value = next(value);
            for (const listener of listeners) listener();
        },
        subscribe(listener) {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },
    };
}

/**
 * 定跡 `book` ごとに 1 つだけ持つ値の hook を作る。表とツリーの列は同じ局面を並べるので、一方で調べた物を
 * もう一方でも使う。
 */
export function createShared<T>(initial: T) {
    const stores = new WeakMap<object, Store<T>>();
    return function useShared(book: object): readonly [T, Store<T>["change"]] {
        const store = stores.get(book) ?? createStore(initial);
        stores.set(book, store);
        return [useSyncExternalStore(store.subscribe, store.read), store.change];
    };
}
