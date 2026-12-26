import type { Square } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { PIECE_BOX_ORDER } from "@shogi/ui/components/shogi-match/utils/pieceBox";
import { type PointerEvent, useRef, useState } from "react";
import { PieceImage } from "../image/Pieces";
import {
    Alternatives,
    EditorSheet,
    Hands,
    PositionFooter,
    secondary,
    Turn,
} from "../image/PositionControls";
import { draftFrom, type Settings, sides } from "../image/reading";
import { SimilarBoards } from "../image/SimilarBoards";
import { useEditorBoard } from "../image/useEditorBoard";
import { usePosition } from "../image/usePosition";
import { useBookViewer } from "../viewer/context";
import { Panel } from "../viewer/Panel";
import { place } from "./placement";

function PieceBox({
    picked,
    pick,
    drop,
}: {
    picked: string | null;
    pick: (piece: string | null) => void;
    drop: (square: Square, piece: string) => void;
}) {
    const { view } = useBookViewer();
    const start = useRef<{ x: number; y: number } | null>(null);
    const [drag, setDrag] = useState<{ x: number; y: number; piece: string }>();
    const moved = (event: PointerEvent) =>
        start.current &&
        Math.hypot(event.clientX - start.current.x, event.clientY - start.current.y) > 5;
    function pieceButton(piece: string) {
        return (
            <button
                type="button"
                key={piece}
                aria-pressed={picked === piece}
                className="flex min-h-10 md:min-h-11 min-w-0 touch-none select-none items-center justify-center rounded-md hover:bg-wafuu-washi-warm aria-pressed:bg-wafuu-washi-warm aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-shogi-selected-ring"
                onPointerDown={(event) => {
                    if (!event.isPrimary || event.button !== 0) return;
                    start.current = { x: event.clientX, y: event.clientY };
                    event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerMove={(event) => {
                    if (event.isPrimary && moved(event))
                        setDrag({ x: event.clientX, y: event.clientY, piece });
                }}
                onPointerCancel={() => {
                    start.current = null;
                    setDrag(undefined);
                }}
                onPointerUp={(event) => {
                    if (!event.isPrimary || !start.current) return;
                    const dragging = moved(event) || drag;
                    start.current = null;
                    setDrag(undefined);
                    if (dragging) {
                        const square = document
                            .elementFromPoint(event.clientX, event.clientY)
                            ?.closest<HTMLButtonElement>("button[data-square]")?.dataset.square;
                        if (square) drop(square as Square, piece);
                    } else pick(picked === piece ? null : piece);
                }}
                onClick={(event) => {
                    if (event.detail === 0) pick(picked === piece ? null : piece);
                }}
            >
                <PieceImage code={piece} flip={view.flipped} />
            </button>
        );
    }
    return (
        <div className="relative grid grid-cols-8 md:gap-y-1">
            {(view.flipped ? sides : [...sides].reverse()).flatMap((side) =>
                PIECE_BOX_ORDER.map((type) =>
                    pieceButton(side === "sente" ? type : type.toLowerCase()),
                ),
            )}

            {drag && (
                <span
                    className="pointer-events-none fixed z-popover -translate-x-1/2 -translate-y-1/2"
                    style={{ left: drag.x, top: drag.y }}
                >
                    <PieceImage code={drag.piece} flip={view.flipped} />
                </span>
            )}
        </div>
    );
}

export function PlacePanel() {
    const { book, current, actions, layout } = useBookViewer();
    const [draft, setDraft] = useState(() => draftFrom());
    const [picked, pick] = useState<string | null>(null);
    const result = usePosition(book, draft);
    function drop(square: Square, piece: string | null) {
        setDraft((d) => place(d, square, piece));
        pick(null);
    }
    useEditorBoard(result.key, draft.queue, (square) => drop(square, picked));
    const controls = {
        result,
        change: (settings: Partial<Settings>) =>
            setDraft((d) => ({ ...d, manual: { ...d.manual, ...settings } })),
    };
    const phone = layout.kind === "phone";
    const split = layout.kind === "wide" || layout.kind === "tall";
    const tools = (
        <>
            <button
                className={secondary}
                type="button"
                onClick={() => {
                    pick(null);
                    setDraft(draftFrom(current.position));
                }}
            >
                {t("bookPage.place.current")}
            </button>
            <button
                className={cn(
                    secondary,
                    "min-w-10 aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-shogi-selected-ring",
                )}
                type="button"
                aria-pressed={picked === ""}
                onClick={() => pick(picked === "" ? null : "")}
            >
                {t("bookPage.image.empty")}
            </button>
        </>
    );
    const box = <PieceBox picked={picked} pick={pick} drop={drop} />;
    const similar = !result.line && <SimilarBoards board={result.board} />;
    const scroll = cn(
        "min-h-0 overflow-y-auto",
        layout.pageHeight === layout.h && "overscroll-y-contain",
    );
    return (
        <div className="flex h-full min-w-0 gap-5 text-sm text-wafuu-sumi">
            {split && (
                <div className={cn(scroll, "flex-1")}>
                    <div className="flex h-11 items-center gap-2 border-b border-border">
                        {tools}
                    </div>
                    {box}
                    {similar}
                </div>
            )}
            <Panel
                title={t("bookPage.give.place")}
                actions={!split && tools}
                onClose={() => actions.setPanel("moves")}
                className={cn("flex-1", split && "max-w-xs")}
                footer={<PositionFooter result={result} from="placed" />}
            >
                {!split && box}
                <div className="flex items-center gap-2 md:py-1">
                    <Turn {...controls} />
                    {phone && (
                        <EditorSheet label={t("bookPage.image.hands")}>
                            <Hands {...controls} />
                        </EditorSheet>
                    )}
                </div>
                <Alternatives {...controls} />
                {!phone && <Hands {...controls} />}
                {!split && similar}
            </Panel>
        </div>
    );
}
