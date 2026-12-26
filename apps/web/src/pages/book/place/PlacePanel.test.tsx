import { type PieceType, parseStudySfen } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createTestBook, HIRATE } from "../book-test-support";
import type { Draft } from "../image/reading";
import { bookLayout } from "../layout";
import { type BoardOverride, type BookViewer, BookViewerContext } from "../viewer/context";
import { PlacePanel } from "./PlacePanel";

const { book } = createTestBook({});
let board: BoardOverride | null = null;
const setBoardOverride = (value: BoardOverride | null) => {
    board = value;
};
beforeEach(() => {
    board = null;
    book.withBoard = vi.fn(async () => []);
    book.similar = vi.fn(async () => undefined);
});
afterEach(cleanup);

function Screen({ shown = true }: { shown?: boolean }) {
    const [placing, setPlacing] = useState<Draft | null>(null);
    const viewer = {
        book,
        state: book.getState(),
        current: { position: parseStudySfen(HIRATE), sfen: HIRATE },
        view: { flipped: false },
        layout: bookLayout(1280, 800),
        actions: {},
        placing,
        setPlacing,
        setBoardOverride,
    } as unknown as BookViewer;
    return <BookViewerContext value={viewer}>{shown && <PlacePanel />}</BookViewerContext>;
}
const pick = (name: string) =>
    fireEvent.click(screen.getAllByAltText(name)[0].closest("button") as HTMLElement, {
        detail: 0,
    });
const press = (square: string) => act(async () => board?.onSquare?.(square));
const count = (piece: PieceType) =>
    Object.values(board?.position.board ?? {}).filter((on) => on?.type === piece).length;

it("空の盤を誤りとして見せず、玉を順に置くように案内する", async () => {
    render(<Screen />);
    screen.getByText(t("bookPage.place.needSente"));
    expect(screen.queryByText(new RegExp(t("bookPage.image.missing")))).toBeNull();
    expect(book.similar).not.toHaveBeenCalled();

    pick("先手の玉");
    await press("5i");
    screen.getByText(t("bookPage.place.needGote"));
    expect(book.similar).toHaveBeenCalled();
});

it("選んだ駒を使い切るまで続けて置け、消す道具も選んだままになる", async () => {
    render(<Screen />);
    pick("先手の飛");
    await press("2h");
    await press("5e");
    expect(count("R")).toBe(2);
    // 使い切ったので、次に押すと置いてある駒が成る。
    await press("5e");
    expect(board?.position.board["5e"]).toMatchObject({ type: "R", promoted: true });

    fireEvent.click(screen.getByRole("button", { name: t("bookPage.image.erase") }));
    await press("5e");
    await press("2h");
    expect(count("R")).toBe(0);
});

it("二歩は筋を書き、その歩に枠を付ける", async () => {
    render(<Screen />);
    for (const [name, square] of [
        ["先手の玉", "5i"],
        ["後手の玉", "5a"],
        ["先手の歩", "7g"],
    ]) {
        pick(name);
        await press(square);
    }
    await press("7f");
    screen.getByText("7筋が二歩");
    expect(board?.squares).toEqual(["7f", "7g"]);
});

it("欄を閉じても、並べた駒が残る", async () => {
    const { rerender } = render(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: t("bookPage.place.current") }));
    expect(count("P")).toBe(18);
    rerender(<Screen shown={false} />);
    expect(board).toBeNull();
    rerender(<Screen />);
    expect(count("P")).toBe(18);
    fireEvent.click(screen.getByRole("button", { name: t("bookPage.place.clear") }));
    expect(count("P")).toBe(0);
});
