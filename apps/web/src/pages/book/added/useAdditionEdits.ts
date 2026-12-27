import { type AddedGroup, type AddedStep, isBookError } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { useState, useSyncExternalStore } from "react";
import { lineTo } from "../moves/useAhead";
import { useBookViewer, type ViewerPosition } from "../viewer/context";
import { moveNameAt } from "../viewer/values";
import { type AddedMove, isFile, removedWith, usedMovesOf } from "./entries";
import { stepName } from "./names";
import { type Removal, removalsOf } from "./removals";

/** 手どうしがつながっていないときの、取り消した数。 */
const countText = ({ length }: AddedMove[]) => t("bookPage.added.cleared", { n: length });

/** 手順の手の、定跡の評価値。候補手に無い手と、値の無い手は null。 */
const playedValues = (line: readonly Pick<ViewerPosition, "move" | "moves">[]) =>
    line
        .slice(1)
        .map(({ move }, i) => line[i].moves.find(({ usi }) => usi === move)?.value ?? null);

/** 手を足して評価値が替わった、手前の手。 */
export interface EarlierChange {
    move: string;
    from: number;
    to: number | null;
}

interface Added {
    /** 足した手に付いた値。先の局面が定跡にあれば、足した値でなく先の手の値になる。 */
    value: number | null;
    /** 評価値の替わった手前の手のうち、いちばん近いもの。 */
    earlier: EarlierChange | null;
}

/** 足した手を変える操作。できなければ理由を知らせ、null を返す。 */
export function useAdditionEdits() {
    const { book, view, line, current, actions } = useBookViewer();
    const notation = useMoveDisplayNotation();
    const [busy, setBusy] = useState(false);
    const store = removalsOf(book);
    const removals = useSyncExternalStore(store.subscribe, store.get);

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

    /** 取り消したことを、元に戻せるように残す。 */
    function keep(
        groups: AddedGroup[] | null,
        describe = (used: AddedMove[]) => {
            const move = stepName(used[0].step, notation);
            return used.length > 1
                ? t("bookPage.added.removedFrom", { move, n: used.length })
                : t("bookPage.added.removed", { move });
        },
    ): Removal | null {
        if (!groups?.length) return null;
        const message = describe(groups.flatMap(usedMovesOf));
        const removal = { message, groups };
        store.add(removal);
        return removal;
    }

    return {
        busy,
        /** まだ元に戻していないもの。 */
        removals,
        /** いまの局面で足す。足せなければ null。 */
        async add(steps: AddedStep[]): Promise<Added | null> {
            const path = lineTo({ view, line }, current.ply);
            const before = playedValues(line).slice(0, path.moves.length);
            const added = await run(() => book.additions.add(steps, path));
            if (!added) return null;
            await book.additions.settle();
            const reached = await book.line(path, { extend: 0 }).then(
                ({ positions }) => positions,
                () => null,
            );
            const after = reached ? playedValues(reached) : before;
            const changes = before.flatMap((from, i) =>
                from !== null && from !== after[i]
                    ? { move: moveNameAt(line, i + 1, notation), from, to: after[i] }
                    : [],
            );
            const last = steps.at(-1);
            const row = reached?.at(-1)?.moves.find(({ usi }) => usi === last?.usi);
            return { value: row?.value ?? last?.value ?? null, earlier: changes.at(-1) ?? null };
        },
        /** 取り消すと行き場の無くなる、先に続けて足した手も一緒に取り消す。 */
        async remove(id: string): Promise<Removal | null> {
            const { groups } = book.getState().additions;
            const removed = removedWith(groups, id);
            const ids = removed.map((group) => group.id);
            const loaded = removed.some((group) => group.id === id && isFile(group));
            const done = await run(() => book.additions.remove(ids));
            return loaded ? keep(done, countText) : keep(done);
        },
        clear: async (): Promise<Removal | null> =>
            keep(await run(() => book.additions.clear()), countText),
        /** 戻せたかを返す。 */
        async restore(removal: Removal) {
            const done = await run(() => book.additions.restore(removal.groups).then(() => true));
            if (done) store.drop(removal);
            return done ?? false;
        },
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
