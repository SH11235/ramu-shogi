import type { AddedStatus } from "@shogi/book-client";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MoveRow } from "./AddedRow";

afterEach(cleanup);

const STATUS: AddedStatus = { connected: true, known: true, value: 31, before: null };

function show(change: Partial<Parameters<typeof MoveRow>[0]> = {}) {
    render(
        <MoveRow
            place="13手目"
            after={null}
            move="☗3六歩"
            shown={STATUS}
            skipped={false}
            current={false}
            undo={1}
            locked={false}
            stacked={false}
            onOpen={vi.fn()}
            onUndo={vi.fn()}
            {...change}
        />,
    );
    return screen
        .getAllByRole("button")
        .map((button) => button.getAttribute("aria-label") ?? button.textContent);
}

it.each([
    ["足した手", STATUS, "13手目足した☗3六歩+31"],
    ["元の定跡にある手", { ...STATUS, before: { value: 38 } }, "13手目値を替えた☗3六歩+38 →+31"],
    ["値の変わらない手", { ...STATUS, before: { value: 31 } }, "13手目定跡と同じ☗3六歩+31"],
    ["元は値が無い手", { ...STATUS, before: { value: null } }, "13手目値を替えた☗3六歩+31"],
    ["値の決まらない手", { ...STATUS, value: null }, "13手目足した☗3六歩—値なし"],
    ["調べている間", "pending" as const, "13手目☗3六歩"],
])("%s", (_, shown, expected) => {
    expect(show({ shown })[0]).toBe(expected);
    cleanup();
    expect(show({ shown, stacked: true })[0]?.length).toBe(expected.length);
});

it("書き出すまで値が決まらない手は、値なしと書かない", () => {
    expect(show({ shown: { ...STATUS, value: null }, skipped: true })[0]).toContain(
        "書き出すと決まります",
    );
});

it("定跡からつながっていない手だけに、そう書く", () => {
    show({ after: "☖3二金 の次" });
    screen.getByText("☖3二金 の次");
    cleanup();
    show({ shown: { ...STATUS, connected: false } });
    screen.getByText("定跡からつながっていません");
});

it("一緒に消える手の数を、押す前に書く", () => {
    expect(show({ undo: 3 })[1]).toBe("☗3六歩 3手を取り消す");
    cleanup();
    expect(show({ undo: null })).toHaveLength(1);
});
