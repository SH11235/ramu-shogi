import type { OpenBook } from "@shogi/book-client";
import { useRouter } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { searchFor } from "./sample";
import { keepUnsaved } from "./unsaved";
import { type BookView, restoreView, type ViewChange } from "./view";

declare module "@tanstack/react-router" {
    interface HistoryState {
        /** 定跡ビューワーで見ていた手順。`id` は開いていた定跡。 */
        book?: { id: string; view: BookView };
    }
}

/** Safari は短い間に履歴を何度も書き換えると例外を投げるので、手送りは止まってから 1 回だけ書く。 */
const REPLACE_DELAY = 300;

/** いまの手順と局面。ブラウザの履歴・URL・端末の「最後に見ていた手順」と合わせる。 */
export function useBookView(book: OpenBook, initial: BookView) {
    const router = useRouter();
    const { history } = router;
    const [view, setView] = useState(initial);
    const latest = useRef(initial);
    const pending = useRef<ReturnType<typeof setTimeout>>(undefined);
    const index = useRef(history.location.state.__TSR_index);
    /** 別の画面か別の定跡へ移っているところ。読み込みが終わるまで、この画面はまだ残っている。 */
    const left = useRef(false);

    function show(next: BookView) {
        latest.current = next;
        setView(next);
    }

    function cancelPending() {
        clearTimeout(pending.current);
        pending.current = undefined;
    }

    const remember = () => book.remember(latest.current.line, latest.current.ply);

    /** 待っている書き込みをやめ、離れた手順は端末にだけ残す。 */
    function settle() {
        if (pending.current === undefined) return;
        cancelPending();
        remember();
    }

    function write(replace: boolean) {
        const { current } = latest;
        remember();
        if (left.current) return;
        void router.navigate({
            to: "/book",
            search: searchFor(current, book.id),
            state: {
                book: { id: book.id, view: current },
                bookOrigin: history.location.state.bookOrigin,
            },
            replace,
            resetScroll: false,
            ignoreBlocker: true,
        });
    }

    /** 非同期の後から呼んでも、そのときの手順に対して進める。 */
    function update(step: (view: BookView) => ViewChange) {
        const change = step(latest.current);
        if (change.view === latest.current) return;
        const waiting = pending.current !== undefined;
        cancelPending();
        if (change.history === "push") {
            if (waiting) {
                // 続けて積むと 1 回の書き込みにまとめられ、戻った先の手数が古いままになる。
                write(true);
                history.flush();
            }
            show(change.view);
            write(false);
            return;
        }
        show(change.view);
        pending.current = setTimeout(() => {
            pending.current = undefined;
            write(true);
        }, REPLACE_DELAY);
    }

    const follow = useEffectEvent(
        ({ location, action }: Parameters<Parameters<typeof history.subscribe>[0]>[0]) => {
            // 重ねた欄が戻るを止めたときも知らせが来るが、履歴の位置は動いていない。
            const moved = location.state.__TSR_index !== index.current;
            index.current = location.state.__TSR_index;
            const saved = location.state.book;
            left.current = saved?.id !== book.id;
            if (left.current) return settle();
            if (!moved || action.type === "PUSH" || action.type === "REPLACE") return;
            cancelPending();
            const restored = restoreView(saved?.view);
            if (!restored) return;
            show(restored);
            book.remember(restored.line, restored.ply);
        },
    );
    useEffect(() => history.subscribe((event) => follow(event)), [history]);
    const onUnmount = useEffectEvent(settle);
    const onPageHide = useEffectEvent(() => {
        if (pending.current === undefined) return;
        remember();
        keepUnsaved(history.location.state, latest.current);
    });
    useEffect(() => {
        const listener = () => onPageHide();
        window.addEventListener("pagehide", listener);
        return () => {
            window.removeEventListener("pagehide", listener);
            onUnmount();
        };
    }, []);

    return { view, latestView: () => latest.current, update };
}
