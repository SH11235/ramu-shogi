import type { AddedStep } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { Button } from "@shogi/ui/primitives/button";
import type { ReactNode } from "react";
import { removedWith, usedMovesOf } from "../added/entries";
import { stepName } from "../added/names";
import { useBookViewer, type ViewerPosition } from "../viewer/context";
import { ROW_BUTTON_CLASS } from "../viewer/rowButton";
import { chosenGroup, type MoveRow, stepsBefore } from "./adding";

interface StepsNoteProps {
    at: ViewerPosition;
    rows: readonly MoveRow[];
    busy: boolean;
    onUndo: (id: string) => void;
}

/**
 * 行の手のほかに、一緒に足す手か、一緒に取り消す手。行のボタンでは何が変わるか分からないので、手の名前で出す。
 */
export function StepsNote({ at, rows, busy, onUndo }: StepsNoteProps) {
    const { state, line } = useBookViewer();
    const notation = useMoveDisplayNotation();
    const { groups } = state.additions;
    if (!state.writable) return <Note text={t("bookPage.analyze.readOnly")} />;

    const namesOf = (steps: readonly AddedStep[]) =>
        steps.map((step) => stepName(step, notation)).join(" → ");
    const chains = rows.flatMap(({ usi }) => {
        const group = chosenGroup(groups, at.sfen, usi);
        const steps = group
            ? removedWith(groups, group.id)
                  .flatMap(usedMovesOf)
                  .map(({ step }) => step)
            : [];
        return group && steps.length > 1 ? [{ id: group.id, moves: namesOf(steps) }] : [];
    });
    const before = at.known === null ? null : stepsBefore(line, at.ply - line[0].ply);
    return (
        <>
            {before && before.length > 0 && (
                <Note text={t("bookPage.analyze.together", { moves: namesOf(before) })} />
            )}
            {chains.map(({ id, moves }) => (
                <Note key={id} text={t("bookPage.analyze.chain", { moves })}>
                    <Button
                        variant="outline"
                        className={ROW_BUTTON_CLASS}
                        aria-label={`${moves} ${t("bookPage.added.undo")}`}
                        aria-busy={busy}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => !busy && onUndo(id)}
                    >
                        {t("bookPage.added.undo")}
                    </Button>
                </Note>
            ))}
        </>
    );
}

function Note({ text, children }: { text: string; children?: ReactNode }) {
    return (
        <div className="flex min-h-11 items-center justify-between gap-3 border-b border-border px-3 py-1 text-xs leading-5 text-wafuu-sumi">
            <p className="min-w-0">{text}</p>
            {children}
        </div>
    );
}
