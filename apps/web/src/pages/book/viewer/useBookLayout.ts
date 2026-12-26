import { useLayoutEffect, useState } from "react";
import { type BookLayout, bookLayout, unitPx } from "../layout";

/** `probe` は、横幅いっぱいで高さ 100svh の見えない要素に付ける。 */
export function useBookLayout(): {
    probe: (element: HTMLElement | null) => void;
    layout: BookLayout | null;
} {
    const [element, probe] = useState<HTMLElement | null>(null);
    const [size, setSize] = useState<{ w: number; h: number } | null>(null);

    // 測る前の配置を 1 度も描かないように、描画の前に測る。
    useLayoutEffect(() => {
        if (!element) return;
        const measure = () => {
            const unit = unitPx();
            const w = element.clientWidth / unit;
            const h = element.clientHeight / unit;
            setSize((old) => (old?.w === w && old.h === h ? old : { w, h }));
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => observer.disconnect();
    }, [element]);

    return { probe, layout: size && bookLayout(size.w, size.h) };
}
