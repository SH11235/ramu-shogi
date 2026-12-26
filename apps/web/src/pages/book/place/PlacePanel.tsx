import type { Square } from "@shogi/app-core";
import { missingPieces } from "@shogi/board-reader";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { PIECE_BOX_ORDER } from "@shogi/ui/components/shogi-match/utils/pieceBox";
import { type PointerEvent, useRef, useState } from "react";
import { PieceImage } from "../image/Pieces";
import {
    Alternatives,
    EditorSheet,
    Hands,
    MissingPieces,
    PositionFooter,
    secondary,
    Turn,
} from "../image/PositionControls";
import { draftFrom, handTypes, type Settings, sides } from "../image/reading";
import { SimilarBoards } from "../image/SimilarBoards";
import { useEditorBoard } from "../image/useEditorBoard";
import { usePosition } from "../image/usePosition";
import { useBookViewer } from "../viewer/context";
import { Panel, PanelBody } from "../viewer/Panel";
import { place } from "./placement";

const tool =
    "flex min-w-0 select-none items-center justify-center rounded-md hover:bg-wafuu-washi-warm aria-pressed:bg-wafuu-washi-warm aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-shogi-selected-ring";

/** 盤に置く駒と、升を消す道具。先後ごとに `rows` 段に並べる。 */
function PieceBox({
    rows,
    picked,
    pick,
    drop,
}: {
    rows: 1 | 2;
    /** 選んでいる駒。`""` は消す道具。 */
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
                className={cn(tool, "min-h-10 touch-none md:min-h-11")}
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
        <div className="-mx-1 flex gap-1 md:mx-0 md:py-1">
            <div
                className={cn(
                    "grid min-w-0 flex-1 md:gap-y-1",
                    rows === 1 ? "grid-cols-8" : "grid-cols-4",
                )}
            >
                {(view.flipped ? sides : [...sides].reverse()).flatMap((side) =>
                    PIECE_BOX_ORDER.map((type) =>
                        pieceButton(side === "sente" ? type : type.toLowerCase()),
                    ),
                )}
            </div>
            <button
                type="button"
                aria-pressed={picked === ""}
                className={cn(tool, "w-10 shrink-0 border border-border md:w-12")}
                onClick={() => pick(picked === "" ? null : "")}
            >
                {t("bookPage.image.erase")}
            </button>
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
    const { book, current, actions, layout, placing, setPlacing } = useBookViewer();
    const [picked, pick] = useState<string | null>(null);
    const [empty] = useState(() => draftFrom());
    const draft = placing ?? empty;
    const result = usePosition(book, draft);
    /** 続けて置けるように、置いた駒は使い切るまで選んだままにする。 */
    function put(square: Square) {
        const next = place(draft, square, picked);
        setPlacing(next);
        const type = handTypes.find((type) => type === picked?.slice(-1).toUpperCase());
        const left = type
            ? missingPieces(next.cells.map(({ piece }) => piece))[type] -
              sides.reduce((sum, side) => sum + (result.position.hands[side][type] ?? 0), 0)
            : 0;
        if (picked && left <= 0) pick(null);
    }
    useEditorBoard({ sfen: result.key, trouble: result.problem?.squares, onSquare: put });
    const controls = {
        result,
        change: (settings: Partial<Settings>) =>
            setPlacing({ ...draft, manual: { ...draft.manual, ...settings } }),
    };
    const { kind } = layout;
    const phone = kind === "phone";
    const split = kind === "wide" || kind === "tall";
    const main = (
        <PanelBody footer={<PositionFooter result={result} from="placed" />}>
            <PieceBox
                rows={phone || kind === "tall" ? 1 : 2}
                picked={picked}
                pick={pick}
                drop={(square, piece) => setPlacing(place(draft, square, piece))}
            />
            {split && <MissingPieces result={result} />}
            <div className="flex items-center gap-2 md:py-1">
                <Turn {...controls} />
                {phone && (
                    <EditorSheet label={t("bookPage.image.hands")}>
                        <Hands {...controls} />
                        <MissingPieces result={result} />
                    </EditorSheet>
                )}
            </div>
            <Alternatives {...controls} />
            {kind === "middle" && (
                <>
                    <Hands {...controls} />
                    <MissingPieces result={result} />
                </>
            )}
            {!result.line && !result.empty && <SimilarBoards board={result.board} />}
        </PanelBody>
    );
    return (
        <Panel
            title={t("bookPage.give.place")}
            actions={
                <>
                    <button
                        className={secondary}
                        type="button"
                        onClick={() => {
                            pick(null);
                            setPlacing(draftFrom(current.position));
                        }}
                    >
                        {t("bookPage.place.current")}
                    </button>
                    <button
                        className={cn(secondary, "disabled:opacity-45")}
                        type="button"
                        disabled={result.empty}
                        onClick={() => setPlacing(empty)}
                    >
                        {t("bookPage.place.clear")}
                    </button>
                </>
            }
            onClose={() => actions.setPanel("moves")}
            scroll={false}
        >
            {split ? (
                <div className="flex min-h-0 flex-1 gap-5">
                    {main}
                    <PanelBody className="max-w-xs">
                        <Hands {...controls} />
                    </PanelBody>
                </div>
            ) : (
                main
            )}
        </Panel>
    );
}
