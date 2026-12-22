import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PlayPromotionPicker } from "./PlayPromotionPicker";

const boardSectionRef = createRef<HTMLDivElement>();
const handlePromotionChoice = vi.fn();
const handleSquareSelect = vi.fn(async () => {});

vi.mock("../ShogiMatchContext", () => ({
    useShogiMatchConfig: () => ({ play: { phase: "playing" } }),
}));
vi.mock("../contexts/MatchStateContext", () => ({
    useMatchState: () => ({
        promotionSelection: { from: "8h", to: "2b", piece: { owner: "sente", type: "B" } },
        flipBoard: false,
        boardSectionRef,
        handlePromotionChoice,
        handleSquareSelect,
    }),
}));

beforeEach(() => {
    render(
        <>
            <div ref={boardSectionRef}>
                <button type="button" data-square="8h" />
                <button type="button" data-square="2b" />
            </div>
            <PlayPromotionPicker />
        </>,
    );
});
afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

const focusedSquare = () => (document.activeElement as HTMLElement).dataset.square;

it("shows the promoted and unpromoted piece, ready to choose by key", () => {
    const promote = screen.getByRole("button", { name: "成る" });
    expect(document.activeElement).toBe(promote);
    expect(promote.querySelector("img")?.getAttribute("src")).toContain("horse");
    expect(
        screen.getByRole("button", { name: "成らない" }).querySelector("img")?.getAttribute("src"),
    ).toContain("bishop");
});

it("moves the focus to the destination after a choice", () => {
    fireEvent.click(screen.getByRole("button", { name: "成らない" }));
    expect(handlePromotionChoice).toHaveBeenCalledWith(false);
    expect(focusedSquare()).toBe("2b");
});

it("ignores a held Enter key carried over from choosing the destination", () => {
    fireEvent.keyDown(screen.getByRole("button", { name: "成る" }), { key: "Enter", repeat: true });
    expect(handlePromotionChoice).not.toHaveBeenCalled();
});

it.each([
    [
        "Escape",
        () => fireEvent.keyDown(screen.getByRole("button", { name: "成る" }), { key: "Escape" }),
    ],
    ["the cancel button", () => fireEvent.click(screen.getByRole("button", { name: "やめる" }))],
])("returns to the source square on %s without moving", (_, cancel) => {
    cancel();
    expect(handleSquareSelect).toHaveBeenCalledWith("8h", false);
    expect(handlePromotionChoice).not.toHaveBeenCalled();
    expect(focusedSquare()).toBe("8h");
});
