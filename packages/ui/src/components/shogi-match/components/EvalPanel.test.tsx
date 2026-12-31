import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EvalPanel } from "./EvalPanel";

vi.mock("./EvalGraph", () => ({
    EvalGraph: ({ onClick }: { onClick?: () => void }) => (
        <canvas data-testid="eval-graph" onClick={onClick} />
    ),
}));
vi.mock("./EvalGraphModal", () => ({
    EvalGraphModal: ({
        open,
        onPlySelect,
    }: {
        open: boolean;
        onPlySelect?: (ply: number) => void;
    }) =>
        open ? (
            <button type="button" onClick={() => onPlySelect?.(60)}>
                拡大の60手目
            </button>
        ) : null,
}));

afterEach(cleanup);

const toggle = () => screen.queryByRole("button", { name: /評価値グラフ/ });

describe("EvalPanel", () => {
    it("何も指定しなければ閉じていて、見出しを押すと開く", () => {
        render(<EvalPanel evalHistory={[]} currentPly={0} />);

        expect(toggle()?.getAttribute("aria-expanded")).toBe("false");
        expect(screen.getByText("（クリックで展開）")).toBeTruthy();

        fireEvent.click(toggle() as HTMLElement);
        expect(toggle()?.getAttribute("aria-expanded")).toBe("true");
        expect(screen.queryByText("（クリックで展開）")).toBeNull();
    });

    it("initialOpen なら最初から開いていて、見出しを押すと閉じられる", () => {
        render(<EvalPanel evalHistory={[]} currentPly={0} initialOpen />);

        expect(toggle()?.getAttribute("aria-expanded")).toBe("true");
        fireEvent.click(toggle() as HTMLElement);
        expect(toggle()?.getAttribute("aria-expanded")).toBe("false");
    });

    it("拡大したグラフで選んだ手へ移り、拡大は開いたままにする", () => {
        const onPlySelect = vi.fn();
        render(<EvalPanel evalHistory={[]} currentPly={0} initialOpen onPlySelect={onPlySelect} />);
        fireEvent.click(screen.getByTestId("eval-graph"));
        fireEvent.click(screen.getByRole("button", { name: "拡大の60手目" }));
        expect(onPlySelect).toHaveBeenCalledWith(60);
        expect(screen.getByRole("button", { name: "拡大の60手目" })).toBeTruthy();
    });

    it("同じ場所をほかのものが使い始めたら拡大を閉じ、拡大し直したら知らせる", () => {
        const onExpand = vi.fn();
        const ui = (hideExpanded: boolean) => (
            <EvalPanel
                evalHistory={[]}
                currentPly={0}
                initialOpen
                hideExpanded={hideExpanded}
                onExpand={onExpand}
            />
        );
        const { rerender } = render(ui(false));
        fireEvent.click(screen.getByTestId("eval-graph"));
        expect(onExpand).toHaveBeenCalledTimes(1);
        rerender(ui(true));
        expect(screen.queryByRole("button", { name: "拡大の60手目" })).toBeNull();
        rerender(ui(false));
        expect(screen.queryByRole("button", { name: "拡大の60手目" })).toBeNull();
    });

    it("collapsible=false なら常に開いていて、折りたたみの操作を出さない", () => {
        const { container } = render(
            <EvalPanel evalHistory={[]} currentPly={0} collapsible={false} />,
        );

        expect(screen.getByText("評価値グラフ")).toBeTruthy();
        expect(screen.getByTestId("eval-graph")).toBeTruthy();
        expect(screen.queryByRole("button")).toBeNull();
        expect(screen.queryByText("（クリックで展開）")).toBeNull();
        expect(container.querySelector("[aria-expanded]")).toBeNull();
        expect(container.querySelector("svg")).toBeNull();
        // グラフの枠は開いた状態の行高になっている。
        expect(container.querySelector(".grid-rows-\\[1fr\\]")).not.toBeNull();
        expect(container.querySelector(".grid-rows-\\[0fr\\]")).toBeNull();
    });
});
