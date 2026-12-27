import type { AdditionsState, BookMove } from "@shogi/book-client";
import { renderHook, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { createTestBook, HIRATE, testGroup } from "../book-test-support";
import { walkLine } from "../positions";
import { useOtherChanges } from "./useOtherChanges";

const MOVES = ["2g2f", "8c8d", "2f2e"];

/** 値の変わった手 (`before`) を、手順の手ごとに指定した定跡。 */
function bookWith(changes: Partial<Record<string, Partial<BookMove>>>) {
    const { book } = createTestBook({ "": "2g2f:60", "2g2f": "8c8d:60", "2g2f 8c8d": "2f2e:60" });
    const line = book.line.bind(book);
    return Object.assign(book, {
        line: async (...request: Parameters<typeof line>) => {
            const reached = await line(...request);
            return {
                ...reached,
                positions: reached.positions.map((position) => ({
                    ...position,
                    moves: position.moves.map((move) => ({ ...move, ...changes[move.usi] })),
                })),
            };
        },
    });
}

const { sfen } = walkLine({ start: HIRATE, startPly: 0, moves: MOVES })[3];
const additionsOf = (values: AdditionsState["values"]) =>
    ({
        values,
        groups: [
            testGroup({
                id: "後",
                steps: [{ sfen, ply: 3, usi: "4a3b", value: 60, depth: 20 }],
                line: { start: HIRATE, startPly: 0, moves: MOVES },
            }),
        ],
    }) as AdditionsState;

it("足した手につられて値の変わった元の手を、変わり方の大きい順に返す", async () => {
    const book = bookWith({ "2g2f": { before: 44 }, "8c8d": { before: 20 } });
    const additions = additionsOf("ready");
    const { result } = renderHook(() => useOtherChanges(book, additions));
    await waitFor(() => expect(result.current).toHaveLength(2));
    expect(
        result.current.map(({ step, status, line }) => [
            step.usi,
            status?.before?.value,
            step.value,
            line?.moves,
        ]),
    ).toEqual([
        ["8c8d", 20, 60, ["2g2f"]],
        ["2g2f", 44, 60, []],
    ]);
});

it("自分で替えた手は、つられて変わった手に数えない", async () => {
    const book = bookWith({ "2g2f": { before: 44 }, "8c8d": { before: 20, origin: "revised" } });
    const additions = additionsOf("ready");
    const { result } = renderHook(() => useOtherChanges(book, additions));
    await waitFor(() => expect(result.current).toHaveLength(1));
    expect(result.current[0].step.usi).toBe("2g2f");
});
