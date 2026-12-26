import type { BoardCorners } from "@shogi/board-reader";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { type PointerEvent, useRef, useState } from "react";
import { moveCorner } from "./corners";
import { secondary } from "./PositionControls";

const labels = [
    "bookPage.image.topLeft",
    "bookPage.image.topRight",
    "bookPage.image.bottomRight",
    "bookPage.image.bottomLeft",
] as const;
const directions: Record<string, readonly [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
};
export interface SourceProps {
    src: string;
    corners?: BoardCorners;
    /** 盤が見つからなかった。四隅を利用者が合わせ、そろってから読む。 */
    missed: boolean;
    read: (corners: BoardCorners) => void;
    /** 読まずに、四隅だけを合わせる。 */
    fit: (corners: BoardCorners) => void;
    reverse: () => void;
    replace: () => void;
    kind: "middle" | "phone" | "wide" | "tall";
}
/** 盤が見つからなかった画像で、利用者が動かす前の四隅。 */
function guess(width: number, height: number): BoardCorners {
    const [left, right] = [0.2 * width, 0.8 * width];
    const [top, bottom] = [0.2 * height, 0.8 * height];
    return [
        [left, top],
        [right, top],
        [right, bottom],
        [left, bottom],
    ];
}

export function SourceImage({
    src,
    corners: found,
    missed,
    read,
    fit,
    reverse,
    replace,
    kind,
}: SourceProps) {
    const [size, setSize] = useState({ width: 0, height: 0 });
    const [preview, setPreview] = useState<BoardCorners>();
    const image = useRef<HTMLImageElement>(null);
    const start = useRef<{ id: number; x: number; y: number } | undefined>(undefined);
    const { width, height } = size;
    const corners = missed && width > 0 ? (found ?? guess(width, height)) : found;
    const settle = missed ? fit : read;
    const quad = preview ?? corners;
    function moved(e: PointerEvent, i: number) {
        const rect = image.current?.getBoundingClientRect();
        const origin = start.current;
        if (!rect || !corners || !origin || origin.id !== e.pointerId) return;
        return moveCorner(
            corners,
            i,
            corners[i][0] + ((e.clientX - origin.x) * width) / rect.width,
            corners[i][1] + ((e.clientY - origin.y) * height) / rect.height,
            width,
            height,
        );
    }
    return (
        <div
            className={cn(
                "flex min-h-0 flex-col",
                kind === "phone" && "flex-1",
                kind === "tall" && "h-full",
            )}
        >
            <div
                className={cn(
                    "flex min-h-0 items-center justify-center p-5 [container-type:size]",
                    kind === "wide" && "aspect-square w-full",
                    kind === "middle" && "h-60",
                    (kind === "phone" || kind === "tall") && "flex-1",
                )}
            >
                <div
                    className="relative flex max-h-full max-w-full"
                    style={
                        width
                            ? {
                                  width: `min(100cqw, ${(100 * width) / height}cqh)`,
                                  aspectRatio: width / height,
                              }
                            : undefined
                    }
                >
                    <img
                        ref={image}
                        src={src}
                        alt={t("bookPage.image.overlay")}
                        draggable={false}
                        onLoad={(e) =>
                            setSize({
                                width: e.currentTarget.naturalWidth,
                                height: e.currentTarget.naturalHeight,
                            })
                        }
                        className="block size-full object-contain"
                    />
                    {quad && width > 0 && (
                        <>
                            <svg
                                aria-hidden="true"
                                viewBox={`0 0 ${width} ${height}`}
                                preserveAspectRatio="none"
                                className="pointer-events-none absolute inset-0 size-full text-shogi-selected-ring"
                            >
                                <polygon
                                    points={quad.map((point) => point.join(",")).join(" ")}
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                    vectorEffect="non-scaling-stroke"
                                />
                            </svg>
                            {quad.map(([x, y], i) => (
                                <button
                                    type="button"
                                    key={labels[i]}
                                    aria-label={t(labels[i])}
                                    className="absolute flex size-10 -translate-x-1/2 -translate-y-1/2 touch-none items-center justify-center rounded-full cursor-move focus-visible:ring-2 focus-visible:ring-shogi-selected-ring"
                                    style={{
                                        left: `${(100 * x) / width}%`,
                                        top: `${(100 * y) / height}%`,
                                    }}
                                    onPointerDown={(e) => {
                                        if (!e.isPrimary || e.button !== 0) return;
                                        e.currentTarget.setPointerCapture(e.pointerId);
                                        start.current = {
                                            id: e.pointerId,
                                            x: e.clientX,
                                            y: e.clientY,
                                        };
                                    }}
                                    onPointerMove={(e) => {
                                        const next = moved(e, i);
                                        if (next) setPreview(next);
                                    }}
                                    onPointerCancel={() => {
                                        start.current = undefined;
                                        setPreview(undefined);
                                    }}
                                    onPointerUp={(e) => {
                                        const next = moved(e, i);
                                        start.current = undefined;
                                        setPreview(undefined);
                                        if (next && next !== corners) settle(next);
                                    }}
                                    onKeyDown={(e) => {
                                        const dir = directions[e.key];
                                        if (!dir) return;
                                        e.preventDefault();
                                        e.stopPropagation();
                                        const step = e.shiftKey ? 10 : 1;
                                        const next = moveCorner(
                                            quad,
                                            i,
                                            x + dir[0] * step,
                                            y + dir[1] * step,
                                            width,
                                            height,
                                        );
                                        if (next !== quad) settle(next);
                                    }}
                                >
                                    <span className="size-4 rounded-full border-2 border-background bg-shogi-selected-ring shadow-sm" />
                                </button>
                            ))}
                        </>
                    )}
                </div>
            </div>
            <div className="flex shrink-0 flex-wrap justify-center gap-2 py-1">
                {missed && corners && (
                    <button type="button" className={secondary} onClick={() => read(corners)}>
                        {t("bookPage.image.readFitted")}
                    </button>
                )}
                {!missed && corners && (
                    <button type="button" className={secondary} onClick={reverse}>
                        {t("bookPage.image.reverse")}
                    </button>
                )}
                <button type="button" className={secondary} onClick={replace}>
                    {t("bookPage.image.replace")}
                </button>
            </div>
        </div>
    );
}
