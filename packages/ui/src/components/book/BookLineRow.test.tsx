import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { BookLineRow, type BookLineRowProps, BookLineStop } from "./BookLineRow";

afterEach(cleanup);
const props: BookLineRowProps = {
    ply: 12,
    name: "☖3二金",
    value: 44,
    more: 8,
    current: true,
    onSelect: vi.fn(),
    onMore: vi.fn(),
    labels: {
        move: (ply, name) => `${ply}手目 ${name}`,
        value: (text) => `評価値 ${text}`,
        more: "別の手",
        moreAt: (ply, n) => `${ply}手目 別の手${n}`,
        added: "足した手",
        noValue: "値なし",
    },
};

it("行と「別の手」を押し分ける", () => {
    const v = render(<BookLineRow {...props} />);
    const row = v.getByRole("button", { name: "12手目 ☖3二金 評価値 +44", current: "step" });
    expect(row.textContent).toBe("12☖3二金+44");
    fireEvent.click(row);
    expect(props.onSelect).toHaveBeenCalledOnce();
    expect(props.onMore).not.toHaveBeenCalled();
    const more = v.getByRole("button", { name: "12手目 別の手8" });
    // 数を並べて見せると、手数と読み違える。
    expect(more.textContent).toBe("別の手");
    fireEvent.click(more);
    expect(props.onMore).toHaveBeenCalledOnce();
    expect(props.onSelect).toHaveBeenCalledOnce();
});

it("「別の手」は、いまの行のほかでは、載せたときと選んだときだけ見せる", () => {
    const v = render(<BookLineRow {...props} />);
    const more = v.getByRole("button", { name: "12手目 別の手8" });
    expect(more.classList).not.toContain("invisible");
    v.rerender(<BookLineRow {...props} current={false} />);
    expect(more.classList).toContain("invisible");
    v.rerender(<BookLineRow {...props} more={0} />);
    expect(v.getAllByRole("button")).toHaveLength(1);
});

it("値の代わりの言葉は値の所に、足した手の印は手の名前のすぐ後に書く", () => {
    const v = render(<BookLineRow {...props} value={undefined} note="定跡にない" />);
    expect(v.getByRole("button", { name: "12手目 ☖3二金 定跡にない" }).textContent).toBe(
        "12☖3二金定跡にない",
    );
    v.rerender(<BookLineRow {...props} added />);
    expect(v.getByRole("button", { name: /^12手目 ☖/ }).textContent).toBe("12☖3二金足した手+44");
});

it("続けて定跡に無い手では、言葉を線にして、読み上げにだけ残す", () => {
    const outside = { ...props, value: undefined, note: "定跡にない" };
    const v = render(<BookLineRow {...outside} repeats />);
    const row = v.getByRole("button", { name: "12手目 ☖3二金 定跡にない" });
    expect(row.querySelector(".sr-only")?.textContent).toBe("定跡にない");
    expect(row.textContent).toContain("—");
});

it("棋譜を止めた所は、手とわけを書いた、押せない箱にする", () => {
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

it("長い手の名前だけ、値の言葉があっても切れないように、小さい字にする", () => {
    const v = render(<BookLineRow {...props} name="☗3三桂成" />);
    expect(v.getByText("☗3三桂成").className).toBe("");
    v.rerender(<BookLineRow {...props} name="☗3三桂不成" />);
    expect(v.getByText("☗3三桂不成").className).toContain("text-xs");
});
