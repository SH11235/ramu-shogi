import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { BookChoice } from "./BookChoice";

afterEach(cleanup);
const options = [
    { value: "table", label: "表" },
    { value: "tree", label: "ツリー" },
];

it("選んだ側を伝え、押した側を知らせる", () => {
    const onChange = vi.fn();
    render(<BookChoice options={options} value="table" onChange={onChange} />);
    expect(screen.getByRole("button", { pressed: true }).textContent).toBe("表");
    fireEvent.click(screen.getByRole("button", { name: "ツリー" }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("tree");
});

it("マウスで押しても、続けて押すキーを画面から取らないように、フォーカスを移さない", () => {
    render(<BookChoice options={options} value="table" onChange={vi.fn()} />);
    for (const button of screen.getAllByRole("button")) {
        expect(fireEvent.mouseDown(button)).toBe(false);
    }
});
