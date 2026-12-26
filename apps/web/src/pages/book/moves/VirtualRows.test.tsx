import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { rowTopAt, VirtualRows } from "./VirtualRows";

const rows = Array.from({ length: 424 }, (_, i) => ({
    key: `row${i}`,
    height: 40,
    node: () => <button type="button">{i}</button>,
}));
afterEach(() => vi.useRealTimers());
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
    expect(screen.getByRole("list").style.height).toBe(`${424 * 40}px`);
});

it("位置が替わると合わせ直すが、利用者が送った直後は、送り終えるまで待つ", () => {
    vi.useFakeTimers();
    const { rerender } = render(<VirtualRows {...shown} top={400} yields />);
    const scroller = screen.getByRole("list").parentElement as HTMLElement;
    expect(scroller.scrollTop).toBe(400);
    rerender(<VirtualRows {...shown} top={440} anchor="b" yields />);
    expect(scroller.scrollTop).toBe(440);

    fireEvent.wheel(scroller);
    scroller.scrollTop = 1000;
    fireEvent.scroll(scroller);
    rerender(<VirtualRows {...shown} top={480} anchor="c" yields />);
    expect(scroller.scrollTop).toBe(1000);
    vi.advanceTimersByTime(2000);
    fireEvent.wheel(scroller);
    vi.advanceTimersByTime(2000);
    expect(scroller.scrollTop).toBe(1000);
    vi.advanceTimersByTime(2000);
    expect(scroller.scrollTop).toBe(480);

    fireEvent.wheel(scroller);
    rerender(<VirtualRows {...shown} top={320} anchor="d" yields />);
    expect(scroller.scrollTop).toBe(320);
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
    const last = Number.parseInt(list.style.height, 10) - 210;
    expect(last % 40).toBe(0);
    expect(last).toBeGreaterThanOrEqual(424 * 40 - 210);
    expect(last).toBeLessThan(424 * 40 - 210 + 40);
    rerender(<VirtualRows {...shown} rows={rows.slice(0, 3)} height={210} top={0} />);
    expect(list.style.height).toBe("120px");
});

it("`fills` なら、最後の行も上端に合わせられる高さにする", () => {
    render(<VirtualRows {...shown} rows={rows.slice(0, 3)} top={80} fills />);
    expect(screen.getByRole("list").style.height).toBe("280px");
});

it("高さの違う行が混ざっても、行の途中を上端にしない", () => {
    const mixed = [24, 40, 40, 24, 40].map((height, i) => ({ ...rows[i], height }));
    expect([-10, 0, 23, 24, 100, 104, 127, 128].map((y) => rowTopAt(mixed, y))).toEqual([
        0, 0, 0, 24, 64, 104, 104, 128,
    ]);
});
