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

it("送った後に外の欄に送らせる形へ替わっても全部の行を描き、戻ったら、送ってある所の行を描く", () => {
    const { rerender } = render(<VirtualRows {...shown} top={0} />);
    const box = screen.getByRole("list").parentElement as HTMLElement;
    box.scrollTop = 4000;
    fireEvent.scroll(box);
    expect(screen.queryByRole("button", { name: "0" })).toBeNull();
    rerender(<VirtualRows {...shown} height={undefined} top={0} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(rows.length);
    expect(screen.getByRole("list").style.paddingTop).toBe(rem(0));
    box.scrollTop = 2000;
    rerender(<VirtualRows {...shown} top={0} />);
    screen.getByRole("button", { name: "50" });
    expect(screen.queryByRole("button", { name: "0" })).toBeNull();
});

it("並べる物か狙いが替わると合わせ直し、位置だけが替わっても送らない", () => {
    const { rerender } = render(<VirtualRows {...shown} top={400} />);
    const scroller = screen.getByRole("list").parentElement as HTMLElement;
    expect(scroller.scrollTop).toBe(400);
    rerender(<VirtualRows {...shown} top={440} anchor="b" />);
    expect(scroller.scrollTop).toBe(440);
    scroller.scrollTop = 200;
    rerender(<VirtualRows {...shown} top={480} anchor="b" />);
    expect(scroller.scrollTop).toBe(200);
    rerender(<VirtualRows {...shown} top={480} anchor="b" aim="revealed" />);
    expect(scroller.scrollTop).toBe(480);
});

it("残したい所が見えている間は送らず、見えなくなるか狙いが替わったら合わせ直す", () => {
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
    rerender(<VirtualRows {...shown} {...at(14)} />);
    rerender(<VirtualRows {...shown} {...at(14)} aim="longer" />);
    expect(scroller.scrollTop).toBe(480);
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

it("見張る行が、送って描かれなくなったことを知らせる", () => {
    const onWatch = vi.fn();
    const watching = { ...shown, watch: "row2", onWatch };
    const { rerender } = render(<VirtualRows {...watching} top={0} />);
    expect(onWatch).not.toHaveBeenCalledWith(false, false);
    rerender(<VirtualRows {...watching} top={4000} anchor="b" />);
    expect(onWatch).toHaveBeenLastCalledWith(false, false);
    rerender(<VirtualRows {...watching} watch={null} top={4000} anchor="b" />);
    expect(onWatch).toHaveBeenLastCalledWith(true, false);
});

it("外の欄に送らせるときは、上端の見出しに隠れた行を見えている行に数えず、上と下のどちらに隠れたかを知らせる", () => {
    /** 見張る所の上端から、どれだけ上までを含めるかと、そこに入る割合の知らせ方。 */
    const frames: { above: number; root: unknown; notify: (...ratios: number[]) => void }[] = [];
    vi.stubGlobal(
        "IntersectionObserver",
        function IntersectionObserver(
            callback: (entries: { intersectionRatio: number }[]) => void,
            { root, rootMargin = "" }: IntersectionObserverInit,
        ) {
            const notify = (...ratios: number[]) =>
                callback(ratios.map((intersectionRatio) => ({ intersectionRatio })));
            frames.push({ above: Number.parseInt(rootMargin, 10), root, notify });
            return { observe: () => undefined, disconnect: () => undefined };
        },
    );
    const onWatch = vi.fn();
    const few = { ...shown, rows: rows.slice(0, 5), top: 0, watch: "row1", onWatch };
    render(
        <div data-kifu-scroll="" data-testid="outer">
            <VirtualRows {...few} height={undefined} covered={68} />
        </div>,
    );
    const outer = screen.getByTestId("outer");
    expect(frames.map(({ root }) => root)).toEqual([outer, outer]);
    const [inside, aboveToo] = frames;
    expect(inside.above).toBe(-68);
    // どこまで送っても、上へ隠れた行が入る。
    expect(aboveToo.above).toBeGreaterThan(400 * 40);
    inside.notify(0.2);
    aboveToo.notify(0.2);
    expect(onWatch).toHaveBeenLastCalledWith(false, true);
    aboveToo.notify(1);
    expect(onWatch).toHaveBeenLastCalledWith(false, false);
    // すぐ行って戻ると、一度に届く。
    aboveToo.notify(0.2, 1);
    expect(onWatch).toHaveBeenLastCalledWith(false, false);
    inside.notify(1);
    expect(onWatch).toHaveBeenLastCalledWith(true, false);
    vi.unstubAllGlobals();
});

it("下に続きがある間だけ、下端をぼかす", () => {
    const blurs = () => document.querySelector("[data-more-below]") !== null;
    const { rerender } = render(<VirtualRows {...shown} top={0} />);
    expect(blurs()).toBe(true);
    rerender(<VirtualRows {...shown} top={9999 * 40} aim="end" />);
    expect(blurs()).toBe(false);
    rerender(<VirtualRows {...shown} rows={rows.slice(0, 5)} top={0} anchor="b" />);
    expect(blurs()).toBe(false);
    // 外の欄に送らせるときは、切れ目がここに無い。
    rerender(<VirtualRows {...shown} height={undefined} top={0} anchor="c" />);
    expect(blurs()).toBe(false);
});
