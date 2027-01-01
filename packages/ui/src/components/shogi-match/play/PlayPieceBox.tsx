/**
 * 開始局面の編集で使う駒箱。駒を選ぶと閉じ、盤のマスを押して置く（盤を見ながら続けて置ける）。
 */

import type { PieceType, Player } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { type SimpleMessageId, t } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";
import { useEffect, useEffectEvent, useState } from "react";
import { Button } from "../../button";
import { ChoiceGroup } from "../../choice-group";
import { UndoIcon } from "../../line-icons";
import { Popover, PopoverContent, PopoverTrigger } from "../../popover";
import { PlayerIcon } from "../components/PlayerIcon";
import { useMatchState } from "../contexts/MatchStateContext";
import { useShogiMatchConfig } from "../ShogiMatchContext";
import { getPieceImagePath, isPromotable, PIECE_LABELS } from "../utils/constants";
import { PIECE_BOX_ORDER, type PieceBoxArrangement, remainingInBox } from "../utils/pieceBox";
import { PLAY_OUTLINE_BUTTON } from "./playStyles";

const ARRANGEMENTS: ReadonlyArray<{
    id: PieceBoxArrangement | "hirate";
    labelId: SimpleMessageId;
}> = [
    { id: "empty", labelId: "match.pieceBox.emptyOption" },
    { id: "hirate", labelId: "match.startPosition.hirateLabel" },
    { id: "tsume", labelId: "match.pieceBox.tsumeOption" },
    { id: "twoKings", labelId: "match.pieceBox.twoKingsOption" },
];

const sideName = (owner: Player): string =>
    t(owner === "sente" ? "common.senteLabel" : "common.goteLabel");

function BoxPiece({
    owner,
    pieceType,
    promoted,
    className,
}: {
    owner: Player;
    pieceType: PieceType;
    promoted?: boolean;
    className?: string;
}): ReactElement {
    const { flipBoard } = useMatchState();
    return (
        <img
            src={getPieceImagePath(owner, pieceType, promoted, (owner === "gote") !== flipBoard)}
            alt=""
            draggable={false}
            className={cn("object-contain drop-shadow-piece", className)}
        />
    );
}

export function PieceBoxButton({
    className,
    side = "bottom",
    align = side === "top" ? "start" : "end",
}: {
    className?: string;
    side?: "top" | "bottom" | "left";
    align?: "start" | "end";
}): ReactElement | null {
    const { play } = useShogiMatchConfig();
    const { position } = useMatchState();
    const [open, setOpen] = useState(false);
    const box = play?.pieceBox;
    if (!box) return null;

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button
                    data-usage-action="play.piece_box"
                    type="button"
                    variant="outline"
                    disabled={play.studyPosition?.creating}
                    className={cn("shrink-0 gap-1.5", PLAY_OUTLINE_BUTTON, className)}
                >
                    <svg
                        aria-hidden="true"
                        xmlns="http://www.w3.org/2000/svg"
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.75"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                    >
                        <path d="M3 8h18v4H3z" />
                        <path d="M5 12v8h14v-8" />
                        <path d="M10 16h4" />
                    </svg>
                    {t("match.pieceBox.title")}
                </Button>
            </PopoverTrigger>
            <PopoverContent
                side={side}
                align={align}
                collisionPadding={8}
                aria-label={t("match.pieceBox.title")}
                className="flex max-h-[var(--radix-popover-content-available-height)] w-[min(22rem,calc(100vw-16px))] flex-col gap-3 overflow-y-auto p-3"
            >
                <fieldset className="grid grid-cols-2 gap-1.5">
                    <legend className="sr-only">{t("match.pieceBox.arrangementLabel")}</legend>
                    {ARRANGEMENTS.map(({ id, labelId }) => (
                        <Button
                            key={id}
                            type="button"
                            variant="outline"
                            className={cn(
                                "h-auto whitespace-normal px-2 py-1.5 text-sm leading-tight",
                                PLAY_OUTLINE_BUTTON,
                            )}
                            onClick={() => {
                                if (id === "hirate") {
                                    box.release();
                                    play.resetToStartpos();
                                    setOpen(false);
                                } else {
                                    box.arrange(id);
                                }
                            }}
                        >
                            {t(labelId)}
                        </Button>
                    ))}
                </fieldset>
                <div className="flex flex-col gap-2 border-t border-border pt-3">
                    <fieldset>
                        <legend className="sr-only">{t("match.pieceBox.ownerLabel")}</legend>
                        <ChoiceGroup
                            options={(["sente", "gote"] as const).map((owner) => ({
                                value: owner,
                                label: (
                                    <>
                                        <PlayerIcon side={owner} isAI={false} size="sm" />
                                        {sideName(owner)}
                                    </>
                                ),
                            }))}
                            value={box.owner}
                            onChange={box.setOwner}
                            size="lg"
                            layout="fill"
                            className="flex-nowrap"
                        />
                    </fieldset>
                    <div className="grid grid-cols-4 gap-1">
                        {PIECE_BOX_ORDER.map((pieceType) => {
                            const remaining = remainingInBox(position, box.owner, pieceType);
                            return (
                                <button
                                    key={pieceType}
                                    type="button"
                                    disabled={remaining === 0}
                                    aria-pressed={box.picked === pieceType}
                                    aria-label={t("match.pieceBox.pieceLabel", {
                                        side: sideName(box.owner),
                                        piece: PIECE_LABELS[pieceType],
                                        count: remaining,
                                    })}
                                    onClick={() => {
                                        box.pick(pieceType);
                                        setOpen(false);
                                    }}
                                    className="flex h-14 items-center justify-center gap-1 rounded-md text-wafuu-sumi transition-colors enabled:hover:bg-wafuu-washi-warm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-35 aria-pressed:bg-wafuu-washi-warm aria-pressed:ring-1 aria-pressed:ring-inset aria-pressed:ring-wafuu-sumi"
                                >
                                    <BoxPiece
                                        owner={box.owner}
                                        pieceType={pieceType}
                                        className="h-10 w-10"
                                    />
                                    <span
                                        aria-hidden="true"
                                        className="min-w-[2ch] text-left font-mono text-sm tabular-nums"
                                    >
                                        {remaining}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </div>
            </PopoverContent>
        </Popover>
    );
}

/** 開始局面の編集を 1 つ元に戻す。Ctrl+Z（⌘Z）でも戻せる。 */
export function UndoEditButton({ className }: { className?: string }): ReactElement {
    const { play } = useShogiMatchConfig();
    const undo = play?.busy || play?.studyPosition?.creating ? null : (play?.undoEdit ?? null);
    const undoByKey = useEffectEvent((event: KeyboardEvent) => {
        if (event.key.toLowerCase() !== "z" || !(event.ctrlKey || event.metaKey)) return;
        if (event.shiftKey || event.altKey || event.isComposing) return;
        if ((event.target as Element).closest?.("input, textarea, [contenteditable]")) return;
        event.preventDefault();
        undo?.();
    });
    useEffect(() => {
        window.addEventListener("keydown", undoByKey);
        return () => window.removeEventListener("keydown", undoByKey);
    }, []);
    const label = t("match.pieceBox.undoButton");
    return (
        <Button
            data-usage-action="play.edit_undo"
            type="button"
            variant="outline"
            size="icon"
            className={cn("shrink-0", PLAY_OUTLINE_BUTTON, className)}
            aria-label={label}
            title={label}
            disabled={!undo}
            onClick={() => undo?.()}
        >
            <UndoIcon className="h-5 w-5" />
        </Button>
    );
}

/**
 * 駒を選んでいる間だけ、`children` の場所に次の操作を出す。同じマスに重ねて、入れ替わっても
 * 高さを変えない。
 */
export function PieceBoxStatus({
    children,
    compact = false,
    className,
}: {
    children: ReactNode;
    /** 高さの決まった狭い行に入れる（文を小さくし、2 行までにする） */
    compact?: boolean;
    className?: string;
}): ReactElement {
    const { play } = useShogiMatchConfig();
    const { position } = useMatchState();
    const box = play?.pieceBox;
    const picked = box?.picked ?? null;
    const moving = box?.moving ?? null;
    const active = picked !== null || moving !== null;

    const releaseOnEscape = useEffectEvent((event: KeyboardEvent) => {
        if (event.key === "Escape" && !event.defaultPrevented) box?.release();
    });
    useEffect(() => {
        if (!active) return;
        window.addEventListener("keydown", releaseOnEscape);
        return () => window.removeEventListener("keydown", releaseOnEscape);
    }, [active]);

    const smallButton = cn(
        "shrink-0 text-sm",
        compact ? "h-11 px-2" : "px-2.5",
        PLAY_OUTLINE_BUTTON,
    );
    const statusClass = cn(
        "min-w-0 flex-1 leading-tight",
        compact ? "line-clamp-2 text-xs" : "text-sm",
    );
    return (
        <div className={cn("grid min-w-0", className)}>
            <div
                inert={active}
                className={cn("col-start-1 row-start-1 min-w-0", active && "invisible")}
            >
                {children}
            </div>
            <div
                role="status"
                className="col-start-1 row-start-1 flex min-h-11 min-w-0 items-center gap-2 self-center empty:hidden"
            >
                {box && picked && (
                    <>
                        <BoxPiece owner={box.owner} pieceType={picked} className="h-9 w-9" />
                        <span className={statusClass}>
                            {t("match.pieceBox.placeStatus")}
                            <span className="block text-xs text-wafuu-sumi-light">
                                {t("match.pieceBox.remainingLabel")}{" "}
                                <span className="font-mono tabular-nums">
                                    {remainingInBox(position, box.owner, picked)}
                                </span>
                            </span>
                        </span>
                        <Button
                            type="button"
                            variant="outline"
                            className={smallButton}
                            onClick={box.release}
                        >
                            {t("match.positionEditor.finishPlacementButton")}
                        </Button>
                    </>
                )}
                {box && moving && (
                    <>
                        <BoxPiece
                            owner={moving.piece.owner}
                            pieceType={moving.piece.type}
                            promoted={moving.piece.promoted}
                            className="h-9 w-9"
                        />
                        <span className={statusClass}>{t("match.pieceBox.moveStatus")}</span>
                        {isPromotable(moving.piece.type) && (
                            <Button
                                type="button"
                                variant="outline"
                                className={smallButton}
                                onClick={box.toggleMovingPromotion}
                            >
                                {t(
                                    moving.piece.promoted
                                        ? "match.pieceBox.unpromoteButton"
                                        : "match.pieceBox.promoteButton",
                                )}
                            </Button>
                        )}
                        <Button
                            type="button"
                            variant="outline"
                            className={smallButton}
                            onClick={box.returnMoving}
                        >
                            {t("match.pieceBox.returnButton")}
                        </Button>
                    </>
                )}
            </div>
        </div>
    );
}
