import type { LastMove } from "@shogi/app-core";
import { type RefObject, useLayoutEffect } from "react";

const SLIDE_MS = 150;

/** 動いた駒を、元のマスから行き先のマスへ滑らせる。打った駒は少し浮かせてから置く */
export function useMoveSlide(
    board: RefObject<HTMLElement | null>,
    lastMove: LastMove | undefined,
    /** 手を戻したときは、戻った先の直前の手をもう一度動かさない */
    forward: boolean,
    /** 盤で動かした駒は、行き先に着いているので滑らせない。次の 1 手だけに効く */
    placedRef: RefObject<boolean>,
): void {
    useLayoutEffect(() => {
        const placed = placedRef.current;
        placedRef.current = false;
        if (placed) return;
        if (!forward || !lastMove?.to || matchMedia("(prefers-reduced-motion: reduce)").matches)
            return;
        const cell = (square: string) =>
            board.current?.querySelector<HTMLElement>(`[data-square="${square}"]`);
        const target = cell(lastMove.to);
        const image = target?.querySelector("img");
        if (!target || !image) return;
        const source = lastMove.from ? cell(lastMove.from) : null;
        if (!source) {
            image.animate([{ transform: "scale(1.25)", opacity: 0.4 }, { transform: "none" }], {
                duration: SLIDE_MS,
                easing: "ease-out",
            });
            return;
        }
        const from = source.getBoundingClientRect();
        const to = target.getBoundingClientRect();
        const x = from.left - to.left;
        const y = from.top - to.top;
        // マスは駒のはみ出しを切るので、滑る間だけ外し、隣のマスより手前に出す
        target.style.overflow = "visible";
        const holder = target.parentElement;
        if (holder) holder.style.zIndex = "10";
        const slide = image.animate(
            [{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }],
            { duration: SLIDE_MS, easing: "ease-out" },
        );
        const settle = () => {
            target.style.overflow = "";
            if (holder) holder.style.zIndex = "";
        };
        slide.onfinish = settle;
        return () => {
            slide.cancel();
            settle();
        };
    }, [board, lastMove, forward, placedRef]);
}
