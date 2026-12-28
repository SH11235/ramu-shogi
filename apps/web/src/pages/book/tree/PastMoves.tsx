import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { rem, TREE_BAR, type TreeColumns, unitPx } from "../layout";
import { useBookViewer } from "../viewer/context";
import { PastBar } from "./PastBar";
import { PastColumn } from "./PastColumn";
import { POKE } from "./PastRow";
import type { TreeView } from "./useTreeView";

/** 横に送って見せる時間。 */
const SLIDE_MS = 220;
/** 見える列の左右に、余分に描く列の数。 */
const OVERSCAN = 2;
const reducesMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

interface PastMovesProps extends Pick<TreeColumns, "count" | "width"> {
    height: number;
    restOf: TreeView["restOf"];
}

/** 縦に積む言葉。漢字を使わない言語では手数だけを積み、全文は読み上げに渡す。 */
function Upright({ children: text }: { children: string }) {
    const parts = text.match(/\p{Script=Han}/u.test(text) ? /\d+|\D/g : /\d+|[–〜]/g) ?? [];
    // 幅は 2 桁までしか入らない。
    const steps = parts.flatMap((part) => (part.length > 2 ? [...part] : [part]));
    return (
        <>
            <span className="sr-only">{text}</span>
            <span aria-hidden className="flex flex-col items-center">
                {steps.map((step, i) => (
                    <span
                        key={`${step} ${i}`}
                        className={cn("block", /[–〜]/.test(step) && "rotate-90")}
                    >
                        {step}
                    </span>
                ))}
            </span>
        </>
    );
}

/** いままでの手。1 手数を 1 列にし、いまの手の列を右の端に置く。前の列は、横に送って見る。 */
export function PastMoves({ count, width, height, restOf }: PastMovesProps) {
    const { line, current } = useBookViewer();
    const scroller = useRef<HTMLDivElement>(null);
    const strip = useRef<HTMLDivElement>(null);
    const isPlaced = useRef(false);
    const first = line[0].ply;
    const total = current.ply - first + 1;
    /** いまの手の列を右の端に置いたときの、いちばん左の列。 */
    const home = Math.max(0, total - count);
    const [place, setPlace] = useState(home);
    const [at, setAt] = useState({ ply: current.ply, sfen: current.sfen });
    // 局面が替わったら、いまの手の列へ戻る。
    if (at.ply !== current.ply || at.sfen !== current.sfen) {
        setAt({ ply: current.ply, sfen: current.sfen });
        setPlace(home);
    }
    const left = Math.min(place, home);
    const isAway = left < home;
    const settle = useEffectEvent(() => {
        const element = scroller.current;
        if (!element) return;
        const from = element.scrollLeft;
        const to = home * width * unitPx();
        element.scrollLeft = to;
        const most = count * width * unitPx();
        const shift = isPlaced.current ? Math.max(-most, Math.min(to - from, most)) : 0;
        isPlaced.current = true;
        if (shift === 0 || reducesMotion()) return;
        strip.current?.animate?.([{ transform: `translateX(${shift}px)` }, { transform: "none" }], {
            duration: SLIDE_MS,
            easing: "ease-out",
        });
    });
    // 列の幅が替わったときも、いまの手の列を右の端に合わせ直す。
    useLayoutEffect(() => {
        if (width > 0 && at.sfen) settle();
    }, [at, width, count]);

    const slideTo = (index: number) =>
        scroller.current?.scrollTo({
            left: Math.max(0, Math.min(index, home)) * width * unitPx(),
            behavior: reducesMotion() ? "auto" : "smooth",
        });

    const placeOf = (index: number) => ({
        left: rem((index + Math.max(0, count - total)) * width),
        width: rem(width),
    });
    /** 送って見えなくなった、最初の列の手数。 */
    const from = first + left + count;
    return (
        <section
            aria-label={t("bookPage.tree.past")}
            className="relative flex shrink-0 flex-col border-e border-border"
            style={{ width: rem(count * width), height: rem(height) }}
        >
            <PastBar
                width={count * width}
                left={first + left}
                isAway={isAway}
                onShow={(ply) => slideTo(ply - first)}
            />
            <div
                ref={scroller}
                tabIndex={-1}
                className="isolate min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain outline-none [scrollbar-width:none]"
                onScroll={({ currentTarget }) =>
                    setPlace(Math.round(currentTarget.scrollLeft / unitPx() / width))
                }
            >
                <div
                    className="relative h-full"
                    style={{ width: rem(Math.max(total, count) * width) }}
                >
                    {/* 止まる所。列と一緒に動かすと、動いている間に止まる所がずれ、列を描き替えるたびに数が替わる。 */}
                    {Array.from({ length: total }, (_, i) => (
                        <span
                            key={`${first + i}`}
                            aria-hidden="true"
                            className="absolute inset-y-0 snap-start"
                            style={placeOf(i)}
                        />
                    ))}
                    <div ref={strip} className="absolute inset-0">
                        {Array.from({ length: total }, (_, i) => i)
                            .filter((i) => i >= left - OVERSCAN && i < left + count + OVERSCAN)
                            .map((i) => (
                                <div
                                    key={`${first + i} ${line[Math.max(0, i - 1)].sfen}`}
                                    className="absolute inset-y-0"
                                    style={placeOf(i)}
                                >
                                    <PastColumn
                                        ply={first + i}
                                        width={width}
                                        height={height - TREE_BAR}
                                        restOf={restOf}
                                    />
                                </div>
                            ))}
                    </div>
                </div>
            </div>
            {isAway && (
                <span
                    className="pointer-events-none absolute right-0 bottom-0 flex justify-center bg-wafuu-washi-warm pt-2 text-xs leading-3 text-wafuu-sumi"
                    style={{ width: rem(POKE), top: rem(TREE_BAR) }}
                >
                    <Upright>
                        {from === current.ply
                            ? t("bookPage.viewer.ply", { n: from })
                            : t("bookPage.tree.skipped", { from, to: current.ply })}
                    </Upright>
                </span>
            )}
        </section>
    );
}
