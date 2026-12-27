import { createInitialPositionState } from "@shogi/app-core";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
    type BookAhead,
    BookCandidateRow,
    type BookCandidateRowProps,
    BookMoreRow,
} from "./BookCandidate";
import { movePointer, stubHover } from "./look-test-support";

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});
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
    outside: "定跡にない",
    read: (text: string) => `今の読み ${text}`,
    mate: "詰み",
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

it("検討の間は、続きの代わりに読んだ値と読み筋を並べ、行の右端にボタンを置く", () => {
    const read = { score: { kind: "cp", value: 82 }, pv: ["3c3d"], past: null } as const;
    const v = render(<BookCandidateRow {...props} ahead={ahead()} read={read} best word="互角" />);
    const row = v.getByRole("button");
    expect(row.textContent).toBe("27六歩-32000+82値を更新☖3四歩");
    expect(row.getAttribute("aria-label")).toBe(
        "7六歩, 2位, 評価値 -32000, 値を更新, 今の読み +82, 1位",
    );
    const outside = { usi: "2g2f", value: null, origin: null };
    const mate = {
        score: { kind: "mate", winner: "sente", plies: 7 },
        pv: [],
        past: null,
    } as const;
    v.rerender(
        <BookCandidateRow
            {...props}
            move={outside}
            rank={null}
            read={mate}
            action={<button type="button">足す</button>}
        />,
    );
    expect(row.getAttribute("aria-label")).toBe("2六歩, 定跡にない, 今の読み 詰み7");
    expect(row.contains(v.getByRole("button", { name: "足す" }))).toBe(false);
});

it("定跡に無い棋譜の手は、順位と値の代わりに、言葉で書く", () => {
    const outside = { usi: "2g2f", value: null, origin: null };
    const v = render(<BookCandidateRow {...props} move={outside} rank={null} played />);
    const row = v.getByRole("button");
    expect(row.textContent).toBe("–2六歩定跡にない棋譜");
    expect(row.getAttribute("aria-label")).toBe("2六歩, 定跡にない, 棋譜");
});

it("上位から外れた手の値は色を外し、読み筋の代わりに、それを読んだ深さを書く", () => {
    const score = { kind: "cp", value: 82 } as const;
    const read = { score, pv: ["3c3d"], past: "深さ 10" };
    const v = render(<BookCandidateRow {...props} read={read} />);
    const row = v.getByRole("button");
    expect(row.textContent).toBe("27六歩-32000+82深さ 10値を更新");
    expect(row.getAttribute("aria-label")).toContain("今の読み +82, 深さ 10");
    expect(v.getByText("+82").className).toContain("text-wafuu-sumi-light");
});

it("行を見ていると知らせるのは、マウスが実際に動いたときだけにする", () => {
    const onPreview = vi.fn();
    const v = render(<BookCandidateRow {...props} onPreview={onPreview} />);
    const row = v.getByRole("button");
    stubHover();
    // 局面が替わって、行がマウスの下に来ただけ。
    movePointer(row, 0);
    movePointer(row, 1, "touch");
    stubHover(false);
    movePointer(row);
    expect(onPreview).not.toHaveBeenCalled();
    stubHover();
    movePointer(row);
    expect(onPreview).toHaveBeenCalledExactlyOnceWith("7g7f");
    fireEvent.pointerLeave(row, { pointerType: "mouse" });
    expect(onPreview).toHaveBeenLastCalledWith(null);
});

it("「ほか n」は、何手目の何件かを名前にする", () => {
    const onOpen = vi.fn();
    const v = render(<BookMoreRow label="ほか 16" name="13手目 ほか16" onOpen={onOpen} />);
    const row = v.getByRole("button", { name: "13手目 ほか16", expanded: false });
    expect(row.textContent).toBe("ほか 16");
    fireEvent.click(row);
    expect(onOpen).toHaveBeenCalledOnce();
});
