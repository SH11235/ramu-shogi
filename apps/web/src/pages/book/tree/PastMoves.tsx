import { t } from "@shogi/i18n";
import { useEffectEvent, useLayoutEffect, useRef } from "react";
import { rem, type TreeColumns, unitPx } from "../layout";
import { useBookViewer } from "../viewer/context";
import { PastColumn, StartColumn } from "./PastColumn";
import type { TreeView } from "./useTreeView";

/** 列が横にずれるのを見せる時間。 */
const SLIDE_MS = 220;
const reducesMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

interface PastMovesProps extends Pick<TreeColumns, "count" | "width"> {
    height: number;
    restOf: TreeView["restOf"];
}

/** いままでの手。1 手数を 1 列にし、いまの手の列を右の端に置く。 */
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
            className="shrink-0 overflow-hidden"
            style={{ width: rem(count * width), height: rem(height) }}
        >
            <div ref={strip} className="flex h-full justify-end">
                {Array.from({ length: total - left }, (_, i) => left + i).map((i) =>
                    i === 0 ? (
                        <StartColumn key={`${first}`} width={width} height={height} />
                    ) : (
                        <PastColumn
                            key={`${first + i} ${line[i - 1].sfen}`}
                            index={i}
                            width={width}
                            height={height}
                            restOf={restOf}
                        />
                    ),
                )}
            </div>
        </section>
    );
}
