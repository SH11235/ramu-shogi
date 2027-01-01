import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { KifuNavigationToolbar } from "./KifuNavigationToolbar";

describe("KifuNavigationToolbar の 10 手の移動", () => {
    const renderWithTen = (props: { currentPly: number; size?: "default" | "large" }) => {
        const onBackTen = vi.fn();
        const onForwardTen = vi.fn();
        render(
            <KifuNavigationToolbar
                currentPly={props.currentPly}
                totalPly={30}
                onBack={vi.fn()}
                onForward={vi.fn()}
                onToStart={vi.fn()}
                onToEnd={vi.fn()}
                onBackTen={onBackTen}
                onForwardTen={onForwardTen}
                size={props.size}
            />,
        );
        return { onBackTen, onForwardTen };
    };

    it("10 手戻る・10 手進むを押すと、それぞれを呼ぶ", () => {
        const { onBackTen, onForwardTen } = renderWithTen({ currentPly: 15 });
        fireEvent.click(screen.getByRole("button", { name: "10手戻る" }));
        fireEvent.click(screen.getByRole("button", { name: "10手進む" }));
        expect(onBackTen).toHaveBeenCalledTimes(1);
        expect(onForwardTen).toHaveBeenCalledTimes(1);
    });

    it("最初の局面では 10 手戻るを押せない", () => {
        const { onBackTen } = renderWithTen({ currentPly: 0 });
        const back = screen.getByRole("button", { name: "10手戻る" }) as HTMLButtonElement;
        // disabled にすると、押したボタンがフォーカスを失う。
        expect(back.disabled).toBe(false);
        expect(back.getAttribute("aria-disabled")).toBe("true");
        fireEvent.click(back);
        expect(onBackTen).not.toHaveBeenCalled();
        expect(screen.getByRole("button", { name: "10手進む" }).hasAttribute("aria-disabled")).toBe(
            false,
        );
    });
});
