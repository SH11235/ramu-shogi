import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LocalNavigationButton } from "./LocalNavigationButton";

describe("LocalNavigationButton", () => {
    it("対局中は離脱を確定したときだけ移動する", () => {
        const onNavigate = vi.fn();
        render(<LocalNavigationButton label="研究ノート" confirmLeave onNavigate={onNavigate} />);
        const trigger = screen.getByRole("button", { name: "研究ノート" });
        fireEvent.click(trigger);
        const dialog = screen.getByRole("alertdialog", { name: "対局を離れますか？" });
        fireEvent.click(within(dialog).getByRole("button", { name: "対局に戻る" }));
        expect(onNavigate).not.toHaveBeenCalled();
        fireEvent.click(trigger);
        fireEvent.click(
            within(screen.getByRole("alertdialog")).getByRole("button", { name: "離れる" }),
        );
        expect(onNavigate).toHaveBeenCalledTimes(1);
    });

    it("対局を始めていないときはそのまま移動する", () => {
        const onNavigate = vi.fn();
        render(
            <LocalNavigationButton
                label="研究ノート"
                confirmLeave={false}
                onNavigate={onNavigate}
            />,
        );
        fireEvent.click(screen.getByRole("button", { name: "研究ノート" }));
        expect(onNavigate).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole("alertdialog")).toBeNull();
    });
});
