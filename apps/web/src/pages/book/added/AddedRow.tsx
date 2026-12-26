import type { AddedStep, BookLine } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { BookNoValue, BookScore } from "@shogi/ui/components/book/BookText";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { Button } from "@shogi/ui/primitives/button";
import type { ReactNode } from "react";
import type { AddedEntry, AddedMove } from "./entries";
import { placeName, stepName, undoLabel } from "./names";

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

interface UndoProps {
    disabled: boolean;
    /** 取り消すもの。 */
    name: string;
    label: string;
    onUndo: () => void;
}

function UndoButton({ disabled, name, label, onUndo }: UndoProps) {
    return (
        <Button
            variant="ghost"
            // 字の数で幅を変えると、手と値の列が行ごとにずれる。長いものは 2 段に折る。
            className="h-auto min-h-10 w-19 shrink-0 whitespace-normal px-1 py-0 text-balance font-normal leading-5 [word-break:auto-phrase]"
            aria-label={`${name} ${label}`}
            disabled={disabled}
            onClick={onUndo}
        >
            {label}
        </Button>
    );
}

interface AddedRowProps {
    entry: AddedEntry;
    /** 足した手の状態を調べている。 */
    pending: boolean;
    /** 取り消せない間。 */
    locked: boolean;
    onOpen: (step: AddedStep, line: BookLine | null) => void;
    onUndo: (id: string) => void;
}

export function AddedRow({ entry, pending, locked, onOpen, onUndo }: AddedRowProps) {
    const notation = useMoveDisplayNotation();
    const undo = (name: string, label: string) => (
        <UndoButton
            disabled={locked}
            name={name}
            label={label}
            onUndo={() => onUndo(entry.group.id)}
        />
    );
    const row = (
        { step, status }: AddedMove,
        line: BookLine | null,
        part: { note?: ReactNode; through?: ReactNode; end?: ReactNode },
    ) => (
        <div className="flex h-full items-start border-b border-border text-sm text-wafuu-sumi">
            <button
                type="button"
                className="flex h-full min-w-0 max-w-md flex-1 cursor-pointer flex-col text-left focus-visible:focus-ring-inset active:bg-wafuu-washi-warm [@media(hover:hover)]:hover:bg-wafuu-washi-warm"
                onClick={() => onOpen(step, line)}
            >
                <span className="flex h-14 shrink-0 flex-col justify-center px-2">
                    <span className="flex items-center gap-2 md:gap-3">
                        <span className="min-w-0 max-w-48 flex-1 break-keep">
                            {placeName(step, line, notation)}
                        </span>
                        <span className="min-w-20 whitespace-nowrap text-base font-medium md:min-w-28">
                            {stepName(step, notation)}
                        </span>
                        <span className="w-12 shrink-0 text-right md:w-14">
                            {status && status.value !== null ? (
                                <BookScore value={status.value} />
                            ) : (
                                // 読み込んだ値がそのまま使われるとは限らないので、分かるまで空けておく。
                                !pending && <BookNoValue label={t("bookPage.moves.noValue")} />
                            )}
                        </span>
                    </span>
                    <span className="flex flex-wrap gap-x-2 text-xs text-wafuu-sumi-light">
                        {part.note}
                        {status?.connected === false && (
                            <span>{t("bookPage.added.disconnected")}</span>
                        )}
                    </span>
                </span>
                {part.through}
            </button>
            {part.end}
        </div>
    );

    if (entry.kind === "file") {
        const title = t("bookPage.added.file", { n: entry.count });
        return (
            <div className="flex h-full items-center gap-3 border-b border-border px-2 text-sm">
                <span className="min-w-0 flex-1 font-medium">{title}</span>
                {undo(title, t("bookPage.added.undo"))}
            </div>
        );
    }
    if (entry.kind === "loaded") return row(entry.move, null, {});

    const { move, through, line, replaced } = entry;
    return row(move, line, {
        note: replaced && (
            <span>{t("bookPage.added.leadsTo", { move: stepName(replaced, notation) })}</span>
        ),
        through: through.length > 0 && (
            <span className="grid grid-cols-4 gap-x-2 px-2 text-xs leading-5 text-wafuu-sumi-light">
                {through.map(({ step }) => (
                    <span key={step.ply} className="truncate">
                        <span className="font-mono">{step.ply + 1}</span> {stepName(step, notation)}
                    </span>
                ))}
            </span>
        ),
        end: (
            <span className="flex h-14 items-center">
                {undo(stepName(move.step, notation), undoLabel(through.length + 1))}
            </span>
        ),
    });
}
