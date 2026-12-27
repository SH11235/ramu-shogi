import type { AddedStep } from "@shogi/book-client";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { HIRATE } from "../book-test-support";
import { walkLine } from "../positions";
import { AddedChain, EarlierSteps } from "./StepsNote";

afterEach(cleanup);

const MOVES = ["2g2f", "8c8d", "2f2e", "8d8e"];
const STEPS: AddedStep[] = walkLine({ start: HIRATE, startPly: 0, moves: MOVES })
    .slice(0, MOVES.length)
    .map(({ sfen, ply }, i) => ({ sfen, ply, usi: MOVES[i], value: 1, depth: 1 }));

it("一緒に足す手の名前を、指す順に出す", () => {
    const { container } = render(<EarlierSteps steps={STEPS.slice(1, 3)} />);
    expect(container.textContent).toBe("足すと ☖8四歩 → ☗2五歩 も入ります");
});

it("すぐ取り返す手は「同」と書く", () => {
    const moves = ["2g2f", "2c2d", "2f2e", "2d2e", "2h2e"];
    const steps = walkLine({ start: HIRATE, startPly: 0, moves })
        .slice(2, 5)
        .map(({ sfen, ply }) => ({ sfen, ply, usi: moves[ply], value: 1, depth: 1 }));
    const { container } = render(<EarlierSteps steps={steps} />);
    expect(container.textContent).toBe("足すと ☗2五歩 → ☖同歩 → ☗同飛 も入ります");
});

it("別のタブで足している間は、足せないことだけを書く", () => {
    const { container } = render(<EarlierSteps steps={null} />);
    expect(container.textContent).toBe("別のタブで足しているので、ここでは足せません");
});

it("一緒に消える手を全部書いて、まとめて取り消せる", () => {
    const onUndo = vi.fn();
    const chain = (steps: AddedStep[], busy = false) => (
        <AddedChain steps={steps} busy={busy} onUndo={onUndo} />
    );
    const { rerender } = render(chain(STEPS.slice(1, 3), true));
    const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
    press("☖8四歩 → ☗2五歩 取り消す");
    expect(onUndo).not.toHaveBeenCalled();
    rerender(chain(STEPS.slice(1, 3)));
    press("☖8四歩 → ☗2五歩 取り消す");
    expect(onUndo).toHaveBeenCalledOnce();
    // 長くなると、初めと終わりの手だけを書く。
    rerender(chain(STEPS));
    screen.getByRole("button", { name: "☗2六歩 から ☖8五歩 までの4手 取り消す" });
});
