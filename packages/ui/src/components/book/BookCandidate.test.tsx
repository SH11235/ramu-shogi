import { createInitialPositionState } from "@shogi/app-core";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { type BookAhead, placeWhole } from "./BookAhead";
import {
    BookCandidateColumns,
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
    until: (n: number) => `${n}手目まで`,
    none: "ここまで",
    beyond: (n: number) => `${n}手目より先`,
    repetition: "千日手",
    merge: (n: number, move: string) => `${n}手目で\n${move} に合流`,
    open: (move: string, until: string) => `${move} の続き ${until}`,
    ply: (n: number) => `${n}手目`,
    move: (n: number, move: string) => `${n}手目 ${move}`,
    record: "棋譜の手",
    added: "足した手",
    revised: "替えた値",
    noValue: "値なし",
    outside: "定跡にない",
    read: (text: string) => `今の読み ${text}`,
    unread: "読んでいない",
    waiting: "読んでいます",
    mate: "詰み",
};
const SIZE = { width: 478, row: 52, line: 32, touch: false };
const props: BookCandidateRowProps = {
    size: SIZE,
    ply: 1,
    move: { usi: "7g7f", origin: "revised", value: -32000 },
    rank: 2,
    labels,
    position: createInitialPositionState(),
    onSelect: vi.fn(),
    onOpen: vi.fn(),
};
const ahead = (part: Partial<BookAhead> = {}): BookAhead => ({
    usi: "7g7f",
    end: "stop",
    count: 4,
    replies: ["3c3d", "2g2f", "8c8d"],
    ...part,
});

const rowOf = (v: ReturnType<typeof render>) =>
    v.container.querySelector<HTMLElement>("[data-book-candidate]") as HTMLElement;
/** 行の、続きと終わりの言葉の所。 */
const aheadOf = (v: ReturnType<typeof render>) => rowOf(v).nextElementSibling?.textContent ?? "";

it("届く前と後で行の高さと列を保ち、別の手の先は使わない", () => {
    const v = render(<BookCandidateRow {...props} next played />);
    const row = rowOf(v);
    const { height } = row.parentElement?.style ?? {};
    const layout = row.className;
    expect(row.textContent).toBe("27六歩替えた値-32000");
    v.rerender(<BookCandidateRow {...props} ahead={ahead()} next played />);
    expect([row.className, row.parentElement?.style.height]).toEqual([layout, height]);
    expect(aheadOf(v)).toBe("☖3四歩☗2六歩☖8四歩…5手目まで");
    expect(row.getAttribute("aria-label")).toBe(
        "7六歩, 2位, 評価値 -32000, 棋譜の手, 替えた値, 5手目まで",
    );
    fireEvent.click(row);
    expect(props.onSelect).toHaveBeenCalledWith("7g7f");
    const unscored = { ...props.move, usi: "2g2f", value: null };
    v.rerender(<BookCandidateRow {...props} move={unscored} ahead={ahead()} />);
    expect(row.getAttribute("aria-label")).toBe("2六歩, 値なし, 替えた値");
    expect(aheadOf(v)).toBe("");
});

it.each([
    [{ end: "repetition" }, "☖3四歩☗2六歩☖8四歩…千日手", true],
    [{ end: "limit", count: 60 }, "☖3四歩☗2六歩☖8四歩…61手目より先", true],
    [{ end: "stop", count: 9 }, "☖3四歩☗2六歩☖8四歩…10手目まで", true],
    // 続きが全部見えていれば、開く物は無い。
    [{ end: "stop", count: 1, replies: ["3c3d"] }, "☖3四歩2手目まで", false],
    [{ end: "stop", count: 0, replies: [] }, "ここまで", false],
    [{ end: "repetition", count: 0, replies: [] }, "千日手", false],
] as const)("%o は、続きの手と終わりの言葉を「%s」と書く", (part, text, opens) => {
    const v = render(<BookCandidateRow {...props} ahead={ahead(part)} />);
    expect(aheadOf(v)).toBe(text);
    expect(v.container.querySelector("[data-book-ahead]") !== null).toBe(opens);
});

it("上の手と合流するなら、その手の名前と手数を書き、続きも合流する手で止める", () => {
    const merge = { usi: "2g2f", ply: 3, count: 2 };
    const v = render(<BookCandidateRow {...props} ahead={ahead({ count: 20, merge })} />);
    expect(aheadOf(v)).toBe("☖3四歩☗2六歩3手目で ☗2六歩 に合流");
    expect(rowOf(v).getAttribute("aria-label")).toContain("3手目で ☗2六歩 に合流");
    // 狭い行では、2 段に分ける。
    const narrow = { ...SIZE, width: 270 };
    const far = ahead({ count: 20, merge: { ...merge, ply: 12, count: 11 } });
    v.rerender(<BookCandidateRow {...props} size={narrow} ahead={far} />);
    expect(
        [...v.container.querySelectorAll("[data-book-ahead] .block")].map(
            (line) => line.textContent,
        ),
    ).toEqual(["12手目で", "☗2六歩 に合流"]);
});

it("続きの手を押すとその手まで進み、「…」から右を押すと続きを開くだけにする", () => {
    const [onSelect, onOpen, onPreview] = [vi.fn(), vi.fn(), vi.fn()];
    const calls = { onSelect, onOpen, onPreview };
    const v = render(<BookCandidateRow {...props} {...calls} ahead={ahead()} />);
    stubHover();
    const reply = v.getByRole("button", { name: "3手目 ☗2六歩" });
    movePointer(reply);
    // 続きの手を見ても、盤には何も出さない。
    expect(onPreview).not.toHaveBeenCalled();
    fireEvent.click(reply);
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("7g7f", ["3c3d", "2g2f"]);
    const open = v.getByRole("button", { name: "7六歩 の続き 5手目まで", expanded: false });
    fireEvent.click(open, { detail: 1 });
    // 2 度続けて押しても、開いてすぐ畳まない。
    fireEvent.click(open, { detail: 2 });
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("7g7f");
    expect(onSelect).toHaveBeenCalledOnce();
});

it("行の中の続きの手には、開く続きが無いときだけ Tab で止まる", () => {
    const v = render(<BookCandidateRow {...props} ahead={ahead()} />);
    const stops = () =>
        [...v.container.querySelectorAll<HTMLElement>("[data-book-reply]")].map(
            ({ tabIndex }) => tabIndex,
        );
    expect(stops()).toEqual([-1, -1, -1]);
    const short = ahead({ count: 2, replies: ["3c3d", "2g2f"] });
    v.rerender(<BookCandidateRow {...props} ahead={short} />);
    expect(stops()).toEqual([0, 0]);
});

it("検討の間の狭い行では、列の名前の所に読みの深さを置くので、続きも列の名前も出さない", () => {
    const read = { score: { kind: "cp", value: 82 }, waits: false } as const;
    const names = { value: "定跡", ahead: "最善の続き" };
    const texts = (width: number, reads: boolean) => {
        const row = render(
            <BookCandidateRow
                {...props}
                size={{ ...SIZE, width }}
                ahead={ahead()}
                read={reads ? read : undefined}
            />,
        );
        const columns = render(
            <BookCandidateColumns {...names} width={width} read={reads ? "今の読み" : undefined}>
                深さ 14
            </BookCandidateColumns>,
        );
        const found = [aheadOf(row) !== "", columns.container.textContent?.includes("最善の続き")];
        cleanup();
        return found;
    };
    for (const width of [270, 365, 478]) expect(texts(width, false)).toEqual([true, true]);
    for (const width of [270, 365]) expect(texts(width, true)).toEqual([false, false]);
    expect(texts(478, true)).toEqual([true, true]);
});

it("スマホの行では、続きの手も開くボタンに含める", () => {
    const size = { width: 390, row: 42, line: 40, touch: true };
    const v = render(<BookCandidateRow {...props} size={size} ahead={ahead()} />);
    expect(v.container.querySelectorAll("[data-book-reply]")).toHaveLength(0);
    expect(v.getByRole("button", { name: /の続き/ }).textContent).toContain("☖3四歩");
});

it("開いた行の下に、続きの全部を手数と並べ、どの段も同じ側の手で始める", () => {
    const replies = ["3c3d", "2g2f", "8c8d", "2f2e", "8d8e"];
    const names = ["☖3四歩", "☗2六歩", "☖8四歩", "☗2五歩", "☖8五歩"];
    const narrow = { ...SIZE, width: 300 };
    const whole = placeWhole(replies, names, { ply: 1, ...narrow }, labels);
    expect(whole.per).toBe(4);
    expect(whole.height).toBeGreaterThan(2 * narrow.line);
    const onSelect = vi.fn();
    const v = render(
        <BookCandidateRow
            {...props}
            size={narrow}
            onSelect={onSelect}
            ahead={ahead({ count: 5 })}
            open
            whole={whole}
        />,
    );
    // 続きは下に全部あるので、行には終わりの言葉だけを残す。
    expect(aheadOf(v)).toBe("6手目まで");
    const below = v.container.querySelector(".grid");
    expect(below?.textContent).toBe("2手目☖3四歩☗2六歩☖8四歩☗2五歩6手目☖8五歩");
    fireEvent.click(v.getByRole("button", { name: "5手目 ☗2五歩" }));
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("7g7f", replies.slice(0, 4));
});

it("検討の間も、続きの手と終わりの言葉は定跡のものにし、読んだ値は定跡の値の横に、ボタンは行の右端に置く", () => {
    const read = { score: { kind: "cp", value: 82 }, waits: false } as const;
    const v = render(<BookCandidateRow {...props} ahead={ahead()} read={read} best />);
    const row = rowOf(v);
    expect(row.textContent).toBe("7六歩替えた値-32000+82");
    expect(aheadOf(v)).toBe("☖3四歩☗2六歩…5手目まで");
    expect(row.getAttribute("aria-label")).toBe(
        "7六歩, 評価値 -32000, 替えた値, 今の読み +82, 1位, 5手目まで",
    );
    const outside = { usi: "2g2f", value: null, origin: null };
    const mate = {
        score: { kind: "mate", winner: "sente", plies: 7 },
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

it("検討をしていない行にボタンがあっても、札を手の名前の下に書き、終わりの言葉を残す", () => {
    const action = <button type="button">取り消す</button>;
    const v = render(<BookCandidateRow {...props} ahead={ahead()} action={action} />);
    expect(rowOf(v).textContent).toBe("27六歩替えた値-32000");
    expect(aheadOf(v)).toContain("5手目まで");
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
    expect(row.textContent).toBe("2六歩棋譜の手定跡にない");
    expect(row.getAttribute("aria-label")).toBe("2六歩, 定跡にない, 棋譜の手");
});

it("検討で値がまだ無い手は、これから入るのか、読んでいないのかを分ける", () => {
    const read = { score: null, waits: true };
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
    const read = { score: { kind: "cp", value: -82 }, waits: false } as const;
    v.rerender(<BookCandidateRow {...props} position={position} rank={1} best read={read} />);
    expect(v.queryByText("1")).toBeNull();
    const arrow = () => v.container.querySelector("svg.size-5")?.classList;
    expect(arrow()).toContain("fill-wafuu-ai");
    const band = () => v.container.querySelector("[class~='bg-wafuu-ai/15']")?.textContent;
    expect(band()).toBe("7六歩替えた値-32000-82");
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
