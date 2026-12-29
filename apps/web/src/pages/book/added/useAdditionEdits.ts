import { type AddedGroup, type AddedStep, isBookError } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { useState, useSyncExternalStore } from "react";
import { lineTo } from "../moves/useAhead";
import { useBookViewer, type ViewerPosition } from "../viewer/context";
import { moveKey, moveNameAt, signed } from "../viewer/values";
import { type AddedMove, isFile, removedWith, usedMovesOf } from "./entries";
import { moveName } from "./names";
import { type Removal, removalsOf } from "./removals";

/** 手どうしがつながっていないときの、取り消した数。 */
const countText = ({ length }: AddedMove[]) => t("bookPage.added.cleared", { n: length });

/** 手順の手の、定跡の評価値。候補手に無い手と、値の無い手は null。 */
const playedValues = (line: readonly Pick<ViewerPosition, "move" | "moves">[]) =>
    line
        .slice(1)
        .map(({ move }, i) => line[i].moves.find(({ usi }) => usi === move)?.value ?? null);

interface Added {
    /** 足した手に付いた値。先の局面が定跡にあれば、足した値でなく先の手の値になる。 */
    value: number | null;
    /** 知らせに続けて書く、評価値の替わった手前の手。 */
    withEarlier: (told: string) => string;
}

interface Removed {
    removal: Removal;
    /** 取り消したことと、評価値の替わった手前の手。 */
    said: string;
}

/** 足した手を変える操作。できなければ理由を知らせ、null を返す。 */
export function useAdditionEdits() {
    const { book, view, line, current, actions } = useBookViewer();
    const notation = useMoveDisplayNotation();
    const [busy, setBusy] = useState(false);
    const store = removalsOf(book);
    const removals = useSyncExternalStore(store.subscribe, store.get);

    /**
     * `tooLarge` は、足せる数か読める大きさを超えたときの文。`unreadable` は、`work` の読むファイルを読めなく
     * なったときの文。
     */
    async function run<T>(
        work: () => Promise<T>,
        tooLarge = t("bookPage.added.full"),
        unreadable = t("bookPage.moves.unreadable"),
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
                        : code === "gone" || code === "permission"
                          ? unreadable
                          : t("bookPage.added.failed");
            actions.notify({ message });
        }
        return null;
    }

    /**
     * 足した手を変え、いまの手順で評価値の替わった手を光らせる。知らせには、いまの局面から
     * いちばん近い手前の 1 手だけを書く。
     */
    async function track<T>(work: () => Promise<T | null>, steps: readonly AddedStep[] = []) {
        const path = lineTo({ view, line }, view.line.startPly + view.line.moves.length);
        const index = current.ply - line[0].ply;
        const before = playedValues(line).slice(0, path.moves.length);
        const done = await work();
        if (done === null) return null;
        await book.additions.settle();
        const reached = await book.line(path, { extend: 0 }).then(
            ({ positions }) => positions,
            () => null,
        );
        const after = reached ? playedValues(reached) : before;
        const changed = before.flatMap((from, i) => (from === after[i] ? [] : [i]));
        actions.markChanged([
            ...changed.map((i) => moveKey(line[i].sfen, path.moves[i])),
            ...steps.map(({ sfen, usi }) => moveKey(sfen, usi)),
        ]);
        const near = changed.filter((i) => i < index && before[i] !== null).at(-1);
        const withEarlier = (told: string) =>
            near === undefined
                ? told
                : t("bookPage.analyze.movesEarlier", {
                      told,
                      move: moveNameAt(line, near + 1, notation, true),
                      from: signed(before[near] ?? 0),
                      to: after[near] === null ? "—" : signed(after[near]),
                  });
        return { done, at: reached?.[index] ?? null, withEarlier };
    }

    /** 取り消したことを、元に戻せるように残す。 */
    function keep(
        groups: AddedGroup[] | null,
        describe = (used: AddedMove[]) => {
            // 値を替えた手は、その先の手より後に足している。
            const first = used.reduce((a, b) => (b.step.ply < a.step.ply ? b : a));
            const move = moveName(first, notation);
            const before = first.status?.before?.value ?? null;
            if (used.length === 1 && before !== null) {
                return t("bookPage.added.reverted", { move, value: signed(before) });
            }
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
            const added = await track(() => run(() => book.additions.add(steps, path)), steps);
            if (!added) return null;
            const last = steps.at(-1);
            const row = added.at?.moves.find(({ usi }) => usi === last?.usi);
            const { withEarlier } = added;
            return { value: row?.value ?? last?.value ?? null, withEarlier };
        },
        /** 取り消すと行き場の無くなる、先に続けて足した手も一緒に取り消す。 */
        async remove(ids: readonly string[]): Promise<Removed | null> {
            const { groups } = book.getState().additions;
            const removed = removedWith(groups, ids);
            const all = removed.map(({ id }) => id);
            const tracked = await track(() => run(() => book.additions.remove(all)));
            const describe = removed.some(isFile) ? countText : undefined;
            const removal = tracked && keep(tracked.done, describe);
            return removal && { removal, said: tracked.withEarlier(removal.message) };
        },
        clear: async (): Promise<Removal | null> =>
            keep(await run(() => book.additions.clear()), countText),
        /** 戻せたかを返す。 */
        async restore(removal: Removal) {
            const done = await track(() =>
                run(() => book.additions.restore(removal.groups).then(() => true)),
            );
            if (done) store.drop(removal);
            return done !== null;
        },
        async importFile(file: File) {
            const moves = await run(
                () => book.additions.importFile(file),
                t("bookPage.added.tooLarge"),
                t("bookPage.added.failed"),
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
