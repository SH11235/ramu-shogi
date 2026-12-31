import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KifCopyButton } from "./KifCopyButton";

const writeText = vi.fn(async (_text: string) => {});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    writeText.mockClear();
});

const press = (getKif: () => string | Promise<string>) => {
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    render(<KifCopyButton getKif={getKif} showLabel />);
    fireEvent.click(screen.getByRole("button", { name: "KIF形式でコピー" }));
};

describe("KifCopyButton", () => {
    it("後から届く棋譜もコピーし、ボタンの文字で知らせる", async () => {
        press(async () => "手合割：平手");
        expect(await screen.findByText("コピーしました")).toBeTruthy();
        expect(writeText).toHaveBeenCalledWith("手合割：平手");
        expect(screen.queryByRole("alert")).toBeNull();
    });

    it("棋譜を書き出せなかったら、コピーせずに知らせる", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        press(() => Promise.reject(new Error("書き出せない")));
        await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
        expect(writeText).not.toHaveBeenCalled();
        expect(screen.queryByText("コピーしました")).toBeNull();
    });
});
