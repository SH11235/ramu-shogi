import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { UsiOptionForm } from "./UsiOptionForm";

it("USI設定とコマンドを項目名で選んで操作できる", () => {
    const change = vi.fn();
    const run = vi.fn();
    render(
        <UsiOptionForm
            values={[]}
            onOptionChange={change}
            onButtonClick={run}
            options={[
                { name: "Ponder", type: "check", default: false },
                { name: "Skill", type: "spin", default: 8, min: 1, max: 20 },
                { name: "Style", type: "combo", default: "Normal", vars: ["Normal", "Fast"] },
                { name: "Book", type: "string", default: "" },
                { name: "Weights", type: "filename", default: "" },
                { name: "Clear", type: "button" },
            ]}
        />,
    );
    expect(screen.getByRole("switch", { name: "Ponder" })).toBeTruthy();
    fireEvent.click(screen.getByText("Ponder"));
    expect(change).toHaveBeenCalledWith("Ponder", true);
    expect(screen.getByRole("spinbutton", { name: "Skill" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Style" })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Book" })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Weights" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Weights のファイルを選択" })).toBeTruthy();
    fireEvent.click(screen.getByText("Clear"));
    expect(run).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Clear を実行" }));
    expect(run).toHaveBeenCalledWith("Clear");
});
