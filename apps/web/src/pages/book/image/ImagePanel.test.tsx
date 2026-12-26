import { parseStudySfen } from "@shogi/app-core";
import type { BoardReadResult } from "@shogi/board-reader";
import { t } from "@shogi/i18n";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { createTestBook, HIRATE } from "../book-test-support";
import { bookLayout } from "../layout";
import { type BoardOverride, type BookViewer, BookViewerContext } from "../viewer/context";
import { ImagePanel } from "./ImagePanel";
import { draftFrom } from "./reading";

const reader = vi.hoisted(() => ({
    read: vi.fn<() => Promise<BoardReadResult>>(),
    dispose: vi.fn(),
}));
vi.mock("@shogi/board-reader", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@shogi/board-reader")>()),
    createBoardReader: () => reader,
}));
afterEach(() => {
    cleanup();
    vi.resetAllMocks();
});

function setup(layout = bookLayout(390, 664)) {
    const { book } = createTestBook({});
    book.withBoard = vi.fn().mockResolvedValue([HIRATE]);
    book.similar = vi.fn().mockResolvedValue(undefined);
    const position = parseStudySfen(HIRATE);
    const open = vi.fn();
    let override: BoardOverride | null = null;
    const viewer = {
        image: new File([""], "board.png", { type: "image/png" }),
        book,
        state: book.getState(),
        current: { position, sfen: HIRATE },
        view: { flipped: false },
        layout,
        actions: { open },
        setBoardOverride: (value: BoardOverride | null) => {
            override = value;
        },
    } as unknown as BookViewer;
    const rendered = render(
        <BookViewerContext value={viewer}>
            <ImagePanel />
        </BookViewerContext>,
    );
    return { ...rendered, book, open, board: () => override };
}

it.each(["noBoard", "tooLarge", "undecodable", "unavailable"] as const)(
    "reports %s and offers recovery",
    async (reason) => {
        reader.read.mockResolvedValue({ ok: false, reason });
        const { board, unmount } = setup();
        expect(board()?.dimmed).toBe(true);
        expect((await screen.findByRole("alert")).textContent).toBe(t(`bookPage.image.${reason}`));
        const button = screen.getByRole("button", {
            name: t(reason === "unavailable" ? "bookPage.image.retry" : "bookPage.image.replace"),
        });
        if (reason === "unavailable") {
            fireEvent.click(button);
            await waitFor(() => expect(reader.read).toHaveBeenCalledTimes(2));
        }
        unmount();
        expect(board()).toBe(null);
        expect(reader.dispose).toHaveBeenCalled();
    },
);

it("lets the user fit the corners when the board was not found", async () => {
    reader.read
        .mockResolvedValueOnce({ ok: false, reason: "noBoard" })
        .mockReturnValueOnce(new Promise(() => {}));
    setup(bookLayout(1280, 800));
    await screen.findByRole("alert");
    const image = screen.getByAltText(t("bookPage.image.overlay"));
    Object.defineProperties(image, { naturalWidth: { value: 100 }, naturalHeight: { value: 100 } });
    fireEvent.load(image);
    fireEvent.keyDown(screen.getByRole("button", { name: t("bookPage.image.topLeft") }), {
        key: "ArrowLeft",
        shiftKey: true,
    });
    expect(reader.read).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: t("bookPage.image.readFitted") }));
    expect(reader.read).toHaveBeenLastCalledWith(
        expect.any(File),
        expect.objectContaining({
            corners: [
                [10, 20],
                [80, 20],
                [80, 80],
                [20, 80],
            ],
        }),
    );
});

it("corrects a duplicate king and opens the unique match", async () => {
    const { cells } = draftFrom(parseStudySfen(HIRATE));
    cells[40] = { piece: "K", choices: ["K", "", "p"], doubtful: true };
    reader.read.mockResolvedValue({
        ok: true,
        reading: {
            squares: cells,
            needsCheck: true,
            corners: [
                [0, 0],
                [90, 0],
                [90, 90],
                [0, 90],
            ],
        },
    });
    const { book, open, board } = setup();
    await screen.findByText(t("bookPage.image.warning"));
    expect(board()?.selectedSquare).toBe("5e");
    expect(book.similar).toHaveBeenCalledWith(
        { board: HIRATE.split(" ")[0].replace("/9/9/9/", "/9/4K4/9/") },
        expect.any(Function),
        expect.objectContaining({ signal: expect.anything() }),
    );
    const confirm = screen.getByRole("button", { name: t("bookPage.image.open") });
    expect(confirm.hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: t("bookPage.image.erase") }));
    await screen.findByText(t("bookPage.image.known"));
    expect(board()?.squares).toEqual([]);
    fireEvent.click(confirm);
    expect(open).toHaveBeenCalledWith({ start: HIRATE, startPly: 0, moves: [] }, "image", {
        ply: 0,
    });
});

it("does not reread a clamped corner and locks stale corrections during a new read", async () => {
    const { cells } = draftFrom();
    cells[0] = { piece: "", choices: ["", "l", "P"], doubtful: true };
    reader.read
        .mockResolvedValueOnce({
            ok: true,
            reading: {
                squares: cells,
                needsCheck: false,
                corners: [
                    [0, 0],
                    [90, 0],
                    [90, 90],
                    [0, 90],
                ],
            },
        })
        .mockReturnValueOnce(new Promise(() => {}));
    const { board } = setup(bookLayout(1280, 800));
    await screen.findByText(t("bookPage.similar.none"));
    const image = screen.getByAltText(t("bookPage.image.overlay"));
    Object.defineProperties(image, { naturalWidth: { value: 90 }, naturalHeight: { value: 90 } });
    fireEvent.load(image);
    const corner = screen.getByRole("button", { name: t("bookPage.image.topLeft") });
    fireEvent.keyDown(corner, { key: "ArrowLeft" });
    expect(reader.read).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(corner, { key: "ArrowDown" });
    expect(reader.read).toHaveBeenCalledTimes(2);
    expect(board()?.dimmed).toBe(true);
    expect(screen.getByText(t("bookPage.image.more")).closest("[inert]")).not.toBeNull();
    expect(screen.queryByText(t("bookPage.similar.none"))).toBeNull();
});
