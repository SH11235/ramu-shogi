import type { Square } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { UndoIcon } from "@shogi/ui/components/line-icons";
import { DragGhost } from "@shogi/ui/components/shogi-match/dnd/DragGhost";
import type { DragOrigin, DragPayload } from "@shogi/ui/components/shogi-match/dnd/types";
import { usePieceDnd } from "@shogi/ui/components/shogi-match/dnd/usePieceDnd";
import { useUndoKey } from "@shogi/ui/components/shogi-match/hooks/useUndoKey";
import { PIECE_BOX_ORDER } from "@shogi/ui/components/shogi-match/utils/pieceBox";
import { type PointerEvent, type RefObject, useState } from "react";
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
import { type Draft, draftFrom, pieceCode, type Settings, sides, squares } from "../image/reading";
import { SimilarBoards } from "../image/SimilarBoards";
import { useEditorBoard } from "../image/useEditorBoard";
import { usePosition } from "../image/usePosition";
import { useBookViewer } from "../viewer/context";
import { Panel, PanelBody } from "../viewer/Panel";
import { put, turnOver } from "./placement";

const tool =
    "flex min-w-0 select-none items-center justify-center rounded-md hover:bg-wafuu-washi-warm aria-pressed:bg-wafuu-washi-warm aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-shogi-selected-ring";
const sideTool = cn(tool, "min-h-10 flex-1 border border-border disabled:opacity-45");

const EMPTY = draftFrom();

/** 次に押した升に働くもの。駒の箱の駒 (`""` は消す道具) か、盤で選んだ駒。 */
type Held = { piece: string } | { square: Square } | null;

type StartDrag = (origin: DragOrigin, payload: DragPayload, event: PointerEvent) => void;

/** 盤に置く駒と、升を消す道具・元に戻すボタン。先後ごとに `rows` 段に並べる。 */
function PieceBox({
    rows,
    picked,
    pick,
    startDrag,
    undo,
}: {
    rows: 1 | 2;
    /** 選んでいる駒。`""` は消す道具。 */
    picked: string | null;
    pick: (piece: string | null) => void;
    startDrag: StartDrag;
    undo: (() => void) | null;
}) {
    const { view } = useBookViewer();
    const undoLabel = t("match.pieceBox.undoButton");
    return (
        <div className="-mx-1 flex gap-1 md:mx-0 md:py-1">
            <div
                className={cn(
                    "grid min-w-0 flex-1 md:gap-y-1",
                    rows === 1 ? "grid-cols-8" : "grid-cols-4",
                )}
            >
                {(view.flipped ? sides : [...sides].reverse()).flatMap((owner) =>
                    PIECE_BOX_ORDER.map((pieceType) => {
                        const piece = pieceCode(owner, pieceType);
                        return (
                            <button
                                type="button"
                                key={piece}
                                aria-pressed={picked === piece}
                                className={cn(tool, "min-h-10 touch-none md:min-h-11")}
                                onPointerDown={(event) =>
                                    startDrag(
                                        { type: "stock", owner, pieceType },
                                        { owner, pieceType, isPromoted: false },
                                        event,
                                    )
                                }
                                onClick={() => pick(picked === piece ? null : piece)}
                            >
                                <PieceImage code={piece} flip={view.flipped} />
                            </button>
                        );
                    }),
                )}
            </div>
            <div className="flex w-10 shrink-0 flex-col gap-1 md:w-12">
                <button
                    type="button"
                    data-zone="delete"
                    aria-pressed={picked === ""}
                    className={sideTool}
                    onClick={() => pick(picked === "" ? null : "")}
                >
                    {t("bookPage.image.erase")}
                </button>
                <button
                    type="button"
                    aria-label={undoLabel}
                    title={undoLabel}
                    className={sideTool}
                    disabled={!undo}
                    onClick={() => undo?.()}
                >
                    <UndoIcon className="size-5" />
                </button>
            </div>
        </div>
    );
}

export function PlacePanel() {
    const { book, view, current, actions, layout, placing, setPlacing } = useBookViewer();
    const [held, hold] = useState<Held>(null);
    const picked = held && "piece" in held ? held.piece : null;
    const selected = held && "square" in held ? held.square : null;
    const draft = placing.at(-1) ?? EMPTY;
    const result = usePosition(book, draft);

    function edit(next: Draft) {
        if (next !== draft) setPlacing([...placing, next]);
    }
    function restart(next: Draft) {
        hold(null);
        edit(next);
    }
    const undo =
        placing.length === 0
            ? null
            : () => {
                  hold(null);
                  setPlacing(placing.slice(0, -1));
              };
    useUndoKey(undo);

    function press(square: Square) {
        if (picked === "") return edit(put(draft, square, ""));
        if (square === selected) return edit(turnOver(draft, square));
        const pieceAt = (at: Square) => draft.cells[squares.indexOf(at)].piece;
        // 駒のある升は、置き換えずに選び直す。続けて置いている途中に、置いた駒を消さない。
        if (pieceAt(square)) return hold({ square });
        if (picked) {
            edit(put(draft, square, picked));
            // 続けて置けるように、使い切るまで選んだままにする。
            const type = picked.toUpperCase();
            if (type === "K" || result.remaining[type] <= 1) hold(null);
        } else if (selected) {
            edit(put(draft, square, pieceAt(selected), selected));
            hold(null);
        }
    }

    const { state, ghostRef, startDrag } = usePieceDnd({
        config: { longPressMs: 0, outsideAreaBehavior: "cancel" },
        onDrop({ origin, payload: { owner, pieceType, isPromoted }, target }) {
            const from = origin.type === "board" ? origin.square : undefined;
            if (target.type !== "board") {
                hold(null);
                if (from) edit(put(draft, from, ""));
            } else if (target.square === from) {
                // 指が少し滑っただけなら、押したのと同じに選ぶ。
                hold({ square: from });
            } else {
                hold(null);
                edit(put(draft, target.square, pieceCode(owner, pieceType, isPromoted), from));
            }
        },
    });

    useEditorBoard({
        sfen: result.key,
        selected,
        trouble: result.problem?.squares,
        onSquare: press,
        onPiecePointerDown: (square, { owner, type, promoted = false }, event) =>
            startDrag(
                { type: "board", square: square as Square },
                { owner, pieceType: type, isPromoted: promoted },
                event,
            ),
        onCancel: held ? () => hold(null) : undefined,
    });
    const controls = {
        result,
        change: (settings: Partial<Settings>) =>
            edit({ ...draft, manual: { ...draft.manual, ...settings } }),
    };
    const { kind } = layout;
    const phone = kind === "phone";
    const split = kind === "wide" || kind === "tall";
    const main = (
        <PanelBody footer={<PositionFooter result={result} from="placed" />}>
            <PieceBox
                rows={phone || kind === "tall" ? 1 : 2}
                picked={picked}
                pick={(piece) => hold(piece === null ? null : { piece })}
                startDrag={startDrag}
                undo={undo}
            />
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
            {kind === "middle" && <Hands {...controls} />}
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
                        onClick={() => restart(draftFrom(current.position))}
                    >
                        {t("bookPage.place.current")}
                    </button>
                    <button
                        className={cn(secondary, "disabled:opacity-45")}
                        type="button"
                        disabled={result.empty}
                        onClick={() => restart(EMPTY)}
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
            <DragGhost
                ref={ghostRef as RefObject<HTMLDivElement>}
                dndState={state}
                ownerOrientation={view.flipped ? "gote" : "sente"}
            />
        </Panel>
    );
}
