import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { rem } from "../layout";
import { VirtualRows } from "./VirtualRows";

const rows = Array.from({ length: 424 }, (_, i) => ({
    key: `row${i}`,
    height: 40,
    node: () => <button type="button">{i}</button>,
}));
afterEach(() => {
    document.documentElement.style.fontSize = "";
});
const shown = { rows, height: 200, anchor: "a", contain: true };

it("見える分だけ描き、見えている行を知らせる", () => {
    const onVisible = vi.fn();
    render(<VirtualRows {...shown} top={0} onVisible={onVisible} />);
    expect(screen.getAllByRole("listitem").length).toBeLessThan(15);
    expect(onVisible.mock.lastCall?.[0]).toEqual(["row0", "row1", "row2", "row3", "row4", "row5"]);

    const scroller = screen.getByRole("list").parentElement as HTMLElement;
    scroller.scrollTop = 4000;
    fireEvent.scroll(scroller);
    expect(onVisible.mock.lastCall?.[0]).toContain("row100");
    expect(screen.getByRole("list").style.height).toBe(rem(424 * 40));
});

it("高さを渡さなければ、全部の行を並べて、外の欄に送らせる", () => {
    render(<VirtualRows {...shown} rows={rows.slice(0, 30)} height={undefined} top={0} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(30);
    const box = screen.getByRole("list").parentElement as HTMLElement;
    expect(box.className).not.toContain("overflow-y-auto");
});

it("位置が替わると合わせ直す", () => {
    const { rerender } = render(<VirtualRows {...shown} top={400} />);
    const scroller = screen.getByRole("list").parentElement as HTMLElement;
    expect(scroller.scrollTop).toBe(400);
    rerender(<VirtualRows {...shown} top={440} anchor="b" />);
    expect(scroller.scrollTop).toBe(440);
});

it("残したい所が見えている間は送らず、見えなくなったら合わせ直す", () => {
    const at = (row: number) => ({
        top: Math.max(0, row - 2) * 40,
        anchor: `${row}`,
        keeps: { top: row * 40, height: 40 },
    });
    const { rerender } = render(<VirtualRows {...shown} {...at(10)} />);
    const scroller = screen.getByRole("list").parentElement as HTMLElement;
    expect(scroller.scrollTop).toBe(320);
    rerender(<VirtualRows {...shown} {...at(12)} />);
    expect(scroller.scrollTop).toBe(320);
    rerender(<VirtualRows {...shown} {...at(13)} />);
    expect(scroller.scrollTop).toBe(440);
});

it("行が足りずに合わせきれなかったときは、行が増えたところで合わせ直す", () => {
    const { rerender } = render(<VirtualRows {...shown} rows={rows.slice(0, 8)} top={160} />);
    const scroller = screen.getByRole("list").parentElement as HTMLElement;
    expect(scroller.scrollTop).toBe(120);
    rerender(<VirtualRows {...shown} rows={rows.slice(0, 9)} top={160} />);
    expect(scroller.scrollTop).toBe(160);
});

it("端まで送ると行の途中が上端に来る高さでは、次の行の上端まで送れるだけ下を空ける", () => {
    const { rerender } = render(<VirtualRows {...shown} height={210} top={9999} />);
    const list = screen.getByRole("list");
    const last = Number.parseFloat(list.style.height) * 16 - 210;
    expect(last % 40).toBe(0);
    expect(last).toBeGreaterThanOrEqual(424 * 40 - 210);
    expect(last).toBeLessThan(424 * 40 - 210 + 40);
    rerender(<VirtualRows {...shown} rows={rows.slice(0, 3)} height={210} top={0} />);
    expect(list.style.height).toBe(rem(120));
});

it("ブラウザの文字を大きくしていても、行の高さと送る量がそろう", () => {
    document.documentElement.style.fontSize = "24px";
    const onVisible = vi.fn();
    render(<VirtualRows {...shown} top={400} onVisible={onVisible} />);
    const scroller = screen.getByRole("list").parentElement as HTMLElement;
    expect(screen.getAllByRole("listitem")[0].style.height).toBe("2.5rem");
    expect(scroller.scrollTop).toBe(600);
    scroller.scrollTop = 6000;
    fireEvent.scroll(scroller);
    expect(onVisible.mock.lastCall?.[0][0]).toBe("row100");
});

it("フォーカスのある行が送って消えたら、欄がフォーカスを受ける", () => {
    const { rerender } = render(<VirtualRows {...shown} top={0} />);
    const scroller = screen.getByRole("list").parentElement;
    screen.getByRole("button", { name: "1" }).focus();
    rerender(<VirtualRows {...shown} top={4000} anchor="b" />);
    expect(document.activeElement).toBe(scroller);

    screen.getByRole("button", { name: "100" }).focus();
    rerender(<VirtualRows {...shown} rows={rows.slice(0, 5)} top={0} anchor="c" />);
    expect(document.activeElement).toBe(document.body);
});

it("残す行は、離れた所まで送っても描いておき、見えている行には数えない", () => {
    const onVisible = vi.fn();
    const kept = rows.map((row, i) => ({ ...row, stays: i === 2 }));
    render(<VirtualRows {...shown} rows={kept} top={4000} onVisible={onVisible} />);
    expect(screen.getByRole("button", { name: "2" }).closest("li")?.className).toContain("sticky");
    expect(screen.queryByRole("button", { name: "1" })).toBeNull();
    expect(onVisible.mock.lastCall?.[0][0]).toBe("row100");
});
