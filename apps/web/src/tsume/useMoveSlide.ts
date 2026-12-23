import type { LastMove } from "@shogi/app-core";
import { type RefObject, useLayoutEffect } from "react";

const SLIDE_MS = 150;

/** 動いた駒を、元のマスから行き先のマスへ滑らせる。打った駒は少し浮かせてから置く */
export function useMoveSlide(
    board: RefObject<HTMLElement | null>,
    lastMove: LastMove | undefined,
    /** 手を戻したときは、戻った先の直前の手をもう一度動かさない */
    forward: boolean,
): void {
    useLayoutEffect(() => {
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
        // 受け方の駒は親ごと逆さなので、画面の向きを駒の向きに直す
        const upsideDown = image.parentElement?.className.includes("rotate-180") ? -1 : 1;
        const from = source.getBoundingClientRect();
        const to = target.getBoundingClientRect();
        const x = (from.left - to.left) * upsideDown;
        const y = (from.top - to.top) * upsideDown;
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
    }, [board, lastMove, forward]);
}
