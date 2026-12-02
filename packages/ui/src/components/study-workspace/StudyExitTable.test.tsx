import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { StudyExitTable, useExitTableState } from "./StudyExitTable";
import { cp } from "./study-test-support";
import * as exits from "./studyExits";
import * as studyView from "./studyView";

const rows: exits.ExitRow[] = [
    {
        id: "a",
        label: "7六歩",
        ply: 1,
        mover: "sente",
        unextended: false,
        source: null,
        analysis: cp(30),
    },
    {
        id: "b",
        label: "5六歩",
        ply: 1,
        mover: "sente",
        unextended: false,
        source: null,
        analysis: cp(20),
    },
];
const getRows = () => rows;
function Table({ live, selected = "b" }: { live: exits.ExitLive; selected?: string }) {
    return (
        <StudyExitTable
            getRows={getRows}
            state={useExitTableState()}
            live={live}
            selected={selected}
            onSelect={() => {}}
        />
    );
}
afterEach(() => vi.restoreAllMocks());

it("途中値が届いた行だけを整形し、表示順を保つ", () => {
    const arrange = vi.spyOn(exits, "exitView");
    const format = vi.spyOn(studyView, "formatStudyScore");
    const view = render(<Table live={{ nodeId: "a", score: null }} />);
    const calls = arrange.mock.calls.length;
    expect(calls).toBeGreaterThan(0);
    expect(screen.getByRole("cell", { name: "読み中 +30" })).toBeTruthy();
    expect(screen.queryByText(/並びはそのまま/)).toBeNull();
    format.mockClear();
    view.rerender(<Table live={{ nodeId: "a", score: cp(90) }} />);
    expect(screen.getByRole("cell", { name: "読み中 +90" })).toBeTruthy();
    expect(format).toHaveBeenCalledWith(cp(90));
    expect(format).not.toHaveBeenCalledWith(cp(20));
    view.rerender(<Table selected="a" live={{ nodeId: "b", score: cp(110) }} />);
    expect(screen.getByRole("cell", { name: "読み中 +110" })).toBeTruthy();
    expect(arrange).toHaveBeenCalledTimes(calls);
});

it("解析値の変更後、最初のクリックで順を更新し、次のクリックで反転する", () => {
    const view = render(<Table live={{ nodeId: "b", score: null }} />);
    view.rerender(<Table live={{ nodeId: "b", score: cp(110) }} />);
    expect(screen.getByText(/解析の値が変わった出口があります/)).toBeTruthy();
    const first = () => within(screen.getAllByRole("row")[1]).getByRole("button").textContent;
    expect(first()).toContain("7六歩");
    fireEvent.click(screen.getByRole("button", { name: "解析 ▼" }));
    expect(first()).toContain("5六歩");
    expect(screen.queryByText(/並びはそのまま/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "解析 ▼" }));
    expect(first()).toContain("7六歩");
    expect(screen.getByRole("button", { name: "解析 ▲" })).toBeTruthy();
});
