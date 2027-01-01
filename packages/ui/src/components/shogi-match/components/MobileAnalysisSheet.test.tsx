import { createInitialPositionState } from "@shogi/app-core";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { KifMove } from "../utils/kifFormat";
import { MobileAnalysisSheet } from "./MobileAnalysisSheet";

function renderSheet(evalCp: number) {
    const onPreview = vi.fn();
    const move: KifMove = {
        ply: 2,
        displayText: "☖3四歩(33)",
        kifText: "３四歩(33)",
        usiMove: "3c3d",
        mover: "gote",
        evalCp,
        depth: 12,
        pv: ["2g2f"],
    };
    const nothing = () => {};
    render(
        <MobileAnalysisSheet
            open
            onOpenChange={nothing}
            onCloseAutoFocus={nothing}
            evalHistory={[]}
            currentPly={2}
            totalPly={2}
            move={move}
            position={createInitialPositionState()}
            onPlySelect={nothing}
            onBack={nothing}
            onForward={nothing}
            onToStart={nothing}
            onToEnd={nothing}
            onBackTen={nothing}
            onForwardTen={nothing}
            onPreview={onPreview}
        />,
    );
    return { sheet: within(screen.getByRole("dialog")), onPreview };
}

describe("MobileAnalysisSheet", () => {
    it.each([
        ["+210", 210, "text-wafuu-shu"],
        ["-210", -210, "text-wafuu-ai"],
    ])("手の行と読み筋の候補で、評価値 %s を同じ色（有利な側）で出す", (text, evalCp, color) => {
        const { sheet } = renderSheet(evalCp);
        const shown = sheet.getAllByText(text);
        expect(shown).toHaveLength(2);
        for (const value of shown) expect(value.classList.contains(color)).toBe(true);
    });

    it("「盤面で確認」は、その手の読み筋を渡す", () => {
        const { sheet, onPreview } = renderSheet(210);
        fireEvent.click(sheet.getByRole("button", { name: /盤面で確認/ }));
        expect(onPreview).toHaveBeenCalledWith(2, ["2g2f"], 210, undefined);
    });
});
