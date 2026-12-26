import { parseStudySfen } from "@shogi/app-core";
import { type AddedGroup, type AddedStep, isBookError } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { formatBookMove, withTurnMark } from "@shogi/ui/notation/moveDisplay";
import { useState } from "react";
import { useBookViewer } from "../viewer/context";

/** 取り消したまとまりと、そのことを知らせる文。 */
export interface Removed {
    message: string;
    groups: AddedGroup[];
}

/** 足した手を変える操作。できなければ理由を知らせ、null を返す。 */
export function useAdditionEdits() {
    const { book, view, current, actions } = useBookViewer();
    const notation = useMoveDisplayNotation();
    const [busy, setBusy] = useState(false);

    /** `tooLarge` は、足せる数か読める大きさを超えたときの文。 */
    async function run<T>(
        work: () => Promise<T>,
        tooLarge = t("bookPage.added.full"),
    ): Promise<T | null> {
        setBusy(true);
        const outcome = await work().then(
            (value) => ({ value }),
            (error: unknown) => ({ error }),
        );
        setBusy(false);
        if ("value" in outcome) return outcome.value;
        const code = isBookError(outcome.error) ? outcome.error.code : null;
        // 別のタブで足していることは、欄が知らせている。
        if (code !== "readOnly") {
            const message =
                code === "tooLarge"
                    ? tooLarge
                    : code === "outOfRange"
                      ? t("bookPage.added.outOfRange")
                      : code === "notBook"
                        ? t("bookPage.open.failure.notBook")
                        : t("bookPage.added.failed");
            actions.notify({ message });
        }
        return null;
    }

    return {
        busy,
        /** いまの局面で足す。 */
        add(steps: AddedStep[]) {
            const { line } = view;
            const moves = line.moves.slice(0, current.ply - line.startPly);
            return run(() => book.additions.add(steps, { ...line, moves }));
        },
        /** 足した手の値だけを替える。先に足すので、途中で止まっても元の手は残る。 */
        replace: ({ id, line }: AddedGroup, steps: AddedStep[]) =>
            run(async () => {
                const added = await book.additions.add(steps, line);
                await book.additions.remove(id);
                return added;
            }),
        async remove(id: string): Promise<Removed | null> {
            const group = await run(() => book.additions.remove(id));
            if (!group) return null;
            const { sfen, usi } = group.steps[group.steps.length - 1];
            const position = parseStudySfen(sfen);
            const move = withTurnMark(position.turn, formatBookMove(position, usi, notation));
            const message =
                group.line || group.steps.length === 1
                    ? t("bookPage.added.removed", { move })
                    : t("bookPage.added.cleared", { n: group.steps.length });
            return { message, groups: [group] };
        },
        async clear(): Promise<Removed | null> {
            const { moves } = book.getState().additions;
            const groups = await run(() => book.additions.clear());
            if (!groups?.length) return null;
            return { message: t("bookPage.added.cleared", { n: moves }), groups };
        },
        /** 戻せたかを返す。 */
        restore: async ({ groups }: Removed) =>
            (await run(() => book.additions.restore(groups).then(() => true))) ?? false,
        async importFile(file: File) {
            const moves = await run(
                () => book.additions.importFile(file),
                t("bookPage.added.tooLarge"),
            );
            if (moves === null) return;
            actions.notify({
                message: moves
                    ? t("bookPage.added.imported", { n: moves })
                    : t("bookPage.added.none"),
            });
        },
    };
}
