import { parseStudySfen } from "@shogi/app-core";
import { type AddedGroup, type AddedStep, isBookError } from "@shogi/book-client";
import { formatNumber, t } from "@shogi/i18n";
import { formatBookMove, withTurnMark } from "@shogi/ui/notation/moveDisplay";
import { useState } from "react";
import { useBookViewer } from "../viewer/context";

/** 足した手を変える操作。取り消したものは、知らせから元に戻せる。 */
export function useAdditionEdits() {
    const { book, view, current, actions } = useBookViewer();
    const [busy, setBusy] = useState(false);

    async function run<T>(work: () => Promise<T>): Promise<T | null> {
        setBusy(true);
        const outcome = await work().then(
            (value) => ({ value }),
            (error: unknown) => ({ error }),
        );
        setBusy(false);
        if ("value" in outcome) return outcome.value;
        const { error } = outcome;
        // 別のタブで足していることは、欄が知らせている。
        if (!(isBookError(error) && error.code === "readOnly")) {
            const unreadable = isBookError(error) && error.code === "notBook";
            actions.notify({
                message: t(unreadable ? "bookPage.open.failure.notBook" : "bookPage.added.failed"),
            });
        }
        return null;
    }

    function offerRestore(message: string, groups: AddedGroup[]) {
        actions.notify({
            message,
            action: {
                label: t("bookPage.added.restore"),
                onSelect: () => void run(() => book.additions.restore(groups)),
            },
        });
    }

    return {
        busy,
        /** いまの局面で足す。 */
        add(steps: AddedStep[]) {
            const { line } = view;
            const moves = line.moves.slice(0, current.ply - line.startPly);
            return run(() => book.additions.add(steps, { ...line, moves }));
        },
        async remove(id: string) {
            const group = await run(() => book.additions.remove(id));
            if (!group) return;
            const { sfen, usi } = group.steps[group.steps.length - 1];
            const position = parseStudySfen(sfen);
            const move = withTurnMark(position.turn, formatBookMove(position, usi));
            offerRestore(
                group.line || group.steps.length === 1
                    ? t("bookPage.added.removed", { move })
                    : t("bookPage.added.cleared", { n: formatNumber(group.steps.length) }),
                [group],
            );
        },
        async clear() {
            const { moves } = book.getState().additions;
            const groups = await run(() => book.additions.clear());
            if (!groups?.length) return;
            offerRestore(t("bookPage.added.cleared", { n: formatNumber(moves) }), groups);
        },
        async importFile(file: File) {
            const moves = await run(() => book.additions.importFile(file));
            if (moves === null) return;
            actions.notify({
                message: moves
                    ? t("bookPage.added.imported", { n: formatNumber(moves) })
                    : t("bookPage.added.none"),
            });
        },
    };
}
