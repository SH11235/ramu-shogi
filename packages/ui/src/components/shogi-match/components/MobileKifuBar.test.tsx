import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { MobileKifuBar } from "./MobileKifuBar";

const moves = [
    { ply: 1, displayText: "☗７六歩" },
    { ply: 2, displayText: "☖３四歩" },
];

it("矢印で局面を送る棋譜では、開始・途中・終局のTab停止点が1つになる", () => {
    const props = { moves, arrowNavigation: true, onPlySelect: vi.fn() };
    const { rerender } = render(<MobileKifuBar {...props} currentPly={0} />);
    const [first, second] = screen.getAllByRole("button");
    expect([first.tabIndex, second.tabIndex]).toEqual([0, -1]);
    expect(first.hasAttribute("aria-current")).toBe(false);
    first.focus();
    rerender(<MobileKifuBar {...props} currentPly={2} />);
    expect(document.activeElement).toBe(second);
    expect(second.getAttribute("aria-current")).toBe("step");
    expect([first.tabIndex, second.tabIndex]).toEqual([-1, 0]);
    rerender(<MobileKifuBar {...props} currentPly={0} />);
    expect(document.activeElement).toBe(first);
    expect(second.hasAttribute("aria-current")).toBe(false);
});

it("局面を矢印で送れない画面では各手のボタンと現在手の補助操作を使える", () => {
    const onCurrentSelect = vi.fn();
    render(
        <MobileKifuBar
            moves={moves}
            currentPly={2}
            onPlySelect={vi.fn()}
            onCurrentSelect={onCurrentSelect}
        />,
    );
    const [first, second] = screen.getAllByRole("button");
    expect([first.tabIndex, second.tabIndex]).toEqual([0, 0]);
    fireEvent.click(second);
    expect(onCurrentSelect).toHaveBeenCalledOnce();
});

it("開く途中で縮んで見えていても、現在の手を帯の中央へ送る", () => {
    const scrollTo = vi.fn();
    const stubs = [
        vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockReturnValue(900),
        vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (
            this: HTMLElement,
        ) {
            return this.tagName === "BUTTON" ? 60 : 300;
        }),
        vi
            .spyOn(HTMLElement.prototype, "getBoundingClientRect")
            .mockReturnValue(new DOMRect(0, 0, 10, 10)),
    ];
    const original = HTMLElement.prototype.scrollTo;
    HTMLElement.prototype.scrollTo = scrollTo;
    try {
        render(<MobileKifuBar moves={moves} currentPly={2} />);
        expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ left: 780 }));
    } finally {
        HTMLElement.prototype.scrollTo = original;
        for (const stub of stubs) stub.mockRestore();
    }
});
