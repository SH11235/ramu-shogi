import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { BookLineCell, BookLineRow } from "./BookLineRow";

afterEach(cleanup);
const moves = ["7六歩", "7八金右", "3三桂不成", "4六歩", "3七銀", "6八玉"].map((name, i) => ({
    usi: String(i),
    name,
    loss: i * 15,
    added: i === 1,
}));
it("列外の通った手を末列に置き、隠れた候補の数と順位を出す", () => {
    const onSelect = vi.fn(),
        onMore = vi.fn();
    const props = {
        labels: {
            ply: (n: number) => `${n}手目`,
            rank: (n: number) => `${n}位`,
            more: (n: number) => `ほか ${n}`,
            added: "足した手",
            unranked: "定跡外",
            move: (ply: number, rank: number | null, name: string) =>
                `${ply}手目 ${rank === null ? "" : `${rank}位 `}${name}`,
            moreAt: (ply: number, n: number) => `${ply}手目 ほか${n}`,
        },
        ply: 24,
        columns: 4 as const,
        current: true,
        passed: "5",
        previous: "1",
        moves,
        onSelect,
        onMore,
    };
    const v = render(<BookLineRow {...props} />);
    expect(v.getByText("6位").closest("button")?.getAttribute("aria-current")).toBe("step");
    expect(v.getByRole("button", { name: "24手目 6位 6八玉" })).toBeTruthy();
    expect(v.getByRole("button", { name: "24手目 2位 7八金右 足した手" }).className).toContain(
        "border-dashed",
    );
    expect(v.getByText("3三桂").closest("button")?.textContent).toBe("3三桂不成");
    expect(v.queryByText("4六歩")).toBeNull();
    fireEvent.click(v.getByText("6八玉"));
    expect(onSelect).toHaveBeenCalledWith("5");
    expect(v.getByRole("button", { name: "24手目 ほか2" }).textContent).toBe("ほか 2");
    fireEvent.click(v.getByText("ほか 2"));
    expect(onMore).toHaveBeenCalledOnce();
    v.rerender(<BookLineRow {...props} current={false} moves={moves.slice(0, 3)} passed="0" />);
    expect(v.getAllByRole("button")).toHaveLength(3);
    expect(v.getByRole("button", { pressed: true }).className).not.toContain("bg-wafuu-kin");
    expect(v.queryByText("24手目")).toBeNull();
    const unranked = { usi: "x", name: "1六歩", loss: null, unranked: true };
    v.rerender(<BookLineRow {...props} moves={[...moves, unranked]} passed="x" />);
    expect(v.getByRole("button", { pressed: true }).textContent).toBe("1六歩定跡外");
    v.rerender(<BookLineRow {...props} namesPly />);
    expect(v.getByText("24手目")).toBeTruthy();
    const unscored = { usi: "y", name: "9六歩", loss: null, unscored: true };
    v.rerender(<BookLineRow {...props} moves={[...moves, unscored]} passed="y" />);
    expect(v.getByRole("button", { name: "24手目 9六歩" }).textContent).toBe("9六歩—");
});

const cell = (
    <BookLineCell
        move={moves[0]}
        label="31手目 7六歩"
        ply={31}
        passed
        current={false}
        previous={false}
        addedLabel="足した手"
        onSelect={vi.fn()}
    />
);

it("何手も並べるときは、升の中に手数を書く", () => {
    const v = render(cell);
    expect(v.getByRole("button", { name: "31手目 7六歩" }).textContent).toBe("317六歩");
});

it("マウスで押しても、続けて押すキーを手送りから取らないように、フォーカスを移さない", () => {
    const v = render(cell);
    expect(fireEvent.mouseDown(v.getByRole("button"))).toBe(false);
});
