import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { BookLineRow, type BookLineRowProps, BookLineStop } from "./BookLineRow";

afterEach(cleanup);
const props: BookLineRowProps = {
    ply: 12,
    name: "☖3二金",
    value: 44,
    rank: 3,
    more: 8,
    current: true,
    onSelect: vi.fn(),
    onMore: vi.fn(),
    labels: {
        move: (ply, rank, name) => `${ply}手目 ${rank === null ? "" : `${rank}位 `}${name}`,
        value: (text) => `評価値 ${text}`,
        rank: (n) => `${n}位`,
        more: (n) => `ほか ${n}`,
        moreAt: (ply, n) => `${ply}手目 ほか${n}`,
        added: "足した手",
        noValue: "値なし",
    },
};

it("行と「ほか n」を押し分ける", () => {
    const v = render(<BookLineRow {...props} />);
    const row = v.getByRole("button", { name: "12手目 3位 ☖3二金 評価値 +44", current: "step" });
    expect(row.textContent).toBe("12☖3二金3位+44");
    fireEvent.click(row);
    expect(props.onSelect).toHaveBeenCalledOnce();
    expect(props.onMore).not.toHaveBeenCalled();
    fireEvent.click(v.getByRole("button", { name: "12手目 ほか8" }));
    expect(props.onMore).toHaveBeenCalledOnce();
    expect(props.onSelect).toHaveBeenCalledOnce();
});

it("「ほか n」は、いまの行のほかでは、載せたときと選んだときだけ見せる", () => {
    const v = render(<BookLineRow {...props} />);
    const more = v.getByRole("button", { name: "12手目 ほか8" });
    expect(more.classList).not.toContain("invisible");
    v.rerender(<BookLineRow {...props} current={false} />);
    expect(more.classList).toContain("invisible");
    v.rerender(<BookLineRow {...props} more={0} />);
    expect(v.getAllByRole("button")).toHaveLength(1);
});

it("値の代わりの言葉は値の所に、足した手の印は順位の所に書く", () => {
    const v = render(
        <BookLineRow {...props} rank={undefined} value={undefined} note="定跡にない" />,
    );
    expect(v.getByRole("button", { name: "12手目 ☖3二金 定跡にない" }).textContent).toBe(
        "12☖3二金定跡にない",
    );
    v.rerender(<BookLineRow {...props} added />);
    expect(v.getByRole("button", { name: /^12手目 ☖/ }).textContent).toBe("12☖3二金足した手+44");
});

it("盤に進められない手は、押せない行にする", () => {
    const v = render(<BookLineStop ply={15} name="☗4八飛" note="反則" />);
    expect(v.container.textContent).toBe("15☗4八飛反則");
    expect(v.queryByRole("button")).toBeNull();
});

it("マウスで押しても、続けて押すキーを手送りから取らないように、フォーカスを移さない", () => {
    const v = render(<BookLineRow {...props} />);
    for (const button of v.getAllByRole("button")) {
        expect(fireEvent.mouseDown(button)).toBe(false);
    }
});
