import { createInitialPositionState, parseStudySfen } from "@shogi/app-core";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { type BookAhead, placeAhead, placeWhole } from "./BookAhead";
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
    none: "ここまで",
    repetition: "千日手",
    same: (move: string) => `ここから先は ${move} の続きと同じ`,
    open: (move: string) => `${move} の続き`,
    ply: (n: number) => `${n}手目`,
    move: (n: number, move: string) => `${n}手目 ${move}`,
    record: "棋譜の手",
    added: "足した手",
    revised: "替えた値",
    noValue: "値なし",
    outside: "定跡にない",
    returns: "定跡の局面",
    read: (text: string) => `今の読み ${text}`,
    unread: "読んでいない",
    waiting: "読んでいます",
    mate: "詰み",
};
const SIZE = { width: 478, row: 52, line: 32 };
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
const LINE = ["3c3d", "2g2f", "8c8d", "2f2e", "8d8e", "6i7h"];
const ahead = (part: Partial<BookAhead> = {}): BookAhead => ({
    usi: "7g7f",
    end: "stop",
    replies: LINE,
    ...part,
});

const rowOf = (v: ReturnType<typeof render>) =>
    v.container.querySelector<HTMLElement>("[data-book-candidate]") as HTMLElement;
/** 行の続きの所。 */
const aheadOf = (v: ReturnType<typeof render>) => rowOf(v).nextElementSibling?.textContent ?? "";

it("届く前と後で行の高さと列を保ち、別の手の先は使わない", () => {
    const v = render(<BookCandidateRow {...props} next played />);
    const row = rowOf(v);
    const { height } = row.parentElement?.style ?? {};
    const layout = row.className;
    expect(row.textContent).toBe("27六歩替えた値-32000");
    v.rerender(<BookCandidateRow {...props} ahead={ahead()} next played />);
    expect([row.className, row.parentElement?.style.height]).toEqual([layout, height]);
    expect(aheadOf(v)).toBe("☖3四歩☗2六歩☖8四歩☗2五歩…");
    expect(row.getAttribute("aria-label")).toBe("7六歩, 2位, 評価値 -32000, 棋譜の手, 替えた値");
    fireEvent.click(row);
    expect(props.onSelect).toHaveBeenCalledWith("7g7f");
    const unscored = { ...props.move, usi: "2g2f", value: null };
    v.rerender(<BookCandidateRow {...props} move={unscored} ahead={ahead()} />);
    expect(row.getAttribute("aria-label")).toBe("2六歩, 2位, 値なし, 替えた値");
    expect(aheadOf(v)).toBe("");
});

it.each([
    [{ end: "repetition" }, 478, "☖3四歩☗2六歩☖8四歩…千日手", true],
    // 数えるのをやめた先にも、まだ続く。
    [{ end: "limit" }, 478, "☖3四歩☗2六歩☖8四歩☗2五歩…", true],
    [{ end: "limit", replies: ["3c3d"] }, 478, "☖3四歩…", true],
    [{ replies: ["3c3d", "2g2f", "8c8d"] }, 478, "☖3四歩☗2六歩☖8四歩", true],
    [{}, 270, "☖3四歩…", true],
    [{ end: "repetition" }, 270, "☖3四歩…", true],
    [{ end: "repetition", replies: ["3c3d"] }, 250, "☖3四歩…", true],
    // 開いても、同じ手がもう 1 つ出るだけになる。
    [{ replies: ["3c3d"] }, 478, "☖3四歩", false],
    [{ end: "repetition", replies: ["3c3d"] }, 478, "☖3四歩千日手", false],
    [{ replies: [] }, 478, "ここまで", false],
    [{ end: "repetition", replies: [] }, 478, "千日手", false],
] as const)("%o は、幅 %i の行で「%s」と書き、続きを開けるのは %s", (part, width, text, opens) => {
    const size = { ...SIZE, width };
    const v = render(<BookCandidateRow {...props} size={size} ahead={ahead(part)} />);
    expect(aheadOf(v)).toBe(text);
    expect(v.container.querySelector("[data-book-ahead]") !== null).toBe(opens);
});

it("続きが 1 手だけでも、右端のボタンに押されて何も書けなければ、開ける", () => {
    const v = render(
        <BookCandidateRow
            {...props}
            size={{ ...SIZE, width: 460 }}
            ahead={ahead({ replies: ["3c3d"] })}
            read={{ score: null, waits: true }}
            action={{ width: 150, node: null }}
        />,
    );
    expect(aheadOf(v)).toBe("");
    expect(v.container.querySelector("[data-book-ahead]")).not.toBeNull();
});

it("続きが 1 手だけでも、その先が別の手の続きと同じだと伝える行は、開ける", () => {
    const merge = { usi: "2g2f", count: 3 };
    const one = ahead({ replies: ["3c3d"], merge });
    const v = render(<BookCandidateRow {...props} ahead={one} />);
    expect(v.container.querySelector("[data-book-ahead]")).not.toBeNull();
});

it.each([
    ["5三角不成", "4k4/9/9/4B4/9/9/9/9/4K4 b -", "5d5c", 270, false],
    // いちばん小さい字でも重なる。
    ["5三銀右不成", "4k4/9/9/3S1S3/9/9/9/9/4K4 b -", "4d5c", 270, true],
    ["5三銀右不成", "4k4/9/9/3S1S3/9/9/9/9/4K4 b -", "4d5c", 340, false],
] as const)(
    "%s (%s の %s) は、幅 %i で、評価値から右をずらす: %s",
    (name, sfen, usi, width, pushes) => {
        const v = render(
            <BookCandidateRow
                {...props}
                position={parseStudySfen(sfen)}
                size={{ ...SIZE, width }}
                move={{ usi, origin: "book", value: -1095 }}
            />,
        );
        v.getByText(name);
        const column = v.getByText("-1095").closest<HTMLElement>(".justify-end");
        expect(Boolean(column?.style.marginInlineStart)).toBe(pushes);
    },
);

it("評価値から右をずらした分だけ、続きの手を減らす", () => {
    const position = parseStudySfen("4k4/9/9/3S1S3/9/9/9/9/4K4 b -");
    const next = ahead({ usi: "4d5c", replies: ["5a4a", "5i5h", "4a3a"] });
    const textAt = (value: number) => {
        const move = { usi: "4d5c", origin: "book" as const, value };
        const size = { ...SIZE, width: 288 };
        const text = aheadOf(
            render(<BookCandidateRow {...props} {...{ position, size, move }} ahead={next} />),
        );
        cleanup();
        return text;
    };
    expect([textAt(9), textAt(-1095)]).toEqual(["☖4一玉☗5八玉…", "☖4一玉…"]);
});

it("続きが 1 手だけの行も、開いているうちは畳める", () => {
    const one = ahead({ replies: ["3c3d"] });
    const v = render(<BookCandidateRow {...props} ahead={one} open />);
    expect(v.container.querySelector("[data-book-ahead]")).not.toBeNull();
});

it.each([
    // 手の名前と評価値の字の大きさ。左へはみ出した値が、名前に重ならない。
    ["2g2f", "2六歩", 1234, 270, "text-base", "text-base"],
    ["8h3c+", "3三角成", 44, 270, "text-sm", "text-base"],
    ["8h3c+", "3三角成", 1234, 270, "text-sm", "text-sm"],
    ["8h3c", "3三角不成", 123, 270, "text-xs", "text-base"],
    ["8h3c", "3三角不成", -1095, 270, "text-xs", "text-xs"],
    ["8h3c", "3三角不成", -1095, 340, "text-sm", "text-base"],
] as const)(
    "%s (%s) %i は、幅 %i で %s と %s の字にする",
    (usi, name, value, width, named, scored) => {
        const v = render(
            <BookCandidateRow
                {...props}
                size={{ ...SIZE, width }}
                move={{ usi, origin: "book", value }}
            />,
        );
        const sizeOf = (text: string) =>
            v.getByText(text).closest(".text-base, .text-sm, .text-xs")?.className ?? "";
        expect([sizeOf(name), sizeOf(`${value > 0 ? "+" : ""}${value}`)]).toEqual([
            expect.stringContaining(named),
            expect.stringContaining(scored),
        ]);
    },
);

it("続きは頭から入るだけ並べ、入りきらなければ、終わりの言葉より 1 手目を先に残し、1 手も入らなければ点だけにする", () => {
    const names = LINE.map(() => "☗7六歩");
    const one = 54;
    expect(placeAhead(names, { room: 6 * one })).toEqual({
        ...{ count: 6, dots: false, closes: false },
    });
    expect(placeAhead(names, { room: 2.5 * one })).toEqual({
        ...{ count: 2, dots: true, closes: false },
    });
    expect(placeAhead(names, { room: 2.5 * one, ending: "千日手" })).toEqual({
        ...{ count: 1, dots: true, closes: true },
    });
    expect(placeAhead(names, { room: 1.5 * one, ending: "千日手" })).toEqual({
        ...{ count: 1, dots: true, closes: false },
    });
    expect(placeAhead(names, { room: one / 2 })).toEqual({
        ...{ count: 0, dots: true, closes: false },
    });
    expect(placeAhead(names, { room: one / 6 })).toEqual({
        ...{ count: 0, dots: false, closes: false },
    });
});

it("行はどこを押しても 1 手進み、右端のボタンだけが続きを開く", () => {
    const [onSelect, onOpen] = [vi.fn(), vi.fn()];
    const v = render(<BookCandidateRow {...props} {...{ onSelect, onOpen }} ahead={ahead()} />);
    expect(v.getAllByRole("button")).toHaveLength(2);
    fireEvent.click(rowOf(v));
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("7g7f");
    const open = v.getByRole("button", { name: "7六歩 の続き", expanded: false });
    fireEvent.click(open, { detail: 1 });
    // 2 度続けて押しても、開いてすぐ畳まない。
    fireEvent.click(open, { detail: 2 });
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("7g7f");
    expect(onSelect).toHaveBeenCalledOnce();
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
                {() => "深さ 14"}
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

it.each([
    [248, "定跡の続き", 56],
    [299, "定跡の続き", 107],
    [300, "定跡の続き", 66],
    [459, "定跡の続き", 225],
    // この幅からは、続きの列の名前も並ぶ。
    [460, undefined, 208],
    [460, "定跡の続き", 132],
    [460, "Book line", 134.76],
])(
    "検討の間、幅 %i で続きの列の名前が %s なら、右の空き %d に置くものを決めさせる",
    (width, ahead, room) => {
        const given = vi.fn(() => null);
        render(
            <BookCandidateColumns width={width} value="定跡" read="今の読み" ahead={ahead}>
                {given}
            </BookCandidateColumns>,
        );
        expect(given).toHaveBeenLastCalledWith(expect.closeTo(room));
    },
);

it("開いた行の下に、続きの全部を手数と並べ、どの段も同じ側の手で始める", () => {
    const replies = LINE.slice(0, 5);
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
            ahead={ahead({ replies })}
            open
            whole={whole}
        />,
    );
    // 続きは下に全部あるので、行の中には出さない。
    expect(aheadOf(v)).toBe("");
    const below = v.container.querySelector("[data-book-whole]");
    expect(below?.textContent).toBe("2手目☖3四歩☗2六歩☖8四歩☗2五歩6手目☖8五歩");
    fireEvent.click(v.getByRole("button", { name: "5手目 ☗2五歩" }));
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("7g7f", replies.slice(0, 4));
});

it("上に並ぶ手と同じ続きになる所と、千日手は、開いた続きの中に書く", () => {
    const names = ["a", "b", "c", "d", "e"];
    const same = { count: 3, text: "ここから先は ☗2六歩 の続きと同じ" };
    const at = { ply: 1, width: 300, line: 32 };
    const { lines, height } = placeWhole(names, names, { ...at, same, ending: "千日手" }, labels);
    expect(lines).toEqual([
        { from: 0, to: 3, skip: 0 },
        { text: same.text },
        // 後手の手から続くので、同じ側の手が縦にそろうように、頭を 1 つ空ける。
        { from: 3, to: 5, skip: 1 },
        { text: "千日手" },
    ]);
    expect(height).toBeGreaterThan(4 * at.line);
    const merged = placeWhole(names, names, { ...at, same: { ...same, count: 0 } }, labels);
    expect(merged.lines[0]).toEqual({ text: same.text });
});

it("検討の間も、続きの手は定跡のものにし、読んだ値は定跡の値の横に、ボタンは行の右端に置く", () => {
    const read = { score: { kind: "cp", value: 82 }, waits: false } as const;
    const v = render(<BookCandidateRow {...props} ahead={ahead()} read={read} best />);
    const row = rowOf(v);
    expect(row.textContent).toBe("7六歩替えた値-32000+82");
    expect(aheadOf(v)).toBe("☖3四歩☗2六歩☖8四歩…");
    expect(row.getAttribute("aria-label")).toBe(
        "7六歩, 評価値 -32000, 替えた値, 今の読み +82, 1位",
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
            action={{ node: <button type="button">足す</button>, width: 104 }}
        />,
    );
    expect(row.getAttribute("aria-label")).toBe("2六歩, 定跡にない, 今の読み 詰み7");
    expect(row.contains(v.getByRole("button", { name: "足す" }))).toBe(false);
});

it("検討をしていない行にボタンがあっても、札を手の名前の下に書き、続きは入る分だけ残す", () => {
    const action = { node: <button type="button">取り消す</button>, width: 104 };
    const v = render(<BookCandidateRow {...props} ahead={ahead()} action={action} />);
    expect(rowOf(v).textContent).toBe("27六歩替えた値-32000");
    expect(aheadOf(v)).toContain("☖3四歩");
    const stops = ahead({ replies: [] });
    v.rerender(<BookCandidateRow {...props} ahead={stops} action={action} />);
    expect(aheadOf(v)).toBe("ここまで");
    const size = { ...SIZE, width: 365 };
    v.rerender(<BookCandidateRow {...props} size={size} ahead={stops} action={action} />);
    expect(aheadOf(v)).toBe("");
});

it("定跡に無い局面で、指すと定跡の局面に戻る手には、その局面の値を出し、足した手とは書き分ける", () => {
    const move = { usi: "2g2f", value: 35, origin: null };
    const v = render(<BookCandidateRow {...props} move={move} rank={null} />);
    const row = v.getByRole("button");
    expect(row.textContent).toBe("2六歩定跡の局面+35");
    expect(row.getAttribute("aria-label")).toBe("2六歩, 定跡の局面, 評価値 +35");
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

it("盤と同じ印を、最善は矢印、棋譜の手は枠で付け、検討の間は順位を消して値まで色を敷く", () => {
    const position = { ...props.position, turn: "gote" } as const;
    const v = render(<BookCandidateRow {...props} position={position} rank={1} best />);
    const arrow = () => v.container.querySelector("svg.size-4")?.classList;
    const frame = () => v.container.querySelector("span.size-4")?.classList;
    expect(arrow()).toContain("fill-wafuu-ai");
    expect(rowOf(v).textContent).toMatch(/^1/);
    const read = { score: { kind: "cp", value: -82 }, waits: false } as const;
    v.rerender(<BookCandidateRow {...props} position={position} rank={1} best read={read} />);
    expect(v.queryByText("1")).toBeNull();
    expect(arrow()).toContain("fill-wafuu-ai");
    const band = () => v.container.querySelector("[class~='bg-wafuu-ai/15']")?.textContent;
    expect(band()).toBe("7六歩替えた値-32000-82");
    v.rerender(<BookCandidateRow {...props} position={position} rank={1} read={read} />);
    expect(band()).toBeUndefined();
    expect(arrow()).toBeUndefined();
    v.rerender(<BookCandidateRow {...props} position={position} rank={1} read={read} played />);
    expect(arrow()).toBeUndefined();
    expect(frame()).toContain("ring-wafuu-ai");
    v.rerender(<BookCandidateRow {...props} position={position} rank={1} played best />);
    expect(arrow()).toContain("fill-wafuu-ai");
    expect(frame()).toBeUndefined();
});

it("棋譜で指した手には、棋譜の手だと書く。手送りで進むだけの手には書かない", () => {
    const move = { ...props.move, origin: "book" } as const;
    const v = render(<BookCandidateRow {...props} move={move} played />);
    expect(rowOf(v).textContent).toBe("27六歩棋譜の手-32000");
    expect(rowOf(v).getAttribute("aria-label")).toContain("棋譜の手");
    v.rerender(<BookCandidateRow {...props} move={move} next />);
    expect(rowOf(v).textContent).toBe("27六歩-32000");
});

it("同じ 1 位の手は、矢印を引かない方も同じ太さにする", () => {
    const v = render(<BookCandidateRow {...props} rank={1} />);
    const bold = () => v.container.querySelector(".font-semibold") !== null;
    expect(bold()).toBe(true);
    v.rerender(<BookCandidateRow {...props} rank={2} />);
    expect(bold()).toBe(false);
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
