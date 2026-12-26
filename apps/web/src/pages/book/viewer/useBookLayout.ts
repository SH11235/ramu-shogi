import { useNoticeSpace } from "@shogi/ui/components/book/noticeSpace";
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

/**
 * スマホで下端に重なる、押すまで残る知らせの分だけ、欄を低くする高さと、ページを伸ばす高さ。
 * 縦に送る低い窓では、欄を低くすると中身を送る所が残らないので、代わりにページを伸ばす。
 */
export function useNoticeRoom(layout: BookLayout | null): { panel: number; page: number } {
    const notice = useNoticeSpace() / unitPx();
    if (layout?.kind !== "phone") return { panel: 0, page: 0 };
    if (layout.pageHeight > layout.h) return { panel: 0, page: notice };
    return { panel: Math.min(notice, layout.panelHeight / 2), page: 0 };
}
