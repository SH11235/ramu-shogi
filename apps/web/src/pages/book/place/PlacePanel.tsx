import type { PieceType, Player, Square } from "@shogi/app-core";
import { missingPieces, toSfen } from "@shogi/board-reader";
import type { PlacedPosition, PlacedResult } from "@shogi/book-client";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { NextIcon } from "@shogi/ui/components/kifu-navigation-icons";
import { UndoIcon } from "@shogi/ui/components/line-icons";
import { DragGhost } from "@shogi/ui/components/shogi-match/dnd/DragGhost";
import type { DragOrigin, DragPayload } from "@shogi/ui/components/shogi-match/dnd/types";
import { usePieceDnd } from "@shogi/ui/components/shogi-match/dnd/usePieceDnd";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { useUndoKey } from "@shogi/ui/components/shogi-match/hooks/useUndoKey";
import { pieceLabel, withTurnMark } from "@shogi/ui/notation/moveDisplay";
import { Button } from "@shogi/ui/primitives/button";
import { Spinner } from "@shogi/ui/primitives/spinner";
import { type PointerEvent, type RefObject, useRef, useState } from "react";
import { PieceImage, SideMark } from "../image/Pieces";
import { pieceCode, sides, squares } from "../image/reading";
import { useEditorBoard } from "../image/useEditorBoard";
import { BOOK_GAP, CARD_BORDER, CARD_PAD, rem } from "../layout";
import { useSlow } from "../moves/useShownPosition";
import { PositionCards } from "../similar/PositionCards";
import { openRoute, routeTitle } from "../similar/route";
import { lineEnd } from "../view";
import { useBookViewer } from "../viewer/context";
import { Panel, PanelBody } from "../viewer/Panel";
import { PanelSheet } from "../viewer/PanelSheet";
import {
    canPromote,
    changeSide,
    EMPTY_PLACEMENT,
    HIRATE_PLACEMENT,
    type Placement,
    placementOf,
    promote,
    put,
    typeOf,
} from "./placement";
import { type PlacedSearch, usePlaced } from "./usePlaced";

/** これより狭い欄では、盤の下に言葉を置く札が 2 列に並ばない。 */
const STACKED_WIDTH = 380;
/** 盤の下に左右 2 つに分けるときの、駒箱の側の幅。左右の余白も含む。 */
const EDITOR_WIDTH = 390;
const BOX_ORDER = ["P", "L", "N", "S", "G", "B", "R", "K"] as const;

/** 次に押した升に働くもの。駒箱の駒か、盤で選んだ駒。 */
type Held = { piece: string } | { square: Square } | null;

type StartDrag = (origin: DragOrigin, payload: DragPayload, event: PointerEvent) => void;

interface PieceBoxProps {
    placement: Placement;
    /** 持っている駒。 */
    held: string | null;
    onHold: (piece: string) => void;
    startDrag: StartDrag;
}

/** 駒箱の駒を、まだ置けるか。玉は置き直すと移るので、いつも置ける。 */
const hasLeft = (placement: Placement, code: string) => {
    const type = typeOf(code).toUpperCase();
    return type === "K" || missingPieces(placement)[type] > 0;
};

/** 先後ごとに 1 段の駒箱。並びも駒の向きも、盤の手前と向こうに合わせる。 */
function PieceBox({ placement, held, onHold, startDrag }: PieceBoxProps) {
    const { flipped } = useBookViewer().view;
    const row = (owner: Player) => (
        <div key={owner} className="grid grid-cols-[2rem_repeat(8,minmax(0,1fr))] items-center">
            <span className="flex flex-col items-center text-xs leading-tight">
                <SideMark side={owner} />
                {t(owner === "sente" ? "common.senteLabel" : "common.goteLabel")}
            </span>
            {BOX_ORDER.map((pieceType) => {
                const piece = pieceCode(owner, pieceType);
                return (
                    <button
                        type="button"
                        key={piece}
                        aria-pressed={held === piece}
                        // 置き切った駒も、持っている間は無効にしない。フォーカスが外れる。
                        disabled={held !== piece && !hasLeft(placement, piece)}
                        className="flex h-11 touch-none select-none items-center justify-center rounded-md enabled:cursor-pointer enabled:hover:bg-wafuu-washi-warm focus-visible:focus-ring-inset disabled:opacity-30 aria-pressed:bg-wafuu-washi-warm aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-shogi-selected-ring"
                        onPointerDown={(event) =>
                            startDrag(
                                { type: "stock", owner, pieceType },
                                { owner, pieceType, isPromoted: false },
                                event,
                            )
                        }
                        onClick={() => onHold(piece)}
                    >
                        <PieceImage code={piece} flip={flipped} />
                    </button>
                );
            })}
        </div>
    );
    return (
        // 盤から駒箱へ戻した駒は、盤から消える。
        <div data-zone="delete">{(flipped ? sides : [...sides].reverse()).map(row)}</div>
    );
}

const sideOf = (code: string): Player => (code === code.toUpperCase() ? "sente" : "gote");

interface GuideProps {
    placement: Placement;
    /** 盤で選んだ駒。 */
    selected: string | null;
    /** 駒箱から持っている駒。 */
    held: string | null;
    onChange: (piece: string) => void;
}

/** 次にすることの 1 行。盤の駒を選んでいる間は、その駒に働くボタン。替わっても高さは同じ。 */
function Guide({ placement, selected, held, onChange }: GuideProps) {
    const notation = useMoveDisplayNotation();
    if (selected) {
        const button = (label: string, piece: string) => (
            <Button variant="outline" className="px-3" onClick={() => onChange(piece)}>
                {label}
            </Button>
        );
        return (
            <div className="flex h-11 items-center gap-2">
                {button(
                    sideOf(selected) === "sente"
                        ? t("bookPage.place.toGote")
                        : t("bookPage.place.toSente"),
                    changeSide(selected),
                )}
                {canPromote(selected) &&
                    button(
                        selected.startsWith("+")
                            ? t("bookPage.place.unpromote")
                            : t("bookPage.place.promote"),
                        promote(selected),
                    )}
                {button(t("bookPage.image.erase"), "")}
            </div>
        );
    }
    function text() {
        if (!held) {
            return placement.some((piece) => piece !== "")
                ? t("bookPage.place.editHint")
                : t("bookPage.place.startHint");
        }
        const name = pieceLabel(notation, typeOf(held).toUpperCase() as PieceType);
        const piece = withTurnMark(sideOf(held), name);
        return hasLeft(placement, held)
            ? t("bookPage.place.putHint", { piece })
            : t("bookPage.place.usedUp", { piece });
    }
    return <p className="flex h-11 items-center text-wafuu-sumi-light">{text()}</p>;
}

interface FoundProps {
    search: PlacedSearch;
    empty: boolean;
}

/** 置いた駒を全部含む局面は無く、似た局面だけが見つかったか。 */
const isNearOnly = ({ result }: PlacedSearch) =>
    result?.matched === 0 && result.positions.length > 0;

/** 置いた駒を含む局面は、置いた側の先後のままのものから、手数の順。似た局面は、違いの少ない順のまま。 */
const inOrder = ({ matched, positions }: PlacedResult) =>
    matched === 0
        ? positions
        : [...positions].sort(
              (a, b) =>
                  Number(a.mirrored) - Number(b.mirrored) || lineEnd(a.line) - lineEnd(b.line),
          );

/** 見つかった局面の数。探している間は、前の数のまま。 */
function FoundCount({ search }: Pick<FoundProps, "search">) {
    const { result, searching, percent } = search;
    const near = isNearOnly(search);
    const slow = useSlow(searching);
    return (
        <span className="flex items-center gap-2 font-mono text-sm" aria-live="polite">
            {(near ? result?.positions.length : result?.matched)?.toLocaleString("en-US")}
            {slow && <Spinner size="sm" label="" aria-hidden="true" className="text-wafuu-sumi" />}
            {slow && percent !== null && `${percent}%`}
        </span>
    );
}

interface FoundPositionsProps extends FoundProps {
    stacked: boolean;
    /** 駒を置いた升。小さい盤でも、どの駒で探したかが分かるようにする。 */
    placed: ReadonlySet<string>;
    onSelect: (position: PlacedPosition) => void;
}

/** 見つかった局面の札か、札の出ない理由。 */
function FoundPositions({ search, empty, stacked, placed, onSelect }: FoundPositionsProps) {
    const { flipped } = useBookViewer().view;
    const notation = useMoveDisplayNotation();
    const { result, failed, searching, retry } = search;
    const positions = result && inOrder(result);
    const cards = positions?.map((position) => ({
        ...position,
        title: routeTitle(position, notation),
    }));
    if (empty) return <p className="py-3 text-wafuu-sumi-light">{t("bookPage.place.none")}</p>;
    if (failed) {
        return (
            <div className="flex items-center gap-3 py-2">
                <p role="alert" className="text-destructive">
                    {t("bookPage.place.failed")}
                </p>
                <Button variant="outline" onClick={retry}>
                    {t("bookPage.similar.retry")}
                </Button>
            </div>
        );
    }
    if (!result || !positions || !cards) {
        return searching ? <Spinner size="sm" className="my-3" /> : null;
    }
    const { matched } = result;
    return (
        <>
            {matched === 0 && (
                <p className="py-2 text-balance">
                    {t(positions.length > 0 ? "bookPage.place.near" : "bookPage.place.nothing")}
                </p>
            )}
            <PositionCards
                positions={cards}
                stacked={stacked}
                tinted={placed}
                showsHands
                flipBoard={flipped}
                onSelect={(index) => onSelect(positions[index])}
            />
            {matched > positions.length && matched > 0 && (
                <p className="py-3 text-wafuu-sumi-light">
                    {t("bookPage.place.more", { n: positions.length })}
                </p>
            )}
        </>
    );
}

export function PlacePanel() {
    const viewer = useBookViewer();
    const { view, current, actions, layout, placing, setPlacing } = viewer;
    const [held, hold] = useState<Held>(null);
    const picked = held && "piece" in held ? held.piece : null;
    const selected = held && "square" in held ? held.square : null;
    const { boards, listed } = placing;
    const placement = boards.at(-1) ?? EMPTY_PLACEMENT;
    const at = (square: Square) => placement[squares.indexOf(square)];
    const empty = placement.every((piece) => piece === "");
    const board = toSfen(placement);
    const search = usePlaced(empty ? null : board);
    const phone = layout.kind === "phone";

    const setBoards = (next: readonly Placement[]) =>
        setPlacing((now) => ({ ...now, boards: next }));
    function edit(next: Placement) {
        if (next !== placement) setBoards([...boards, next]);
    }
    function start(from: Placement) {
        hold(null);
        if (toSfen(from) !== board) edit(from);
    }
    const undo =
        boards.length === 0
            ? null
            : () => {
                  hold(null);
                  setBoards(boards.slice(0, -1));
              };
    useUndoKey(undo);

    function press(square: Square) {
        // 駒のある升は、置き換えずに選び直す。続けて置いている途中に、置いた駒を消さない。
        if (at(square)) return hold(square === selected ? null : { square });
        if (selected) {
            edit(put(placement, square, at(selected), selected));
            hold(null);
        } else if (picked && hasLeft(placement, picked)) {
            edit(put(placement, square, picked));
        }
    }
    const { state, ghostRef, startDrag } = usePieceDnd({
        config: { longPressMs: 0, outsideAreaBehavior: "cancel" },
        onDrop({ origin, payload: { owner, pieceType, isPromoted }, target }) {
            const from = origin.type === "board" ? origin.square : undefined;
            if (target.type !== "board") {
                hold(null);
                if (from) edit(put(placement, from, ""));
            } else if (target.square === from) {
                // 指が少し滑っただけなら、押したのと同じに選ぶ。
                hold({ square: from });
            } else {
                hold(null);
                edit(put(placement, target.square, pieceCode(owner, pieceType, isPromoted), from));
            }
        },
    });
    useEditorBoard({
        sfen: `${board} b -`,
        selected,
        onSquare: press,
        onPiecePointerDown: (square, { owner, type, promoted = false }, event) =>
            startDrag(
                { type: "board", square: square as Square },
                { owner, pieceType: type, isPromoted: promoted },
                event,
            ),
        onCancel: held ? () => hold(null) : undefined,
    });

    const list = useRef<HTMLDivElement>(null);
    // 開いた局面から戻ったときに、見ていた札の所へ帰る。
    const restore = (element: HTMLDivElement | null) => {
        list.current = element;
        if (element) element.scrollTop = placing.scroll;
    };
    function openPosition(position: PlacedPosition) {
        setPlacing((now) => ({ ...now, scroll: list.current?.scrollTop ?? 0 }));
        openRoute(viewer, position, "placed");
    }
    const preset = (label: string, from: Placement) => (
        <Button variant="outline" className="px-2 md:px-3" onClick={() => start(from)}>
            {label}
        </Button>
    );
    const undoLabel = t("match.pieceBox.undoButton");
    const editor = (
        <div className="shrink-0">
            <div className="flex h-12 items-center gap-1 md:gap-2">
                {preset(t("bookPage.place.hirate"), HIRATE_PLACEMENT)}
                {preset(t("bookPage.place.current"), placementOf(current.position))}
                {preset(t("bookPage.place.clear"), EMPTY_PLACEMENT)}
                <Button
                    variant="outline"
                    size="icon"
                    className="shrink-0 max-md:ml-auto md:ml-2"
                    aria-label={undoLabel}
                    title={undoLabel}
                    disabled={!undo}
                    onClick={() => undo?.()}
                >
                    <UndoIcon className="size-5" />
                </Button>
            </div>
            <PieceBox
                placement={placement}
                held={picked}
                // 続けて同じ駒を置くつもりで押すことがあるので、もう一度押しても放さない。
                onHold={(piece) => hold({ piece })}
                startDrag={startDrag}
            />
            <Guide
                placement={placement}
                selected={selected && at(selected)}
                held={picked}
                onChange={(piece) => {
                    if (!selected) return;
                    edit(put(placement, selected, piece));
                    if (!piece) hold(null);
                }}
            />
        </div>
    );
    const bothWidth = layout.movesWidth + BOOK_GAP + layout.lineWidth;
    const width = {
        phone: layout.movesWidth,
        middle: layout.movesWidth,
        // 盤の下の欄は低いので、駒箱と見つかった局面を左右に分ける。
        tall: bothWidth - EDITOR_WIDTH,
        wide: bothWidth,
    }[layout.kind];
    const positions = (
        <FoundPositions
            search={search}
            empty={empty}
            placed={new Set(squares.filter((square) => at(square)))}
            stacked={!phone && width - CARD_BORDER - 2 * CARD_PAD >= STACKED_WIDTH}
            onSelect={openPosition}
        />
    );
    const listTitle = t(isNearOnly(search) ? "bookPage.similar.title" : "bookPage.place.found");
    return (
        <Panel
            title={t("bookPage.give.place")}
            onClose={() => actions.setPanel("moves")}
            scroll={false}
            fills={!empty}
        >
            {phone ? (
                <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2">
                    {editor}
                    <PanelSheet
                        title={listTitle}
                        open={listed}
                        onOpenChange={(open) => setPlacing((now) => ({ ...now, listed: open }))}
                        ref={restore}
                        trigger={
                            <Button
                                variant="outline"
                                className="h-11 w-full shrink-0 justify-between px-3"
                                disabled={empty}
                            >
                                {listTitle}
                                <span className="flex items-center gap-2">
                                    <FoundCount search={search} />
                                    <NextIcon className="size-3.5" />
                                </span>
                            </Button>
                        }
                    >
                        <p className="py-1 text-xs text-wafuu-sumi-light">
                            {t("bookPage.place.anyHands")}
                        </p>
                        {positions}
                    </PanelSheet>
                </div>
            ) : (
                <div className={cn("flex min-h-0 flex-1", layout.kind !== "tall" && "flex-col")}>
                    <div
                        className={cn("px-3", layout.kind === "tall" ? "shrink-0" : "max-w-lg")}
                        style={layout.kind === "tall" ? { width: rem(EDITOR_WIDTH) } : undefined}
                    >
                        {editor}
                    </div>
                    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                        <div className="flex h-10 shrink-0 items-center gap-3 border-b border-border px-3">
                            <h3 className="text-base font-medium">{listTitle}</h3>
                            <FoundCount search={search} />
                            <span className="ms-auto text-xs text-wafuu-sumi-light">
                                {t("bookPage.place.anyHands")}
                            </span>
                        </div>
                        {/* 結果が替わったら、上から見せる。 */}
                        <PanelBody key={placing.found?.board} ref={restore}>
                            {positions}
                        </PanelBody>
                    </div>
                </div>
            )}
            <DragGhost
                ref={ghostRef as RefObject<HTMLDivElement>}
                dndState={state}
                ownerOrientation={view.flipped ? "gote" : "sente"}
            />
        </Panel>
    );
}
