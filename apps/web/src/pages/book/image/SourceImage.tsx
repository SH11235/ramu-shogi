import type { BoardCorners } from "@shogi/board-reader";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { type PointerEvent, useRef, useState } from "react";
import { moveCorner } from "./corners";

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
export interface ImageSize {
    width: number;
    height: number;
}

interface SourceImageProps {
    src: string;
    /** 画像の大きさ。読み込むまでは 0。 */
    size: ImageSize;
    onLoad: (size: ImageSize) => void;
    /** 盤の囲み。無ければ描かない。 */
    corners: BoardCorners | null;
    /** 囲みの中を、置かれた所いっぱいに広げる。 */
    zoomed?: boolean;
    onChange: (corners: BoardCorners) => void;
}

/** 囲みの見つからなかった画像で、利用者が動かす前の四隅。 */
export function guessCorners({ width, height }: ImageSize): BoardCorners {
    const [left, right] = [0.2 * width, 0.8 * width];
    const [top, bottom] = [0.2 * height, 0.8 * height];
    return [
        [left, top],
        [right, top],
        [right, bottom],
        [left, bottom],
    ];
}

/** 四隅を入れる枠。囲みの線と丸が切れない分だけ、外に広げる。 */
function frameOf(corners: BoardCorners) {
    const xs = corners.map(([x]) => x);
    const ys = corners.map(([, y]) => y);
    const [left, top] = [Math.min(...xs), Math.min(...ys)];
    const [width, height] = [Math.max(...xs) - left, Math.max(...ys) - top];
    const pad = 0.03 * Math.max(width, height);
    return { x: left + width / 2, y: top + height / 2, width: width + pad, height: height + pad };
}

/** 渡された画像と、盤の囲み。置かれた所いっぱいに広げる。 */
export function SourceImage({
    src,
    size,
    onLoad,
    corners,
    zoomed = false,
    onChange,
}: SourceImageProps) {
    const [preview, setPreview] = useState<BoardCorners>();
    const image = useRef<HTMLImageElement>(null);
    const start = useRef<{ id: number; x: number; y: number } | undefined>(undefined);
    const { width, height } = size;
    const quad = preview ?? corners;
    const frame =
        zoomed && corners
            ? frameOf(corners)
            : { x: width / 2, y: height / 2, width: width || 1, height: height || 1 };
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
        <div className="flex size-full min-h-0 items-center justify-center overflow-hidden p-5 [container-type:size]">
            <div
                className={cn("relative flex", width ? "shrink-0" : "max-h-full max-w-full")}
                style={
                    width
                        ? {
                              width: `min(${(100 * width) / frame.width}cqw, ${(100 * width) / frame.height}cqh)`,
                              aspectRatio: width / height,
                              transform: `translate(${50 - (100 * frame.x) / width}%, ${50 - (100 * frame.y) / height}%)`,
                          }
                        : undefined
                }
            >
                <img
                    ref={image}
                    src={src}
                    alt={t("bookPage.image.source")}
                    draggable={false}
                    onLoad={(e) =>
                        onLoad({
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
                                    if (next && next !== corners) onChange(next);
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
                                    if (next !== quad) onChange(next);
                                }}
                            >
                                <span className="size-4 rounded-full border-2 border-background bg-shogi-selected-ring shadow-sm" />
                            </button>
                        ))}
                    </>
                )}
            </div>
        </div>
    );
}
