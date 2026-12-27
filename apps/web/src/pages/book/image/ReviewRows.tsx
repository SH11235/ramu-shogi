import type { BoardCorners } from "@shogi/board-reader";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { UndoIcon } from "@shogi/ui/components/line-icons";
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
    "flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-md hover:bg-wafuu-washi-warm focus-visible:focus-ring-inset aria-pressed:bg-wafuu-washi-warm aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-shogi-selected-ring";

interface OtherPiecesProps {
    piece: string;
    flip: boolean;
    choose: (code: string) => void;
}

function OtherPieces({ piece, flip, choose }: OtherPiecesProps) {
    const [open, setOpen] = useState(false);
    return (
        <Popover modal open={open} onOpenChange={setOpen}>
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
                        <PieceImage code={code} flip={flip} />
                    </button>
                ))}
            </PopoverContent>
        </Popover>
    );
}

interface ReviewRowsProps {
    draft: Draft;
    setDraft: (draft: Draft) => void;
    /** 読み取りに使った囲み。升ごとの切り抜きに使う。 */
    corners: BoardCorners;
    src: string;
}

/** 見直す升。1 行に、画像の切り抜きと、その駒の候補を並べる。直した升も残し、読み取ったとおりに戻せる。 */
export function ReviewRows({ draft, setDraft, corners, src }: ReviewRowsProps) {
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
    return (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(17.5rem,1fr))] gap-x-4">
            {draft.rows.map((i) => {
                const { piece, choices, read, doubtful } = draft.cells[i];
                const { x, y, width, height } = cellCrop(corners, draft.reversed ? 80 - i : i);
                const shown = choices.includes(piece) ? choices : [...choices.slice(0, 2), piece];
                const name = squareLabel(notation, squares[i]);
                const undo = t("bookPage.image.undo", { square: name });
                return (
                    <li key={i} className="flex h-13 items-center border-b border-border">
                        <span className={cn("w-10 whitespace-nowrap", doubtful && "font-bold")}>
                            {name}
                        </span>
                        <svg
                            aria-hidden="true"
                            viewBox={`${x} ${y} ${width} ${height}`}
                            className="mr-2 size-10 shrink-0 overflow-hidden"
                        >
                            <image href={src} width={size.width} height={size.height} />
                        </svg>
                        {shown.map((code) => (
                            <button
                                key={code}
                                type="button"
                                className={choice}
                                aria-pressed={!doubtful && piece === code}
                                onClick={() => setDraft(correct(draft, i, code))}
                            >
                                <PieceImage code={code} flip={draft.reversed} />
                            </button>
                        ))}
                        <OtherPieces
                            piece={piece}
                            flip={draft.reversed}
                            choose={(code) => setDraft(correct(draft, i, code))}
                        />
                        {piece !== read && (
                            <button
                                type="button"
                                aria-label={undo}
                                title={undo}
                                className={cn(choice, "ml-auto")}
                                onClick={() => setDraft(correct(draft, i, read))}
                            >
                                <UndoIcon className="size-5" />
                            </button>
                        )}
                    </li>
                );
            })}
        </ul>
    );
}
