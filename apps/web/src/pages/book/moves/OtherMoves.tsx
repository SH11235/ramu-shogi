import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { BookNoValue, BookScore } from "@shogi/ui/components/book/BookText";
import { CloseIconButton } from "@shogi/ui/components/close-icon-button";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { formatBookMove, withTurnMark } from "@shogi/ui/notation/moveDisplay";
import { Popover, PopoverAnchor, PopoverContent } from "@shogi/ui/primitives/popover";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@shogi/ui/primitives/sheet";
import { useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { PANEL_TOP, unitPx } from "../layout";
import { useBookViewer, type ViewerPosition } from "../viewer/context";
import { useCloseOnBack, useReturnFocus } from "../viewer/useOverlay";
import { moveNameAt } from "../viewer/values";
import { useAhead } from "./useAhead";
import { MoreBelow } from "./VirtualRows";

/** 一覧を開いている手と、押したボタン。 */
export interface OpenedMove {
    ply: number;
    button: HTMLElement;
}

interface OtherMovesProps {
    opened: OpenedMove | null;
    onClose: () => void;
}

/** 棋譜のある手数で指せる手の一覧。選ぶと、その手に替わった手順へ移る。閉じれば、盤も表も動かない。 */
export function OtherMoves({ opened, onClose }: OtherMovesProps) {
    const { layout, line, actions } = useBookViewer();
    const notation = useMoveDisplayNotation();
    const returnFocus = useReturnFocus();
    const index = opened ? opened.ply - line[0].ply : 0;
    const at = opened ? line.at(index) : undefined;
    const open = at !== undefined && index > 0;
    useCloseOnBack(open, onClose);
    const list = open && (
        <MoveList
            from={line[index - 1]}
            move={at.move}
            onChoose={(usi) => {
                onClose();
                actions.choose(usi, at.ply - 1);
            }}
        />
    );
    const title = open
        ? t("bookPage.line.insteadOf", {
              move: t("bookPage.line.move", {
                  n: at.ply,
                  move: moveNameAt(line, index, notation),
              }),
          })
        : "";
    const value = (
        <span className="shrink-0 text-xs font-normal text-wafuu-sumi-light">
            {t("bookPage.tree.value")}
        </span>
    );
    if (layout.kind === "phone") {
        return (
            <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
                <SheetContent
                    side="bottom"
                    // 見出しと閉じるボタンの位置を、手の数で変えない。
                    className="flex h-[60svh] flex-col gap-0 px-2 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]"
                    {...returnFocus}
                >
                    <div className="flex shrink-0 items-center gap-3 border-b border-border pl-2">
                        <SheetTitle className="min-w-0 flex-1 truncate">{title}</SheetTitle>
                        {value}
                        <SheetClose asChild>
                            <CloseIconButton className="size-10" />
                        </SheetClose>
                    </div>
                    {list}
                </SheetContent>
            </Sheet>
        );
    }
    return (
        <Popover modal open={open} onOpenChange={(next) => !next && onClose()}>
            <PopoverAnchor virtualRef={{ current: opened?.button ?? null }} />
            <PopoverContent
                align="end"
                // 欄より上のボタンに重ねない。
                collisionPadding={{ top: PANEL_TOP * unitPx(), bottom: 8 }}
                aria-label={title}
                className="flex max-h-[min(24rem,var(--radix-popover-content-available-height))] w-64 flex-col p-1"
                {...returnFocus}
            >
                <p className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-2 pb-1 text-xs text-wafuu-sumi">
                    <span className="min-w-0 truncate">{title}</span>
                    {value}
                </p>
                {list}
            </PopoverContent>
        </Popover>
    );
}

interface MoveListProps {
    /** その手を指す局面。 */
    from: ViewerPosition;
    /** いま指している手。 */
    move: string | null;
    onChoose: (usi: string) => void;
}

function MoveList({ from, move, onChoose }: MoveListProps) {
    const { position, moves, move: before } = from;
    const notation = useMoveDisplayNotation();
    const [hides, setHides] = useState(false);
    /** 上から何行目まで見えたか。 */
    const [seen, setSeen] = useState(0);
    const ahead = useAhead(
        from,
        moves.slice(0, seen).map(({ usi }) => usi),
    );
    const list = useRef<HTMLUListElement>(null);
    const measure = useEffectEvent(() => {
        const element = list.current;
        if (!element) return;
        const { scrollHeight, scrollTop, clientHeight } = element;
        setHides(scrollHeight - scrollTop - clientHeight > 4);
        const row = scrollHeight / moves.length;
        setSeen((old) => Math.max(old, Math.ceil((scrollTop + clientHeight) / row)));
    });
    useLayoutEffect(() => {
        if (!list.current) return;
        const observer = new ResizeObserver(() => measure());
        observer.observe(list.current);
        return () => observer.disconnect();
    }, []);
    const rows = (
        <ul
            ref={list}
            className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain"
            onScroll={() => measure()}
        >
            {moves.map(({ usi, value }) => (
                <li key={usi} className="py-px">
                    <button
                        type="button"
                        aria-current={usi === move || undefined}
                        ref={
                            usi === move
                                ? (row) => row?.scrollIntoView({ block: "nearest" })
                                : undefined
                        }
                        className={cn(
                            "flex min-h-10 w-full cursor-pointer items-center justify-between gap-3 rounded-md px-2 text-left text-sm whitespace-nowrap text-wafuu-sumi focus-visible:focus-ring-inset max-md:min-h-11 max-md:text-base",
                            // 棋譜の、いまの手の行と同じ印。
                            usi === move
                                ? "bg-wafuu-kin/30 ring-1 ring-inset ring-wafuu-kin"
                                : "hover:bg-muted/50",
                        )}
                        onClick={() => onChoose(usi)}
                    >
                        <span className="flex-1">
                            {withTurnMark(
                                position.turn,
                                formatBookMove(position, usi, notation, before),
                            )}
                        </span>
                        {ahead(usi)?.end === "stop" && ahead(usi)?.replies.length === 0 && (
                            <span className="text-xs text-wafuu-sumi-light">
                                {t("bookPage.moves.ends")}
                            </span>
                        )}
                        {value === null ? (
                            <BookNoValue label={t("bookPage.moves.noValue")} />
                        ) : (
                            <BookScore value={value} />
                        )}
                    </button>
                </li>
            ))}
        </ul>
    );
    return (
        <div className="relative flex min-h-0 flex-1 flex-col">
            {rows}
            {hides && <MoreBelow />}
        </div>
    );
}
