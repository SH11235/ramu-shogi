import type { OpenBook } from "@shogi/book-client";
import { useRouter } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { searchFor, seenPlace } from "./link";
import { keepUnsaved } from "./unsaved";
import { type BookView, isBrowsing, restoreView, setPanel, type ViewChange } from "./view";

declare module "@tanstack/react-router" {
    interface HistoryState {
        /**
         * 定跡ビューワーで見ていた手順。`id` は開いていた定跡。`opensPanel` は、欄を開いて積んだ
         * 履歴で、1 つ前が欄を開く前の同じ局面であること。
         */
        book?: { id: string; view: BookView; opensPanel?: boolean };
    }
}

/** Safari は短い間に履歴を何度も書き換えると例外を投げるので、手送りは止まってから 1 回だけ書く。 */
const REPLACE_DELAY = 300;

/**
 * いまの手順と局面。ブラウザの履歴・URL・端末の「最後に見ていた手順」と合わせる。`image` は、いま持っている
 * 画像の印。画像は履歴に残らないので、ほかの画像の欄を開いていた履歴は、欄を閉じた画面にする。
 */
export function useBookView(book: OpenBook, initial: BookView, image: string | null) {
    const router = useRouter();
    const { history } = router;
    const withoutImage = (saved: BookView) =>
        saved.panel === "image" && saved.image !== image ? setPanel(saved, "moves").view : saved;
    const [view, setView] = useState(() => withoutImage(initial));
    const latest = useRef(view);
    const pending = useRef<ReturnType<typeof setTimeout>>(undefined);
    const index = useRef(history.location.state.__TSR_index);
    /** 別の画面か別の定跡へ移っているところ。読み込みが終わるまで、この画面はまだ残っている。 */
    const left = useRef(false);
    /** 閉じた欄の分の履歴を戻しているところ。 */
    const closing = useRef(false);

    function show(next: BookView) {
        latest.current = next;
        setView(next);
    }

    function cancelPending() {
        clearTimeout(pending.current);
        pending.current = undefined;
    }

    const remember = () => book.remember(seenPlace(latest.current));

    /** 待っている書き込みをやめ、離れた手順は端末にだけ残す。 */
    function settle() {
        if (pending.current === undefined) return;
        cancelPending();
        remember();
    }

    function write(replace: boolean, opensPanel = history.location.state.book?.opensPanel) {
        const { current } = latest;
        remember();
        if (left.current) return;
        void router.navigate({
            to: "/book",
            search: searchFor(current, book.id),
            state: {
                book: {
                    id: book.id,
                    view: current,
                    ...(opensPanel && !isBrowsing(current) && { opensPanel }),
                },
                bookOrigin: history.location.state.bookOrigin,
            },
            replace,
            resetScroll: false,
            ignoreBlocker: true,
        });
    }

    /** 非同期の後から呼んでも、そのときの手順に対して進める。 */
    function update(step: (view: BookView) => ViewChange) {
        const before = latest.current;
        const change = step(before);
        if (change.view === before) return;
        if (closing.current) return show(change.view);
        const waiting = pending.current !== undefined;
        cancelPending();
        if (change.history === "push") {
            if (waiting) {
                // 続けて積むと 1 回の書き込みにまとめられ、戻った先の手数が古いままになる。
                write(true);
                history.flush();
            }
            show(change.view);
            write(false, change.view.line === before.line);
            return;
        }
        show(change.view);
        const closes = !isBrowsing(before) && isBrowsing(change.view);
        if (closes && history.location.state.book?.opensPanel) {
            // 残しておくと、次の「戻る」が、何も変わらない 1 回になる。
            closing.current = true;
            history.back();
            return;
        }
        // 遅らせると、その間に戻ったとき、履歴に前の画像の印が残り、進んでもこの画像の欄が開かない。
        if (change.view.image !== before.image) return write(true);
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
            if (action.type === "PUSH" || action.type === "REPLACE") return;
            if (closing.current) {
                closing.current = false;
                return write(true);
            }
            if (!moved) return;
            cancelPending();
            const kept = restoreView(saved?.view);
            if (!kept) return;
            const restored = withoutImage(kept);
            const { panel } = latest.current;
            // 検討の開始と停止は履歴に積まないので、戻る・進むでも変えない。
            const keeps = isBrowsing(restored) && isBrowsing(latest.current);
            show(keeps ? { ...restored, panel } : restored);
            // 欄を閉じた画面にしたら、URL もそれに合わせる。
            if (restored === kept) remember();
            else write(true);
        },
    );
    useEffect(() => history.subscribe((event) => follow(event)), [history]);
    const onMount = useEffectEvent(() => {
        if (latest.current.panel !== initial.panel) write(true);
    });
    const onUnmount = useEffectEvent(settle);
    const onPageHide = useEffectEvent(() => {
        if (pending.current === undefined) return;
        remember();
        keepUnsaved(history.location.state, latest.current);
    });
    useEffect(() => {
        onMount();
        const listener = () => onPageHide();
        window.addEventListener("pagehide", listener);
        return () => {
            window.removeEventListener("pagehide", listener);
            onUnmount();
        };
    }, []);

    return { view, latestView: () => latest.current, update };
}
