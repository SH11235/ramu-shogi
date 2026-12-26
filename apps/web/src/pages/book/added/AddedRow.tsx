import { type PositionState, parseStudySfen } from "@shogi/app-core";
import type { AddedStep, BookLine } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { BookScore } from "@shogi/ui/components/book/BookText";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import {
    formatBookMove,
    type MoveDisplayNotation,
    withTurnMark,
} from "@shogi/ui/notation/moveDisplay";
import { Button } from "@shogi/ui/primitives/button";
import type { ReactNode } from "react";
import { walkLine } from "../positions";
import type { AddedEntry } from "./entries";

const ROW_HEIGHT = 56;
const FILE_HEIGHT = 44;
/** 途中の手の 1 段と、段の下の余白。 */
const THROUGH_HEIGHT = 20;
const THROUGH_MARGIN = 8;
const THROUGH_COLUMNS = 4;

export function entryHeight(entry: AddedEntry): number {
    if (entry.kind === "file") return FILE_HEIGHT;
    if (entry.kind === "loaded" || entry.through.length === 0) return ROW_HEIGHT;
    const lines = Math.ceil(entry.through.length / THROUGH_COLUMNS);
    return ROW_HEIGHT + lines * THROUGH_HEIGHT + THROUGH_MARGIN;
}

const nameOf = (position: PositionState, usi: string, notation: MoveDisplayNotation) =>
    withTurnMark(position.turn, formatBookMove(position, usi, notation));

/** 足した局面。その局面へ進んだ手が分かれば、手も書く。 */
function placeName(
    { ply }: AddedStep,
    line: BookLine | null,
    notation: MoveDisplayNotation,
): string {
    const [before, reached] = line ? walkLine(line).slice(-2) : [];
    if (!reached?.move) return t("bookPage.export.ply", { n: ply });
    const move = nameOf(before.position, reached.move, notation);
    return t("bookPage.export.addedAfter", { n: ply, move });
}

function Disconnected() {
    return (
        <span className="text-xs text-wafuu-sumi-light">{t("bookPage.added.disconnected")}</span>
    );
}

interface UndoProps {
    disabled: boolean;
    label: string;
    onUndo: () => void;
}

function UndoButton({ disabled, label, onUndo }: UndoProps) {
    return (
        <Button
            variant="ghost"
            className="shrink-0 px-2 font-normal"
            aria-label={`${label} ${t("bookPage.added.undo")}`}
            disabled={disabled}
            onClick={onUndo}
        >
            {t("bookPage.added.undo")}
        </Button>
    );
}

interface AddedRowProps {
    entry: AddedEntry;
    /** 取り消せない間。 */
    locked: boolean;
    onOpen: (step: AddedStep, line: BookLine | null) => void;
    onUndo: (id: string) => void;
}

export function AddedRow({ entry, locked, onOpen, onUndo }: AddedRowProps) {
    const { group } = entry;
    const notation = useMoveDisplayNotation();
    const stepName = ({ sfen, usi }: AddedStep) => nameOf(parseStudySfen(sfen), usi, notation);
    const undo = (label: string) => (
        <UndoButton disabled={locked} label={label} onUndo={() => onUndo(group.id)} />
    );
    const row = (step: AddedStep, line: BookLine | null, notes: ReactNode, end: ReactNode) => (
        <div className="flex h-full items-start border-b border-border text-sm text-wafuu-sumi">
            <button
                type="button"
                className="flex h-full min-w-0 max-w-md flex-1 cursor-pointer flex-col text-left focus-visible:outline-none focus-visible:focus-ring-inset active:bg-wafuu-washi-warm [@media(hover:hover)]:hover:bg-wafuu-washi-warm"
                onClick={() => onOpen(step, line)}
            >
                <span className="flex h-14 shrink-0 flex-col justify-center px-2">
                    <span className="flex items-center gap-2 md:gap-3">
                        <span className="min-w-0 max-w-48 flex-1">
                            {placeName(step, line, notation)}
                        </span>
                        <span className="min-w-20 whitespace-nowrap text-base font-medium md:min-w-28">
                            {stepName(step)}
                        </span>
                        <span className="w-12 shrink-0 text-right md:w-14">
                            {step.value !== null && <BookScore value={step.value} />}
                        </span>
                    </span>
                    {group.connected === false && entry.kind === "chosen" && <Disconnected />}
                </span>
                {notes}
            </button>
            {end}
        </div>
    );

    if (entry.kind === "file") {
        const title = t("bookPage.added.file", { n: group.steps.length });
        return (
            <div className="flex h-full items-center gap-3 border-b border-border px-2 text-sm">
                <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-medium">{title}</span>
                    {group.connected === false && <Disconnected />}
                </span>
                {undo(title)}
            </div>
        );
    }
    if (entry.kind === "loaded") return row(entry.step, null, null, null);

    const { step, through, line } = entry;
    const notes = through.length > 0 && (
        <span className="grid grid-cols-4 gap-x-2 px-2 text-xs leading-5 text-wafuu-sumi-light">
            {through.map((passed) => (
                <span key={passed.ply} className="truncate">
                    <span className="font-mono">{passed.ply + 1}</span> {stepName(passed)}
                </span>
            ))}
        </span>
    );
    return row(
        step,
        line,
        notes,
        <span className="flex h-14 items-center">{undo(stepName(step))}</span>,
    );
}
