import { parseStudySfen } from "@shogi/app-core";
import type {
    AddedGroup,
    AddedStatus,
    AddedStep,
    AdditionsState,
    BookLine,
} from "@shogi/book-client";
import { sfenAfter } from "../positions";

/** 足した手と、その状態。`status` は、調べている間は null。 */
export interface AddedMove {
    step: AddedStep;
    status: AddedStatus | null;
}

/** 一覧の 1 項目。 */
export type AddedEntry =
    | {
          kind: "chosen";
          group: AddedGroup;
          /** 選んで足した手。`replaced` があれば、残っている途中の手の最後。 */
          move: AddedMove;
          /** 一緒に足した途中の手。 */
          through: AddedMove[];
          /** `move` の局面までの手順。 */
          line: BookLine | null;
          /** 選んだ手が後から足した同じ手に替わり、途中の手だけが使われているときの、選んだ手。 */
          replaced: AddedStep | null;
      }
    /** 読み込んだファイルの見出し。取り消すのはファイルごと。 */
    | { kind: "file"; group: AddedGroup; count: number }
    | { kind: "loaded"; group: AddedGroup; move: AddedMove };

/** まとまりの中の、定跡に使われている手。後から足した同じ手に替わったものは除く。 */
export const usedMovesOf = ({ steps, used, status }: AddedGroup): AddedMove[] =>
    steps.map((step, i) => ({ step, status: status?.[i] ?? null })).filter((_, i) => used[i]);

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
    const groups = all
        .map((group) => ({ group, moves: usedMovesOf(group) }))
        .filter(({ moves }) => moves.length > 0);
    const isFile = ({ group: { line, steps } }: (typeof groups)[number]) =>
        line === null && steps.length > 1;
    const chosen = groups
        .filter((entry) => !isFile(entry))
        .map(({ group, moves }) => {
            const move = moves[moves.length - 1];
            const last = group.steps[group.steps.length - 1];
            const { line } = group;
            return {
                kind: "chosen" as const,
                group,
                move,
                through: moves.slice(0, -1),
                line: line && {
                    ...line,
                    moves: line.moves.slice(0, move.step.ply - line.startPly),
                },
                replaced: move.step === last ? null : last,
            };
        })
        .sort((a, b) => a.move.step.ply - b.move.step.ply || a.group.addedAt - b.group.addedAt);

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
        ...groups
            .filter(isFile)
            .flatMap(({ group, moves }) => [
                { kind: "file" as const, group, count: moves.length },
                ...moves.map((move) => ({ kind: "loaded" as const, group, move })),
            ]),
    ];
}

/** Safari は、7 日のあいだ触らないサイトの保存分を消すことがある。その前に声をかける。 */
const BACKUP_AFTER = 3 * 24 * 60 * 60 * 1000;

/** ファイルに保存していない手が、足してから 3 日を過ぎても残っているか。 */
export const needsBackup = (
    { unfiledSince }: Pick<AdditionsState, "unfiledSince">,
    now: number,
): boolean => unfiledSince !== null && now - unfiledSince > BACKUP_AFTER;
