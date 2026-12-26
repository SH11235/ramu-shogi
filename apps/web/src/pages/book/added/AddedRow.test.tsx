import type { AddedGroup, AddedStatus } from "@shogi/book-client";
import { cleanup, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { HIRATE, testGroup } from "../book-test-support";
import { walkLine } from "../positions";
import { AddedRow } from "./AddedRow";
import { addedEntries } from "./entries";

const MOVES = ["9g9f", "3c3d", "2g2f"];
const steps = walkLine({ start: HIRATE, startPly: 0, moves: MOVES })
    .slice(0, -1)
    .map(({ sfen, ply }, i) => ({
        sfen,
        ply,
        usi: MOVES[i],
        value: i === 2 ? 10 : null,
        depth: 1,
    }));

function show(group: Partial<AddedGroup>, pending = false) {
    const all = [testGroup({ id: "A", steps, ...group })];
    render(
        addedEntries(all).map((entry, i) => (
            <AddedRow
                key={String(i)}
                entry={entry}
                pending={pending}
                locked={false}
                onOpen={vi.fn()}
                onUndo={vi.fn()}
            />
        )),
    );
    return screen
        .getAllByRole("button")
        .map((button) => button.getAttribute("aria-label") ?? button.textContent);
}
const status = (...values: (number | null)[]): AddedStatus[] =>
    values.map((value) => ({ connected: true, value }));

it("使われる値を出し、決まらないものは値なしとする", () => {
    expect(show({ status: status(-5, 0, null) })).toEqual([
        "読み込んだ手 3 取り消す",
        "0手目☗9六歩-5",
        "1手目☖3四歩0",
        "2手目☗2六歩—値なし",
    ]);
});

it("調べている間は、読み込んだ値を出さずに空けておく", () => {
    expect(show({ status: null }, true).slice(1)).toEqual([
        "0手目☗9六歩",
        "1手目☖3四歩",
        "2手目☗2六歩",
    ]);
});

it("つながっていない手だけに、そう書く", () => {
    const [first, ...rest] = status(1, 2, 3);
    show({ status: [{ ...first, connected: false }, ...rest] });
    const mark = screen.getByText("定跡の手順からつながっていない");
    expect(mark.closest("button")?.textContent).toContain("9六歩");
});

it("取り消すと一緒に消える手の数と、途中の手だけが残っていることを、押す前に書く", () => {
    const line = { start: HIRATE, startPly: 0, moves: MOVES.slice(0, 2) };
    expect(show({ line, status: status(1, 2, 3) })).toContain("☗2六歩 3手を取り消す");
    cleanup();
    const replaced = show({ line, status: status(1, 2, 3), used: [true, false, false] });
    expect(replaced).toEqual(["0手目☗9六歩+1☗2六歩 までの途中の手", "☗9六歩 取り消す"]);
});
