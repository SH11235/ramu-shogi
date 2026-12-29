import type { AdditionsState } from "@shogi/book-client";
import { useSyncExternalStore } from "react";

/** 知らせは要らない。結果を残した側が state を替えて描き直すので、そのときに読み直す。 */
const unwatched = () => () => undefined;

/**
 * 探した結果を、定跡ごとに残す所。欄を作り直しても、探し直さずに済む。足した手か評価値が替わると `additions` が別の
 * 物になるので、それまでの分は使わない。
 */
export function createKept<T>() {
    const books = new WeakMap<object, { additions: AdditionsState; results: Map<string, T> }>();
    const resultsOf = (book: object, additions: AdditionsState) => {
        const kept = books.get(book);
        return kept?.additions === additions ? kept.results : undefined;
    };
    const get = (book: object, additions: AdditionsState, key: string) =>
        resultsOf(book, additions)?.get(key);
    return {
        get,
        /** 描く間に読む。`get` を呼ぶと、React Compiler が初めの答えを覚えて、後から残した結果が見えない。 */
        useResult: (book: object, additions: AdditionsState, key: string) =>
            useSyncExternalStore(unwatched, () => get(book, additions, key)),
        set(book: object, additions: AdditionsState, key: string, result: T) {
            const results = resultsOf(book, additions) ?? new Map<string, T>();
            books.set(book, { additions, results: results.set(key, result) });
        },
    };
}
