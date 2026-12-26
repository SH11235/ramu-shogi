import { type PieceType, parseStudySfen } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type PointerEvent, useState } from "react";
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
    const [placing, setPlacing] = useState<readonly Draft[]>([]);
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
const boxPiece = (name: string) => screen.getAllByAltText(name)[0].closest("button") as HTMLElement;
const pick = (name: string) => fireEvent.click(boxPiece(name));
const press = (square: string) => act(async () => board?.onSquare?.(square));
const undo = () => screen.getByRole<HTMLButtonElement>("button", { name: "元に戻す" });
const current = () => screen.getByRole("button", { name: t("bookPage.place.current") });
const count = (piece: PieceType) =>
    Object.values(board?.position.board ?? {}).filter((on) => on?.type === piece).length;

it("空の盤を誤りとして見せず、置いていない玉を案内する", async () => {
    render(<Screen />);
    screen.getByText(t("bookPage.place.needBoth"));
    expect(screen.queryByText(new RegExp(t("bookPage.image.missing")))).toBeNull();
    expect(book.similar).not.toHaveBeenCalled();

    pick("先手の玉");
    await press("5i");
    screen.getByText(t("bookPage.place.needGote"));
    expect(book.similar).toHaveBeenCalled();
});

it("足りない駒を押すと、その駒の持ち駒を増やす所へ移る", async () => {
    render(<Screen />);
    fireEvent.click(current());
    fireEvent.click(screen.getByRole("button", { name: t("bookPage.image.erase") }));
    await press("9g");
    fireEvent.click(await screen.findByRole("button", { name: "足りない駒: 歩1" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "先手の歩 ＋" }));
});

it("選んだ駒を使い切るまで続けて置け、消す道具も選んだままになる", async () => {
    render(<Screen />);
    pick("先手の飛");
    await press("2h");
    await press("5e");
    expect(count("R")).toBe(2);
    // 使い切ったので、次に押すと置いてある駒を選ぶ。
    await press("5e");
    expect(board?.selectedSquare).toBe("5e");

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

it("盤の駒は、押すと選び、行き先を押すと動く。続けて押したときだけ成る", async () => {
    render(<Screen />);
    fireEvent.click(current());
    await press("2h");
    expect(board?.selectedSquare).toBe("2h");
    expect(board?.position.board["2h"]).toMatchObject({ type: "R" });
    expect(board?.position.board["2h"]?.promoted).toBeFalsy();
    // 別の駒を押すと、取らずに選び直す。
    await press("5i");
    await press("2h");
    await press("5e");
    expect(board?.position.board["5i"]).toMatchObject({ type: "K" });
    expect(board?.position.board["5e"]).toMatchObject({ type: "R" });
    expect(board?.position.board["2h"]).toBeFalsy();
    expect(board?.selectedSquare).toBeNull();

    await press("5e");
    await press("5e");
    expect(board?.position.board["5e"]).toMatchObject({ type: "R", promoted: true });
    await act(async () => board?.onCancel?.());
    expect(board?.selectedSquare).toBeNull();
    expect(board?.onCancel).toBeUndefined();
});

it("続けて置いている途中に、置いた駒を消さない", async () => {
    render(<Screen />);
    fireEvent.click(current());
    fireEvent.click(screen.getByRole("button", { name: t("bookPage.image.erase") }));
    await press("7g");
    pick("先手の歩");
    await press("2h");
    expect(board?.position.board["2h"]).toMatchObject({ type: "R" });
    expect(board?.selectedSquare).toBe("2h");
});

it("駒の箱と盤から、マウスでも指でも引いて動かせる", async () => {
    let over: string | null = null;
    document.elementFromPoint = () => {
        const element = document.createElement("i");
        if (over) element.setAttribute(over === "delete" ? "data-zone" : "data-square", over);
        return element;
    };
    const pointer = (type: string, clientX: number) => {
        const event = new MouseEvent(type, { bubbles: true, clientX, clientY: 0 });
        return Object.assign(event, { pointerId: 1 });
    };
    const drop = (to: string | null) =>
        act(async () => {
            document.dispatchEvent(pointer("pointermove", 50));
            over = to;
            document.dispatchEvent(pointer("pointerup", 50));
        });
    const dragPiece = async (from: string, to: string | null, pointerType: string) => {
        const piece = board?.position.board[from as "5e"];
        if (!piece) throw new Error(`${from} に駒が無い`);
        const event = { pointerId: 1, pointerType, clientX: 0, clientY: 0, target: document.body };
        await act(async () =>
            board?.onPiecePointerDown?.(from, piece, event as unknown as PointerEvent),
        );
        await drop(to);
    };
    render(<Screen />);
    fireEvent.pointerDown(boxPiece("先手の銀"), { pointerId: 1, pointerType: "touch" });
    await drop("5e");
    expect(board?.position.board["5e"]).toMatchObject({ type: "S", owner: "sente" });
    await dragPiece("5e", "4d", "touch");
    expect(board?.position.board["4d"]).toMatchObject({ type: "S" });
    expect(count("S")).toBe(1);
    // 盤の外で離すと元のまま。
    await dragPiece("4d", null, "mouse");
    expect(board?.position.board["4d"]).toMatchObject({ type: "S" });
    await dragPiece("4d", "delete", "mouse");
    expect(count("S")).toBe(0);
});

it("どの操作も 1 つずつ元に戻せる", async () => {
    render(<Screen />);
    expect(undo().disabled).toBe(true);
    fireEvent.click(current());
    await press("2h");
    await press("5e");
    fireEvent.click(screen.getByRole("button", { name: t("bookPage.image.gote") }));
    expect(board?.position.turn).toBe("gote");
    fireEvent.click(screen.getByRole("button", { name: t("bookPage.place.clear") }));
    expect(count("P")).toBe(0);

    fireEvent.click(undo());
    expect(count("P")).toBe(18);
    fireEvent.click(undo());
    expect(board?.position.turn).toBe("sente");
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(board?.position.board["2h"]).toMatchObject({ type: "R" });
    fireEvent.click(undo());
    expect(count("P")).toBe(0);
    expect(undo().disabled).toBe(true);
});

it("手番でない側の玉に王手が掛かっている局面は開けず、手番を替えると開ける", async () => {
    render(<Screen />);
    for (const [name, square] of [
        ["先手の玉", "5i"],
        ["後手の玉", "5a"],
        ["先手の飛", "5e"],
    ]) {
        pick(name);
        await press(square);
    }
    const open = () => screen.getByRole<HTMLButtonElement>("button", { name: "この局面を開く" });
    screen.getByText(t("bookPage.image.inCheck", { turn: "sente" }));
    expect(board?.squares).toEqual(["5a"]);
    expect(open().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: t("bookPage.image.gote") }));
    await waitFor(() => expect(open().disabled).toBe(false));
    expect(board?.squares).toEqual([]);
});

it("欄を閉じても、並べた駒が残る", async () => {
    const { rerender } = render(<Screen />);
    fireEvent.click(current());
    expect(count("P")).toBe(18);
    rerender(<Screen shown={false} />);
    expect(board).toBeNull();
    rerender(<Screen />);
    expect(count("P")).toBe(18);
    fireEvent.click(screen.getByRole("button", { name: t("bookPage.place.clear") }));
    expect(count("P")).toBe(0);
});
