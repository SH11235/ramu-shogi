import { t } from "@shogi/i18n";
import { useEffectEvent, useLayoutEffect, useRef } from "react";
import { rem, TREE_BAR, type TreeColumns, unitPx } from "../layout";
import { useBookViewer } from "../viewer/context";
import { PastBar } from "./PastBar";
import { PastColumn } from "./PastColumn";
import type { TreeView } from "./useTreeView";

/** 列が横にずれるのを見せる時間。 */
const SLIDE_MS = 220;
const reducesMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

interface PastMovesProps extends Pick<TreeColumns, "count" | "width"> {
    height: number;
    restOf: TreeView["restOf"];
}

/** いままでの手。1 手数を 1 列にし、いまの手の列を右の端に置く。それより前の手数へは、上の帯の札で移る。 */
export function PastMoves({ count, width, height, restOf }: PastMovesProps) {
    const { line, current } = useBookViewer();
    const strip = useRef<HTMLDivElement>(null);
    const first = line[0].ply;
    const total = current.ply - first + 1;
    /** いちばん左の列。 */
    const left = Math.max(0, total - count);

    const before = useRef(left);
    const slide = useEffectEvent((to: number) => {
        const shift = Math.max(-count, Math.min(to - before.current, count));
        before.current = to;
        if (shift === 0 || reducesMotion()) return;
        const from = `translateX(${shift * width * unitPx()}px)`;
        strip.current?.animate?.([{ transform: from }, { transform: "none" }], {
            duration: SLIDE_MS,
            easing: "ease-out",
        });
    });
    useLayoutEffect(() => slide(left), [left]);

    return (
        <section
            aria-label={t("bookPage.tree.past")}
            // 右の列との境の線。枠にすると、列の入る幅が線の分だけ足りない。
            className="relative flex shrink-0 flex-col overflow-hidden after:pointer-events-none after:absolute after:inset-y-0 after:end-0 after:z-2 after:w-px after:bg-border"
            style={{ width: rem(count * width), height: rem(height) }}
        >
            <PastBar width={count * width} left={first + left} />
            <div ref={strip} className="flex min-h-0 flex-1 justify-end">
                {Array.from({ length: total - left }, (_, i) => left + i).map((i) => (
                    <PastColumn
                        key={`${first + i} ${line[Math.max(0, i - 1)].sfen}`}
                        ply={first + i}
                        width={width}
                        height={height - TREE_BAR}
                        restOf={restOf}
                    />
                ))}
            </div>
        </section>
    );
}
