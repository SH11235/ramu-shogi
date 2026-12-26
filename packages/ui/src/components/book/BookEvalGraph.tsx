import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { type PointerEvent, useState } from "react";

export function bookScale(values: readonly (number | null)[]) {
    const scores = values.filter((v) => v !== null);
    if (!scores.length) return null;
    return (
        [50, 100, 200, 500, 1000, 3000].find(
            (scale) => scores.filter((v) => Math.abs(v) <= scale).length * 10 >= scores.length * 9,
        ) ?? 3000
    );
}

const LABEL_GAP = 10;
/** 線と一緒に伸び縮みするように、字の大きさも `viewBox` の単位で書く。 */
const FONT_SIZE = 12;
/** 字のおおよその幅。 */
const textWidth = (text: string) =>
    [...text].reduce((sum, letter) => sum + (letter > "\u2e80" ? FONT_SIZE : 7), 0);

export interface BookEvalGraphProps {
    values: readonly (number | null)[];
    currentPly: number;
    /** 読み上げる、いまの手数と評価値。 */
    currentText: string;
    startPly?: number;
    bookPlies?: ReadonlySet<number>;
    /** 下端の線が何かを、線の無い右端に書く言葉。 */
    bookLabel?: string;
    /** 描く大きさ。高さは、置いた所の幅に合わせて同じ割合で変わる。 */
    width: number;
    height: number;
    /** 縦の目盛りの字を出さず、幅を全部使う。 */
    compact?: boolean;
    emptyLabel: string;
    onPlySelect: (ply: number) => void;
}

export function BookEvalGraph({
    values,
    currentPly,
    currentText,
    startPly = 0,
    bookPlies,
    bookLabel,
    width,
    height,
    compact = false,
    emptyLabel,
    onPlySelect,
}: BookEvalGraphProps) {
    // 指やマウスで触れたときも `focus()` を呼ぶので、`:focus-visible` だけでは見分けられない。
    const [touched, setTouched] = useState(false);
    const scale = bookScale(values);
    const h = Math.max(40, height);
    if (scale === null)
        return (
            <div
                className="flex w-full items-center justify-center text-xs text-wafuu-sumi-light"
                style={{ aspectRatio: `${width} / ${h}` }}
            >
                {emptyLabel}
            </div>
        );
    const last = values.length - 1;
    const left = compact ? 5 : 44;
    const right = width - 5;
    const step = (right - left) / Math.max(1, last);
    const bottom = h - (bookPlies ? 10 : 6);
    const x = (ply: number) => left + step * ply;
    const y = (value: number) =>
        6 + ((bottom - 6) * (1 - Math.max(-1, Math.min(1, value / scale)))) / 2;
    const currentIndex = currentPly - startPly;
    const current = values[currentIndex];
    // いまの手の縦線が字に重なるときは、字を縦線の左へよける。
    const cursor = x(currentIndex);
    const labelEnd =
        bookLabel && cursor > right - textWidth(bookLabel) - LABEL_GAP ? cursor - LABEL_GAP : right;
    const line = values
        .map((v, i) => (v === null ? "" : `${values[i - 1] == null ? "M" : "L"}${x(i)} ${y(v)}`))
        .join(" ");
    function scrub(e: PointerEvent<HTMLInputElement>) {
        const box = e.currentTarget.getBoundingClientRect();
        const offset = ((e.clientX - box.left) * width) / box.width;
        onPlySelect(startPly + Math.max(0, Math.min(last, Math.round((offset - left) / step))));
    }
    return (
        <div
            className={cn(
                "relative w-full text-wafuu-sumi",
                !touched && "has-[:focus-visible]:focus-ring-inset",
            )}
        >
            <svg
                aria-hidden="true"
                viewBox={`0 0 ${width} ${h}`}
                fontSize={FONT_SIZE}
                className="block w-full overflow-visible"
            >
                {!compact && (
                    <g className="fill-wafuu-sumi-light font-mono" textAnchor="end">
                        <text x={left - 6} y={11}>
                            +{scale}
                        </text>
                        <text x={left - 6} y={bottom + 4}>
                            -{scale}
                        </text>
                    </g>
                )}
                <path d={`M${left} ${y(0)}H${right}`} className="stroke-border" />
                <path d={line} stroke="currentColor" fill="none" strokeWidth={1.5} />
                <path
                    d={`M${cursor} 0V${bottom + 5}`}
                    className="stroke-wafuu-kin"
                    strokeWidth={2}
                />
                {values.map((value, ply) => {
                    if (value === null) return null;
                    const cx = x(ply),
                        cy = y(value);
                    if (Math.abs(value) > scale)
                        return (
                            <path
                                key={cx}
                                transform={`translate(${cx} ${cy}) scale(1 ${value > 0 ? 1 : -1})`}
                                d="M-4 3L0 -4L4 3Z"
                                className={
                                    ply === currentIndex
                                        ? "fill-wafuu-kin stroke-wafuu-sumi"
                                        : undefined
                                }
                                fill="currentColor"
                            />
                        );
                    return values[ply - 1] == null && values[ply + 1] == null ? (
                        <circle key={cx} cx={cx} cy={cy} r={2} fill="currentColor" />
                    ) : null;
                })}
                {current != null && Math.abs(current) <= scale && (
                    <circle
                        cx={cursor}
                        cy={y(current)}
                        r={4}
                        stroke="currentColor"
                        className="fill-wafuu-kin"
                    />
                )}
                {bookLabel && (
                    <text x={labelEnd} y={h - 8} textAnchor="end" className="fill-wafuu-sumi-light">
                        {bookLabel}
                    </text>
                )}
                {bookPlies && (
                    <path
                        fill="currentColor"
                        d={Array.from(bookPlies, (p) => p - startPly)
                            .filter((p) => p > 0 && p <= last)
                            .map((p) => `M${x(p - 1)} ${h - 4}H${x(p)}v4H${x(p - 1)}Z`)
                            .join(" ")}
                    />
                )}
            </svg>
            <input
                type="range"
                min={startPly}
                max={startPly + last}
                value={currentPly}
                aria-label={t("match.evalGraph.graphLabel")}
                aria-valuetext={currentText}
                className="absolute inset-0 h-full w-full cursor-crosshair touch-none opacity-0"
                onChange={(e) => onPlySelect(e.currentTarget.valueAsNumber)}
                onBlur={() => setTouched(false)}
                onKeyDown={() => setTouched(false)}
                onPointerDown={(e) => {
                    if (e.button !== 0 || !e.isPrimary) return;
                    e.preventDefault();
                    setTouched(true);
                    e.currentTarget.focus({ preventScroll: true });
                    e.currentTarget.setPointerCapture(e.pointerId);
                    scrub(e);
                }}
                onPointerMove={(e) => {
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) scrub(e);
                }}
            />
        </div>
    );
}
