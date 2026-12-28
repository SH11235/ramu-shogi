import type { AddedStep } from "@shogi/book-client";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { HIRATE } from "../book-test-support";
import { walkLine } from "../positions";
import { AddingNote } from "./AddingNote";

afterEach(cleanup);

const MOVES = ["2g2f", "8c8d", "2f2e", "8d8e"];
const STEPS: AddedStep[] = walkLine({ start: HIRATE, startPly: 0, moves: MOVES })
    .slice(0, MOVES.length)
    .map(({ sfen, ply }, i) => ({ sfen, ply, usi: MOVES[i], value: 1, depth: 1 }));

const shared = { blocked: false, better: null, busy: false, onAdd: () => undefined };

it("一緒に足す手の名前を、指す順に出す", () => {
    const { container, rerender } = render(
        <AddingNote {...shared} steps={STEPS.slice(1, 3)} done={false} />,
    );
    expect(container.textContent).toBe("足すと ☖8四歩 → ☗2五歩 も入ります");
    rerender(<AddingNote {...shared} steps={STEPS.slice(1, 3)} done />);
    expect(container.textContent).toBe("☖8四歩 → ☗2五歩 も一緒に入りました");
});

it("すぐ取り返す手は「同」と書く", () => {
    const moves = ["2g2f", "2c2d", "2f2e", "2d2e", "2h2e"];
    const steps = walkLine({ start: HIRATE, startPly: 0, moves })
        .slice(2, 5)
        .map(({ sfen, ply }) => ({ sfen, ply, usi: moves[ply], value: 1, depth: 1 }));
    const { container } = render(<AddingNote {...shared} steps={steps} done={false} />);
    expect(container.textContent).toBe("足すと ☗2五歩 → ☖同歩 → ☗同飛 も入ります");
});

it("別のタブで足している間は、足せないことだけを書く", () => {
    const { container } = render(<AddingNote {...shared} blocked steps={[]} done={false} />);
    expect(container.textContent).toBe("別のタブで足しているので、ここでは足せません");
});

it("長くなると、初めと終わりの手だけを書く", () => {
    const { container } = render(<AddingNote {...shared} steps={STEPS} done={false} />);
    expect(container.textContent).toBe("足すと ☗2六歩 から ☖8五歩 までの4手 も入ります");
});

it("足した手だけの局面では、それより良い今の読みの最善も、その場で足せる", () => {
    const onAdd = vi.fn();
    const better = { usi: "8d8e", name: "☖8五歩", value: -30, steps: STEPS.slice(3) };
    render(<AddingNote {...shared} steps={[]} done better={better} onAdd={onAdd} />);
    fireEvent.click(screen.getByRole("button", { name: "最善の ☖8五歩 -30 も足す" }));
    expect(onAdd).toHaveBeenCalledWith(better);
});
