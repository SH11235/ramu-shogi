import type { BoardCorners } from "@shogi/board-reader";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { squareLabel } from "@shogi/ui/notation/moveDisplay";
import { Popover, PopoverContent, PopoverTrigger } from "@shogi/ui/primitives/popover";
import { useEffect, useState } from "react";
import { cellCrop } from "./corners";
import { PieceImage } from "./Pieces";
import { correct, type Draft, squares } from "./reading";

const codes = ["K", "R", "B", "G", "S", "N", "L", "P", "+R", "+B", "+S", "+N", "+L", "+P"];
const all = [...codes, ...codes.map((code) => code.toLowerCase()), ""];
const choice =
    "flex size-11 items-center justify-center rounded-md hover:bg-wafuu-washi-warm aria-pressed:ring-1 aria-pressed:ring-inset aria-pressed:ring-shogi-selected-ring";
function OtherPieces({ piece, choose }: { piece: string; choose: (code: string) => void }) {
    const [open, setOpen] = useState(false);
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger className={cn(choice, "text-xs text-wafuu-ai")}>
                {t("bookPage.image.more")}
            </PopoverTrigger>
            <PopoverContent
                collisionPadding={4}
                className="grid max-h-[var(--radix-popover-content-available-height)] w-fit grid-cols-6 overflow-y-auto bg-background p-2 text-wafuu-sumi"
            >
                {all.map((code) => (
                    <button
                        type="button"
                        key={code}
                        className={choice}
                        aria-pressed={piece === code}
                        onClick={() => {
                            setOpen(false);
                            choose(code);
                        }}
                    >
                        <PieceImage code={code} />
                    </button>
                ))}
            </PopoverContent>
        </Popover>
    );
}

export function ReviewRows({
    draft,
    setDraft,
    corners,
    src,
    phone,
    warning,
    total,
}: {
    draft: Draft;
    setDraft: (draft: Draft) => void;
    corners: BoardCorners;
    src: string;
    phone: boolean;
    warning: boolean;
    total: number;
}) {
    const notation = useMoveDisplayNotation();
    const [size, setSize] = useState({ width: 0, height: 0 });
    useEffect(() => {
        const image = new Image();
        image.onload = () => setSize({ width: image.naturalWidth, height: image.naturalHeight });
        image.src = src;
        return () => {
            image.onload = null;
        };
    }, [src]);
    const n = draft.queue.length;
    return (
        <>
            {warning && <p className="text-sm text-wafuu-sumi">{t("bookPage.image.warning")}</p>}
            <div className="flex min-h-8 items-center justify-between text-sm" aria-live="polite">
                {n ? t("bookPage.image.check", { n }) : t("bookPage.image.checked")}
                {phone && n > 0 && (
                    <span className="font-mono text-xs">
                        {Math.max(total, n) - n + 1} / {Math.max(total, n)}
                    </span>
                )}
            </div>
            {(phone ? draft.queue.slice(0, 1) : draft.queue).map((i) => {
                const cell = draft.cells[i];
                const { x, y, width, height } = cellCrop(corners, draft.reversed ? 80 - i : i);
                const choose = (code: string) => setDraft(correct(draft, i, code));
                return (
                    <div
                        key={i}
                        className="flex h-14 items-center justify-center gap-1 border-b border-border"
                    >
                        <span className="whitespace-nowrap text-sm">
                            {squareLabel(notation, squares[i])}
                        </span>
                        <svg
                            aria-hidden="true"
                            viewBox={`${x} ${y} ${width} ${height}`}
                            className={cn(
                                "size-11 overflow-hidden",
                                draft.reversed && "rotate-180",
                            )}
                        >
                            <image href={src} width={size.width} height={size.height} />
                        </svg>
                        {cell.choices.map((code) => (
                            <button
                                key={code}
                                type="button"
                                className={choice}
                                aria-pressed={cell.piece === code}
                                onClick={() => choose(code)}
                            >
                                <PieceImage code={code} />
                            </button>
                        ))}
                        <OtherPieces piece={cell.piece} choose={choose} />
                    </div>
                );
            })}
        </>
    );
}
