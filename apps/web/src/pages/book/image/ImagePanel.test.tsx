import { parseStudySfen } from "@shogi/app-core";
import type { BoardCorners, BoardReadResult } from "@shogi/board-reader";
import { t } from "@shogi/i18n";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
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
const isOutdated = vi.hoisted(() => vi.fn<() => Promise<boolean>>());
vi.mock("../outdated", () => ({ isOutdated }));
beforeEach(() => {
    isOutdated.mockResolvedValue(false);
});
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
        // 版を確かめるのは、道具を取れなかったときだけ。
        expect(isOutdated).toHaveBeenCalledTimes(reason === "unavailable" ? 1 : 0);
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

it("asks to reload when a newer version was deployed", async () => {
    isOutdated.mockResolvedValue(true);
    reader.read.mockResolvedValue({ ok: false, reason: "unavailable" });
    setup();
    expect((await screen.findByRole("alert")).textContent).toBe(t("bookPage.viewer.outdated"));
    screen.getByRole("button", { name: t("bookPage.viewer.reload") });
    expect(screen.queryByRole("button", { name: t("bookPage.image.retry") })).toBeNull();
});

it("opens the corners at once on a phone when the board was not found", async () => {
    reader.read.mockResolvedValue({ ok: false, reason: "noBoard" });
    setup();
    const sheet = await screen.findByRole("dialog", { name: t("bookPage.image.fitCorners") });
    expect(within(sheet).getByRole("alert").textContent).toBe(t("bookPage.image.noBoard"));
    within(sheet).getByAltText(t("bookPage.image.overlay"));
    within(sheet).getByRole("button", { name: t("bookPage.image.replace") });
});

it("shows the turn and the missing pieces before the squares to check", async () => {
    const { cells } = draftFrom(parseStudySfen("4k4/9/9/9/9/9/9/9/4K4 b -"));
    cells[0] = { ...cells[0], doubtful: true };
    const corners: BoardCorners = [
        [0, 0],
        [90, 0],
        [90, 90],
        [0, 90],
    ];
    reader.read.mockResolvedValue({
        ok: true,
        reading: { squares: cells, needsCheck: false, corners },
    });
    setup();
    const more = await screen.findByText(t("bookPage.image.more"));
    const turn = screen.getByRole("button", { name: t("bookPage.image.sente") });
    expect(turn.compareDocumentPosition(more)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    const open = screen.getByRole("button", { name: t("bookPage.image.open") });
    // 足りない駒は、巻いても動かない下端の、開くボタンと同じ所に出る。
    const missing = screen.getByText(new RegExp(t("bookPage.image.missing")));
    const scroller = more.closest("[data-kifu-scroll]");
    expect(scroller).not.toBeNull();
    expect(scroller?.contains(missing)).toBe(false);
    expect(scroller?.contains(open)).toBe(false);
});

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
