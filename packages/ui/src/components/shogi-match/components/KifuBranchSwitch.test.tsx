import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { KifuBranchSwitch } from "./KifuBranchSwitch";

const CHOICES = [
    { nodeId: "n0", displayText: "☗3八飛(28)", isMainLine: true },
    { nodeId: "n1", displayText: "☗2六歩(27)", isMainLine: false },
    { nodeId: "n2", displayText: "☗1六歩(17)", isMainLine: false },
];

function renderSwitch(branch: { currentIndex?: number; onPromoteToMain?: () => void } = {}) {
    const onSwitch = vi.fn();
    render(
        <KifuBranchSwitch
            currentIndex={branch.currentIndex ?? 0}
            ply={3}
            choices={CHOICES}
            onSwitch={onSwitch}
            onPromoteToMain={branch.onPromoteToMain}
        />,
    );
    return { onSwitch };
}

const openMenu = () => fireEvent.click(screen.getByRole("button", { name: /^ほかの手/ }));

describe("KifuBranchSwitch", () => {
    it("開くと今の手にフォーカスし、選ぶと切り替えて閉じる", () => {
        const { onSwitch } = renderSwitch({ currentIndex: 1 });
        openMenu();
        const current = screen.getByRole("menuitemradio", { name: "☗2六歩(27) 変化" });
        expect(current.getAttribute("aria-checked")).toBe("true");
        expect(document.activeElement).toBe(current);

        fireEvent.click(screen.getByRole("menuitemradio", { name: "☗1六歩(17) 変化" }));
        expect(onSwitch).toHaveBeenCalledWith(2);
        expect(screen.queryByRole("menu")).toBeNull();
    });

    it("上下キーで項目を移り、Esc で閉じる", () => {
        renderSwitch({ currentIndex: 0 });
        openMenu();
        const menu = screen.getByRole("menu", { name: "3手目の手を選ぶ" });
        fireEvent.keyDown(menu, { key: "ArrowDown" });
        expect(document.activeElement).toBe(
            screen.getByRole("menuitemradio", { name: "☗2六歩(27) 変化" }),
        );
        fireEvent.keyDown(menu, { key: "ArrowUp" });
        fireEvent.keyDown(menu, { key: "ArrowUp" });
        expect(document.activeElement).toBe(
            screen.getByRole("menuitemradio", { name: "☗1六歩(17) 変化" }),
        );
        fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" });
        expect(screen.queryByRole("menu")).toBeNull();
    });

    it("変化を選んでいるときは、その手順を本譜にできる", () => {
        const onPromoteToMain = vi.fn();
        renderSwitch({ currentIndex: 2, onPromoteToMain });
        openMenu();
        fireEvent.click(screen.getByRole("menuitem", { name: "この手順を本譜にする" }));
        expect(onPromoteToMain).toHaveBeenCalled();
        expect(screen.queryByRole("menu")).toBeNull();
    });

    it("項目は Tab で止まらず、Tab / Shift+Tab でメニューを閉じてボタンへ戻る", async () => {
        renderSwitch({ currentIndex: 1, onPromoteToMain: vi.fn() });
        const trigger = screen.getByRole("button", { name: /^ほかの手/ });
        for (const shiftKey of [false, true]) {
            openMenu();
            for (const item of [
                ...screen.getAllByRole("menuitemradio"),
                screen.getByRole("menuitem"),
            ]) {
                expect(item.tabIndex).toBe(-1);
            }
            fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Tab", shiftKey });
            expect(screen.queryByRole("menu")).toBeNull();
            await waitFor(() => expect(document.activeElement).toBe(trigger));
        }
    });

    it("開いている間に無効になったらメニューを閉じ、有効に戻っても開かない", () => {
        const props = { ply: 3, choices: CHOICES, currentIndex: 0, onSwitch: vi.fn() };
        const { rerender } = render(<KifuBranchSwitch {...props} />);
        openMenu();
        expect(screen.getByRole("menu")).toBeTruthy();
        rerender(<KifuBranchSwitch {...props} disabled />);
        expect(screen.queryByRole("menu")).toBeNull();
        rerender(<KifuBranchSwitch {...props} />);
        expect(screen.queryByRole("menu")).toBeNull();
    });
});
