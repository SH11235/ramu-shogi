import { createInitialPositionState } from "@shogi/app-core";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { AheadMove, BookMove } from "../../../../book-client/src/types";
import { BookCandidateHeader, BookCandidateRow } from "./BookCandidate";

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});
const labels = {
    value: (text: string) => `評価値 ${text}`,
    lossBy: (n: number) => `1位との差 ${n}`,
    ahead: "この先",
    count: (n: number) => `${n}手`,
    merge: (n: number) => `↳ ${n}手目`,
    limit: "60手+",
    repetition: "千日手",
    record: "棋譜",
    added: "足した手",
    revised: "値を更新",
    noValue: "値なし",
};
const move: BookMove = { usi: "7g7f", origin: "revised", loss: 1001, value: -32000, depth: 1 };
const props = { move, labels, position: createInitialPositionState(), onSelect: vi.fn() };
it("見出しに題・候補数・差の列の名前・30以内の数を出す", () => {
    const v = render(
        <BookCandidateHeader
            title="☖24手目"
            count={13}
            within30={3}
            labels={{
                candidates: (n) => `候補${n}`,
                within30: (n) => `差30以内 ${n}`,
                loss: "差",
                ahead: "この先",
            }}
        />,
    );
    expect(v.getByRole("heading").textContent).toBe("☖24手目");
    expect(v.container.textContent).toBe("☖24手目候補13差差30以内 3この先");
});
it("題が長くて入らないときは、候補の数を落とさず、横に縮める", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(120);
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(150);
    const v = render(
        <BookCandidateHeader
            title="☗Move 113"
            count={24}
            within30={8}
            labels={{
                candidates: (n) => `${n} moves`,
                within30: (n) => `${n} within 30`,
                loss: "Diff",
                ahead: "Ahead",
            }}
        />,
    );
    const fitted = v.getByText("24 moves").closest<HTMLElement>("[style]");
    expect(fitted?.contains(v.getByRole("heading"))).toBe(true);
    expect(fitted?.style.transform).toBe("scaleX(0.8)");
});
it("この先が入らないときは、数を切らずに横に縮める", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(40);
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(50);
    const v = render(
        <BookCandidateRow
            {...props}
            ahead={{ usi: move.usi, end: "merge", count: 3, mergePly: 120, replies: [] }}
        />,
    );
    expect(v.getByText("↳ 120手目").style.transform).toBe("scaleX(0.8)");
});
it("届く前と後で列を保つ。別の手の返事は使わない", () => {
    const v = render(<BookCandidateRow {...props} next played />);
    const row = v.getByRole("button");
    const layout = row.className;
    expect(row.textContent).toContain("7六歩-32000999+棋譜");
    const ahead: AheadMove = {
        usi: move.usi,
        count: 4,
        replies: ["3c3d", "2g2f", "8c8d"],
        end: "stop",
    };
    v.rerender(<BookCandidateRow {...props} ahead={ahead} next played />);
    expect(row.className).toBe(layout);
    expect(row.textContent).toContain("☖3四歩☗2六歩☖8四歩4手");
    expect(row.getAttribute("aria-label")).toBe(
        "7六歩, 評価値 -32000, 1位との差 1001, 棋譜, 値を更新, この先 4手",
    );
    fireEvent.click(row);
    expect(props.onSelect).toHaveBeenCalledWith(move.usi);
    v.rerender(
        <BookCandidateRow {...props} move={{ ...move, usi: "2g2f", value: null }} ahead={ahead} />,
    );
    expect(row.textContent).toBe("2六歩—値なし");
    expect(row.getAttribute("aria-label")).toBe("2六歩, 値なし, 値を更新");
});
it.each([
    ["merge", "↳ 24手目"],
    ["repetition", "千日手"],
    ["limit", "60手+"],
    ["stop", "0手"],
] as const)("終わり方 %s", (end, text) => {
    const v = render(
        <BookCandidateRow
            {...props}
            ahead={{ usi: move.usi, end, count: 0, mergePly: 24, replies: [] }}
        />,
    );
    expect(v.getByText(text)).toBeTruthy();
});
