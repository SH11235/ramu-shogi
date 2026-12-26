import { parseStudySfen } from "@shogi/app-core";
import type { AddedGroup, AddedStep, AdditionsState, BookLine } from "@shogi/book-client";
import { sfenAfter } from "../positions";

/** 一覧の 1 項目。 */
export type AddedEntry =
    /** 選んで足した手。`through` は一緒に足した途中の手。 */
    | {
          kind: "chosen";
          group: AddedGroup;
          step: AddedStep;
          through: AddedStep[];
          line: BookLine | null;
      }
    /** 読み込んだファイルの見出し。取り消すのはファイルごと。 */
    | { kind: "file"; group: AddedGroup }
    | { kind: "loaded"; group: AddedGroup; step: AddedStep };

const extendsLine = (line: BookLine, base: BookLine) =>
    line.start === base.start &&
    line.startPly === base.startPly &&
    line.moves.length >= base.moves.length &&
    base.moves.every((move, i) => move === line.moves[i]);

const keyOf = ({ sfen, usi }: AddedStep) => `${sfen} ${usi}`;

/** 同じ手を何度も足したときや、足した手の先にまた足したときに、定跡に使われる手と値。 */
export function usedMoves(groups: readonly AddedGroup[]) {
    const latest = new Map(
        groups.flatMap(({ steps }) => steps.map((step) => [keyOf(step), step] as const)),
    );
    const starts = new Set([...latest.values()].map(({ sfen }) => sfen));
    return {
        /** 後から同じ手を足し直していない。 */
        isUsed: (step: AddedStep) => latest.get(keyOf(step)) === step,
        /** 使われる値。行き先の局面でも手を足してあれば、値はそこから決まるので null。 */
        usedValue(step: AddedStep) {
            const value = latest.get(keyOf(step))?.value ?? null;
            if (value === null) return null;
            return starts.has(sfenAfter(parseStudySfen(step.sfen), step.usi)) ? null : value;
        },
    };
}

/** 手数の順。同じ手順の中で足した手は続けて並べ、読み込んだファイルは最後にまとめる。 */
export function addedEntries(all: readonly AddedGroup[]): AddedEntry[] {
    const { isUsed } = usedMoves(all);
    const groups = all.filter(({ steps }) => steps.some(isUsed));
    const isFile = ({ line, steps }: AddedGroup) => line === null && steps.length > 1;
    const chosen = groups
        .filter((group) => !isFile(group))
        .map((group) => ({
            kind: "chosen" as const,
            group,
            step: group.steps[group.steps.length - 1],
            through: group.steps.slice(0, -1),
            line: group.line,
        }))
        .sort((a, b) => a.step.ply - b.step.ply || a.group.addedAt - b.group.addedAt);

    const placed = new Set<(typeof chosen)[number]>();
    for (const head of chosen) {
        if (placed.has(head)) continue;
        let tail = head;
        for (const entry of chosen) {
            const follows =
                entry === head ||
                (entry.line !== null && tail.line !== null && extendsLine(entry.line, tail.line));
            if (placed.has(entry) || !follows) continue;
            placed.add(entry);
            tail = entry;
        }
    }

    return [
        ...placed,
        ...groups.filter(isFile).flatMap((file) => {
            const group = { ...file, steps: file.steps.filter(isUsed) };
            return [
                { kind: "file" as const, group },
                ...group.steps.map((step) => ({ kind: "loaded" as const, group, step })),
            ];
        }),
    ];
}

type Kept = Pick<AdditionsState, "groups" | "savedToFileAt">;

/** ファイルに保存していない手を、最後に足した時刻。無ければ null。 */
function unfiledSince({ groups, savedToFileAt }: Kept): number | null {
    const latest = Math.max(0, ...groups.map(({ addedAt }) => addedAt));
    return latest > (savedToFileAt ?? 0) ? latest : null;
}

/** Safari は、7 日のあいだ触らないサイトの保存分を消すことがある。その前に声をかける。 */
const BACKUP_AFTER = 3 * 24 * 60 * 60 * 1000;

/** ファイルに保存していない手が、最後に足してから 3 日を過ぎても残っているか。 */
export function needsBackup(additions: Kept, now: number): boolean {
    const since = unfiledSince(additions);
    return since !== null && now - since > BACKUP_AFTER;
}

/** 足した手がこの画面にしか無く、定跡を閉じると失われる。 */
export const losesAdditions = (additions: Kept & Pick<AdditionsState, "saved">) =>
    !additions.saved && unfiledSince(additions) !== null;
