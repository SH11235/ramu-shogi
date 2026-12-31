import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../tooltip";
import { StudyNavBar } from "./StudyNavBar";

function renderNavBar(props: { index: number; total: number }) {
    const onBackTen = vi.fn();
    const onForwardTen = vi.fn();
    const onToEnd = vi.fn();
    render(
        <TooltipProvider>
            <StudyNavBar
                index={props.index}
                total={props.total}
                onToStart={vi.fn()}
                onBack={vi.fn()}
                onForward={vi.fn()}
                onToEnd={onToEnd}
                onBackTen={onBackTen}
                onForwardTen={onForwardTen}
            />
        </TooltipProvider>,
    );
    return { onBackTen, onForwardTen, onToEnd };
}

const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;

describe("StudyNavBar の 10 手の移動", () => {
    it("10 手戻る・10 手進むを押すと、それぞれを呼ぶ", () => {
        const { onBackTen, onForwardTen } = renderNavBar({ index: 15, total: 30 });
        fireEvent.click(button("10 手戻る"));
        fireEvent.click(button("10 手進む"));
        expect(onBackTen).toHaveBeenCalledTimes(1);
        expect(onForwardTen).toHaveBeenCalledTimes(1);
    });

    it("最初・最後の局面では、その向きの 10 手の移動を押せない", () => {
        const { onBackTen } = renderNavBar({ index: 0, total: 30 });
        expect(button("10 手戻る").getAttribute("aria-disabled")).toBe("true");
        expect(button("10 手進む").hasAttribute("aria-disabled")).toBe(false);
        fireEvent.click(button("10 手戻る"));
        expect(onBackTen).not.toHaveBeenCalled();
    });

    it("最後の局面になっても「最後の局面へ」にフォーカスが残る（disabled にしない）", () => {
        const { onToEnd } = renderNavBar({ index: 30, total: 30 });
        const last = button("最後の局面へ");
        last.focus();
        expect(last.disabled).toBe(false);
        expect(document.activeElement).toBe(last);
        fireEvent.click(last);
        expect(onToEnd).not.toHaveBeenCalled();
    });
});
