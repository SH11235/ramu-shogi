import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { Spinner } from "./spinner";

it("読み込み中であることと指定したラベルを支援技術に伝える", () => {
    const { container, getByText } = render(<Spinner label="棋譜を読み込み中" />);
    expect(getByText("棋譜を読み込み中")).toBeTruthy();
    expect(container.firstElementChild?.getAttribute("aria-busy")).toBe("true");
});
