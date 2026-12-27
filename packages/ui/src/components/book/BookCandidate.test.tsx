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
    limit: "60手以上続く",
    repetition: "千日手",
    short: {
        count: (n: number) => `${n}手`,
        none: "ここまで",
        limit: "60手以上",
        repetition: "千日手",
    },
    record: "棋譜",
    added: "足した手",
    revised: "値を更新",
    noValue: "値なし",
    outside: "定跡にない",
    read: (text: string) => `今の読み ${text}`,
    unread: "読んでいない",
    waiting: "読んでいます",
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
    // 幅が足りないときの短い形も、同じ所に重ねてある。
    expect(row.textContent).toContain("☖3四歩☗2六歩☖8四歩…☖3四歩4手");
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
    [{ end: "repetition" }, "☖3四歩千日手"],
    [{ end: "limit", count: 60 }, "☖3四歩60手以上"],
    [{ end: "stop", count: 9 }, "☖3四歩9手"],
    [{ end: "stop", count: 1 }, "☖3四歩1手"],
    [{ end: "stop", count: 0, replies: [] }, "ここまで"],
    [{ end: "repetition", count: 0, replies: [] }, "千日手"],
] as const)("%o は、応手と、行の右に続く長さで「%s」と書き、押せば進むと示す", (part, text) => {
    const one = ahead({ replies: ["3c3d"], ...part });
    const v = render(<BookCandidateRow {...props} ahead={one} />);
    const row = v.getByRole("button");
    expect(row.textContent).toBe(`27六歩-32000値を更新${text}`);
    // 定跡がここまでの手には、先があるように見せない。
    expect(row.querySelector("svg")?.classList.contains("invisible")).toBe(text === "ここまで");
});

it("検討の間は、エンジンの読み筋と、行の右端の定跡の長さを並べる", () => {
    const read = { score: { kind: "cp", value: 82 }, pv: ["8c8d"], waits: false } as const;
    const v = render(<BookCandidateRow {...props} ahead={ahead()} read={read} />);
    const row = v.getByRole("button");
    expect(row.textContent).toBe("7六歩値を更新-32000+82☖8四歩4手");
    expect(row.querySelector("svg")).not.toBeNull();
});

it("検討の間は、読んだ値と読み筋を並べ、札を手の名前の下に、ボタンを行の右端に置く", () => {
    const read = { score: { kind: "cp", value: 82 }, pv: ["3c3d"], waits: false } as const;
    const v = render(<BookCandidateRow {...props} ahead={ahead()} read={read} best />);
    const row = v.getByRole("button");
    expect(row.textContent).toBe("7六歩値を更新-32000+82☖3四歩4手");
    expect(row.getAttribute("aria-label")).toBe(
        "7六歩, 評価値 -32000, 値を更新, 今の読み +82, 1位, 4手続く",
    );
    const outside = { usi: "2g2f", value: null, origin: null };
    const mate = {
        score: { kind: "mate", winner: "sente", plies: 7 },
        pv: [],
        waits: false,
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

it("検討をしていない行にボタンがあっても、札を手の名前の下に書き、長さを残す", () => {
    const action = <button type="button">取り消す</button>;
    const v = render(<BookCandidateRow {...props} ahead={ahead()} action={action} />);
    const [row] = v.getAllByRole("button");
    expect(row.textContent).toBe("27六歩値を更新-32000☖3四歩☗2六歩☖8四歩…☖3四歩4手");
    expect(row.querySelector("svg")).toBeNull();
});

it("いま替わった定跡の値だけを光らせる", () => {
    const v = render(<BookCandidateRow {...props} changed />);
    const flashed = () => v.container.querySelector("[class*='value-changed']")?.textContent;
    expect(flashed()).toBe("-32000");
    v.rerender(<BookCandidateRow {...props} />);
    expect(flashed()).toBeUndefined();
});

it("定跡に無い棋譜の手は、順位と値の代わりに、言葉で書く", () => {
    const outside = { usi: "2g2f", value: null, origin: null };
    const v = render(<BookCandidateRow {...props} move={outside} rank={null} played />);
    const row = v.getByRole("button");
    expect(row.textContent).toBe("2六歩定跡にない棋譜");
    expect(row.getAttribute("aria-label")).toBe("2六歩, 定跡にない, 棋譜");
});

it("検討で値がまだ無い手は、これから入るのか、読んでいないのかを分ける", () => {
    const read = { score: null, pv: [], waits: true };
    const v = render(<BookCandidateRow {...props} read={read} />);
    const row = v.getByRole("button");
    expect(row.textContent).toContain("読んでいます");
    v.rerender(<BookCandidateRow {...props} read={{ ...read, waits: false }} />);
    expect(row.textContent).toContain("読んでいない");
});

it("矢印と同じ色で塗るのは、定跡の最善では順位の丸、検討の間は順位を出さずに矢印の印と、手の名前から今の読みの値までの帯にする", () => {
    const position = { ...props.position, turn: "gote" } as const;
    const v = render(<BookCandidateRow {...props} position={position} rank={1} best />);
    expect(v.getByText("1").classList).toContain("bg-wafuu-ai");
    const read = { score: { kind: "cp", value: -82 }, pv: [], waits: false } as const;
    v.rerender(<BookCandidateRow {...props} position={position} rank={1} best read={read} />);
    expect(v.queryByText("1")).toBeNull();
    const arrow = () => v.container.querySelector("svg.size-5")?.classList;
    expect(arrow()).toContain("fill-wafuu-ai");
    const band = () => v.container.querySelector("[class~='bg-wafuu-ai/15']")?.textContent;
    expect(band()).toBe("7六歩値を更新-32000-82");
    v.rerender(<BookCandidateRow {...props} position={position} rank={1} read={read} />);
    expect(band()).toBeUndefined();
    expect(arrow()).toBeUndefined();
    // 棋譜の手は、盤の矢印と同じく中を抜く。
    v.rerender(<BookCandidateRow {...props} position={position} rank={1} read={read} played />);
    expect(arrow()).toContain("fill-none");
});

it("棋譜で指した手は順位の所に輪を付け、最善の塗りと重ねない", () => {
    const v = render(<BookCandidateRow {...props} played />);
    expect(v.getByText("2").classList).toContain("border-wafuu-shu");
    v.rerender(<BookCandidateRow {...props} played best />);
    expect(v.getByText("2").classList).toContain("bg-wafuu-shu");
    expect(v.getByText("2").classList).not.toContain("border-wafuu-shu");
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

it("「ほか n」は、何手目の何件かを名前にし、開いてあるかを伝える", () => {
    const onPress = vi.fn();
    const more = { label: "ほか 16", name: "13手目 ほか16", onPress };
    const v = render(<BookMoreRow {...more} />);
    const row = v.getByRole("button", { name: "13手目 ほか16", expanded: false });
    expect(row.textContent).toBe("ほか 16");
    fireEvent.click(row);
    expect(onPress).toHaveBeenCalledOnce();
    v.rerender(<BookMoreRow {...more} open />);
    expect(row.getAttribute("aria-expanded")).toBe("true");
});
