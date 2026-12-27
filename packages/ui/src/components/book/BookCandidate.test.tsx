import { createInitialPositionState } from "@shogi/app-core";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
    type BookAhead,
    BookCandidateRow,
    type BookCandidateRowProps,
    BookMoreRow,
} from "./BookCandidate";

afterEach(cleanup);
const labels = {
    rank: (n: number) => `${n}位`,
    value: (text: string) => `評価値 ${text}`,
    count: (n: number) => `${n}手続く`,
    none: "ここまで",
    merge: (n: number) => `${n}手目に合流`,
    limit: "60手以上続く",
    repetition: "千日手",
    record: "棋譜",
    added: "足した手",
    revised: "値を更新",
    noValue: "値なし",
};
const props: BookCandidateRowProps = {
    move: { usi: "7g7f", origin: "revised", value: -32000 },
    rank: 2,
    labels,
    position: createInitialPositionState(),
    onSelect: vi.fn(),
};
const ahead = (part: Partial<BookAhead> = {}): BookAhead => ({
    usi: "7g7f",
    end: "stop",
    count: 4,
    replies: ["3c3d", "2g2f", "8c8d"],
    ...part,
});

it("届く前と後で列を保つ。別の手の先は使わない", () => {
    const v = render(<BookCandidateRow {...props} next played />);
    const row = v.getByRole("button");
    const layout = row.className;
    expect(row.textContent).toBe("27六歩-32000棋譜値を更新");
    v.rerender(<BookCandidateRow {...props} ahead={ahead()} next played />);
    expect(row.className).toBe(layout);
    expect(row.textContent).toContain("☖3四歩☗2六歩☖8四歩4手続く");
    expect(row.getAttribute("aria-label")).toBe(
        "7六歩, 2位, 評価値 -32000, 棋譜, 値を更新, 4手続く",
    );
    fireEvent.click(row);
    expect(props.onSelect).toHaveBeenCalledWith("7g7f");
    const unscored = { ...props.move, usi: "2g2f", value: null };
    v.rerender(<BookCandidateRow {...props} move={unscored} ahead={ahead()} />);
    expect(row.getAttribute("aria-label")).toBe("2六歩, 値なし, 値を更新");
});

it.each([
    [{ end: "merge", mergePly: 24 }, "24手目に合流", true],
    [{ end: "repetition" }, "千日手", true],
    [{ end: "limit" }, "60手以上続く", true],
    [{ end: "stop", count: 1 }, "1手続く", true],
    [{ end: "stop", count: 0 }, "ここまで", false],
] as const)("%o は「%s」と書き、先がある手にだけ矢印を付ける", (part, text, goesOn) => {
    const v = render(<BookCandidateRow {...props} ahead={ahead({ ...part, replies: [] })} />);
    expect(v.getByText(text).querySelector("svg") !== null).toBe(goesOn);
});

it("「ほか n」は、何手目の何件かを名前にする", () => {
    const onOpen = vi.fn();
    const v = render(<BookMoreRow label="ほか 16" name="13手目 ほか16" onOpen={onOpen} />);
    const row = v.getByRole("button", { name: "13手目 ほか16", expanded: false });
    expect(row.textContent).toBe("ほか 16");
    fireEvent.click(row);
    expect(onOpen).toHaveBeenCalledOnce();
});
