import { parseStudySfen } from "@shogi/app-core";
import type { BoardCorners, BoardReadResult, SquareReading } from "@shogi/board-reader";
import type { BookProgress, BookRoute, SimilarPosition } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import {
    act,
    cleanup,
    configure,
    fireEvent,
    render,
    screen,
    waitFor,
    within,
} from "@testing-library/react";
import { useLayoutEffect, useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createTestBook, deferred, HIRATE } from "../book-test-support";
import { bookLayout } from "../layout";
import { placementOf } from "../place/placement";
import { walkLine } from "../positions";
import { type BoardOverride, type BookViewer, BookViewerContext } from "../viewer/context";
import { ImagePanel } from "./ImagePanel";
import type { ImageReview } from "./reading";

// 81 升の盤から役割と名前で探すのは重く、ほかの試験と並ぶと、既定の 1 秒では 1 度しか探せない。
configure({ asyncUtilTimeout: 4000 });

vi.mock("@tanstack/react-router", () => ({ useBlocker: vi.fn() }));
const reader = vi.hoisted(() => ({
    read: vi.fn<() => Promise<BoardReadResult>>(),
    dispose: vi.fn(),
}));
const createBoardReader = vi.hoisted(() => vi.fn());
vi.mock("@shogi/board-reader", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@shogi/board-reader")>()),
    createBoardReader,
}));
const isOutdated = vi.hoisted(() => vi.fn<() => Promise<boolean>>());
vi.mock("../outdated", () => ({ isOutdated }));
beforeEach(() => {
    createBoardReader.mockReturnValue(reader);
    isOutdated.mockResolvedValue(false);
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.resetAllMocks();
});

const WIDE = bookLayout(1280, 800);
const PHONE = bookLayout(390, 664);

/** `routes` は、読み取った盤と駒がどれも同じ、定跡の局面。 */
function setup(
    layout = PHONE,
    routes: readonly BookRoute[] = [],
    failure: BookViewer["failure"] = null,
    /** 定跡のどこも読めなくなっている。 */
    lost: BookViewer["failure"] = null,
) {
    const { book } = createTestBook({ "": "2g2f:44", "2g2f": "8c8d:38" });
    book.withBoard = vi.fn().mockResolvedValue(routes.map((_, i) => String(i)));
    book.route = vi.fn(async (at) => routes[Number(at)]);
    book.similar = vi.fn().mockResolvedValue(undefined);
    const actions = {
        open: vi.fn(),
        openBook: vi.fn(),
        setPanel: vi.fn(),
        openImage: vi.fn(),
    };
    let override: BoardOverride | null = null;
    let give = (_: File) => {};
    let touchAdditions = () => {};
    const file = new File([""], "board.png", { type: "image/png" });
    function Screen({ shown = true }: { shown?: boolean }) {
        const [image, setImage] = useState<ImageReview | null>({
            id: file.name,
            file,
            unread: true,
        });
        const [shownOverride, setBoardOverride] = useState<BoardOverride | null>(null);
        const [additions, setAdditions] = useState(book.getState().additions);
        touchAdditions = () => setAdditions((now) => ({ ...now }));
        const slot = shownOverride?.slot;
        give = (next) => setImage({ id: next.name, file: next, unread: true });
        useLayoutEffect(() => {
            override = shownOverride;
        }, [shownOverride]);
        const viewer = {
            image,
            setImage,
            book,
            state: { ...book.getState(), additions, failure: lost },
            opening: null,
            view: { flipped: false },
            layout,
            failure: failure ?? lost,
            actions,
            setBoardOverride,
        } as unknown as BookViewer;
        return (
            <BookViewerContext value={viewer}>
                <div ref={slot} />
                {shown && <ImagePanel />}
            </BookViewerContext>
        );
    }
    const rendered = render(<Screen />);
    return {
        ...rendered,
        ...actions,
        book,
        board: () => override,
        /** 別の画像を渡す。 */
        give: (next: File) => act(() => give(next)),
        /** 足した手が替わる。 */
        touchAdditions: () => act(() => touchAdditions()),
        /** 別の欄へ移り、`away` をしてから戻る。 */
        leaveAndReturn(away?: () => void) {
            rendered.rerender(<Screen shown={false} />);
            expect(override).toBeNull();
            away?.();
            rendered.rerender(<Screen />);
        },
    };
}

const CORNERS: BoardCorners = [
    [0, 0],
    [90, 0],
    [90, 90],
    [0, 90],
];
const cellsOf = (sfen: string): SquareReading[] =>
    placementOf(parseStudySfen(sfen)).map((piece) => ({
        piece,
        choices: [piece, ""],
        doubtful: false,
    }));
const readAs = (squares: SquareReading[], needsCheck = false): BoardReadResult => ({
    ok: true,
    reading: { squares, needsCheck, corners: CORNERS },
});
const KINGS = "4k4/9/9/9/9/9/9/9/4K4 b -";
const route = (moves: string[], mirrored = false): BookRoute => ({
    line: { start: HIRATE, startPly: 0, moves },
    mirrored,
});
const load = (size: number) => {
    const image = screen.getByAltText(t("bookPage.image.source"));
    Object.defineProperties(image, {
        naturalWidth: { value: size },
        naturalHeight: { value: size },
    });
    fireEvent.load(image);
};
/** 似た局面として見つかった `sfen`。 */
const near = (sfen: string): SimilarPosition => ({
    sfen,
    turn: "sente",
    differences: [{ kind: "missing", square: "5e", piece: "P" }],
    changes: 1,
    places: 1,
    squares: ["5e"],
    best: null,
});
const named = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
/** 欄の中の読み取った盤の升を押す。 */
const press = (square: string) =>
    act(async () => {
        const cell = document.querySelector(`button[data-square="${square}"]`);
        if (cell) fireEvent.click(cell);
    });
/** 探しを長引かせる。始まる前に、時計を差し替えておく。 */
const fakeClock = () => vi.useFakeTimers({ shouldAdvanceTime: true });
const waitLong = () => act(() => vi.advanceTimersByTimeAsync(2100));
const opens = () => screen.getAllByRole("button", { name: t("bookPage.image.open") });

it.each(["noBoard", "tooLarge", "undecodable", "unavailable"] as const)(
    "reports %s and offers recovery",
    async (reason) => {
        reader.read.mockResolvedValue({ ok: false, reason });
        const { container, unmount } = setup(WIDE);
        screen.getByText(t("bookPage.image.reading"));
        expect((await screen.findByRole("alert")).textContent).toBe(t(`bookPage.image.${reason}`));
        // 版を確かめるのは、道具を取れなかったときだけ。
        expect(isOutdated).toHaveBeenCalledTimes(reason === "unavailable" ? 1 : 0);
        named(t("bookPage.image.replace"));
        // 出せる画像が無ければ、置き場所が分かるように面を付ける。
        const empty = container.querySelector(".bg-wafuu-washi-warm") !== null;
        expect(empty).toBe(reason === "tooLarge" || reason === "undecodable");
        if (reason === "unavailable") {
            fireEvent.click(named(t("bookPage.image.retry")));
            await waitFor(() => expect(reader.read).toHaveBeenCalledTimes(2));
        }
        unmount();
        expect(reader.dispose).toHaveBeenCalled();
    },
);

it.each(["tooLarge", "undecodable"] as const)(
    "スマホで画像を出せないとき (%s) は、盤の場所を空けず、いまの局面の盤に戻す",
    async (reason) => {
        reader.read.mockResolvedValue({ ok: false, reason });
        const { board } = setup();
        expect(board()).not.toBeNull();
        await screen.findByRole("alert");
        expect(board()).toBeNull();
    },
);

it("asks to reload when a newer version was deployed", async () => {
    isOutdated.mockResolvedValue(true);
    reader.read.mockResolvedValue({ ok: false, reason: "unavailable" });
    setup();
    expect((await screen.findByRole("alert")).textContent).toBe(t("bookPage.viewer.outdated"));
    named(t("bookPage.viewer.reload"));
    expect(screen.queryByRole("button", { name: t("bookPage.image.retry") })).toBeNull();
});

it("スマホでは、読めなかった画像の囲みを盤の場所で直し、読めたら読み取った盤と切り替えられる", async () => {
    reader.read
        .mockResolvedValueOnce({ ok: false, reason: "noBoard" })
        .mockResolvedValueOnce(readAs(cellsOf(KINGS)));
    const { board } = setup();
    await screen.findByText(t("bookPage.image.fitHint"));
    load(100);
    fireEvent.click(named(t("bookPage.image.readFitted")));
    await screen.findByText(t("bookPage.image.unknown"));
    expect(reader.read).toHaveBeenCalledTimes(2);

    const source = () => screen.queryByAltText(t("bookPage.image.source"));
    expect(source()).toBeNull();
    expect(board()?.position.board["5a"]).toMatchObject({ type: "K" });
    fireEvent.click(named(t("bookPage.image.source")));
    await waitFor(() => expect(source()).toBeTruthy());
    // 見つかった局面と似た局面は、切り替えても残る。
    screen.getByText(t("bookPage.image.unknown"));
    fireEvent.click(named(t("bookPage.image.readBoard")));
    expect(source()).toBeNull();
    expect(board()?.position.board["5a"]).toMatchObject({ type: "K" });
});

it("スマホで元の画像を出して四隅を動かすと、画像の上で読み取りを知らせ、続けて動かせる", async () => {
    reader.read
        .mockResolvedValueOnce(readAs(cellsOf(KINGS)))
        .mockReturnValueOnce(new Promise(() => undefined));
    setup();
    await screen.findByText(t("bookPage.image.unknown"));
    fireEvent.click(named(t("bookPage.image.source")));
    await waitFor(() => screen.getByAltText(t("bookPage.image.source")));
    load(100);
    expect(screen.queryByText(t("bookPage.image.reading"))).toBeNull();
    fireEvent.keyDown(named(t("bookPage.image.topLeft")), { key: "ArrowRight" });
    const told = await screen.findByText(t("bookPage.image.reading"));
    expect(told.closest(".pointer-events-none")).toBeTruthy();
});

it.each([
    ["読めた", readAs(cellsOf(KINGS))],
    ["読めなかった", { ok: false, reason: "undecodable" } as const],
])("%s画像の欄から、読み取りに使った素材の条件を開ける", async (_, result) => {
    reader.read.mockResolvedValue(result);
    setup();
    await waitFor(() => expect(screen.queryByText(t("bookPage.image.reading"))).toBeNull());
    const link = screen.getByRole("link", { name: t("bookPage.image.credits") });
    expect(link.getAttribute("href")).toBe("/board-reader-LICENSE.txt");
});

it("lets the user fit the corners when the board was not found", async () => {
    reader.read
        .mockResolvedValueOnce({ ok: false, reason: "noBoard" })
        .mockReturnValueOnce(new Promise(() => {}));
    setup(WIDE);
    await screen.findByRole("alert");
    load(100);
    fireEvent.keyDown(named(t("bookPage.image.topLeft")), { key: "ArrowLeft", shiftKey: true });
    expect(reader.read).toHaveBeenCalledTimes(1);
    fireEvent.click(named(t("bookPage.image.readFitted")));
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

it("怪しい升だけを枠と行で示し、直した跡を残して元に戻せる", async () => {
    const cells = cellsOf(KINGS);
    cells[40] = { piece: "P", choices: ["P", "", "p"], doubtful: true };
    reader.read.mockResolvedValue(readAs(cells));
    const { board, book } = setup();
    await screen.findByText(t("bookPage.image.check", { n: 1 }));
    expect(board()?.squares).toEqual(["5e"]);
    await waitFor(() => expect(book.withBoard).toHaveBeenCalledTimes(1));

    const undo = t("bookPage.image.undo", { square: "5五" });
    expect(screen.queryByRole("button", { name: undo })).toBeNull();
    fireEvent.click(named(t("bookPage.image.erase")));
    expect(board()?.squares).toEqual([]);
    expect(board()?.position.board["5e"]).toBeNull();
    screen.getByText(t("bookPage.image.hint"));
    await waitFor(() =>
        expect(book.withBoard).toHaveBeenLastCalledWith(KINGS.split(" ")[0], expect.anything()),
    );
    fireEvent.click(named(undo));
    expect(board()?.position.board["5e"]).toMatchObject({ type: "P" });
    expect(screen.queryByRole("button", { name: undo })).toBeNull();
});

it("読み違いが多そうなら、囲みを疑ってもらう", async () => {
    reader.read.mockResolvedValue(readAs(cellsOf(KINGS), true));
    setup();
    await screen.findByText(t("bookPage.image.warning"));
});

it("定跡にある局面は、手番と持ち駒を書いて、定跡の中の手順で開く", async () => {
    reader.read.mockResolvedValue(readAs(cellsOf(HIRATE)));
    const at = route(["2g2f"]);
    const { open } = setup(WIDE, [at]);
    await screen.findByText(t("bookPage.image.known"));
    screen.getByText("1手目 ☗2六歩");
    expect(screen.getByText(/後手番 持ち駒/).textContent).toBe("後手番 持ち駒 なし");
    expect(screen.queryByText(t("bookPage.similar.title"))).toBeNull();
    fireEvent.click(opens()[0]);
    expect(open).toHaveBeenCalledWith(at.line, "image", { ply: 1, given: true, flipped: false });
});

it("どちらの向きでも定跡にあれば、手前の側を選ばせ、選んだ向きの局面だけを開かせる", async () => {
    const [, seen] = walkLine(route(["2g2f"]).line);
    reader.read.mockResolvedValue(readAs(cellsOf(seen.sfen)));
    const { open, board, book } = setup(PHONE, [route([], true), route(["2g2f"])]);
    // 読んだ盤を先後逆にして探すと、見つかる向きも入れ替わる。
    vi.mocked(book.route).mockImplementation(async (at) => {
        const reversed = vi.mocked(book.withBoard).mock.lastCall?.[0] !== seen.sfen.split(" ")[0];
        return [route([], !reversed), route(["2g2f"], reversed)][Number(at)];
    });
    await screen.findByText(t("bookPage.image.known"));
    const near = (name: string) => screen.findByRole("button", { name, pressed: true });
    await near(t("bookPage.image.nearSente"));
    expect(opens()).toHaveLength(1);
    fireEvent.click(named(t("bookPage.image.nearGote")));
    await near(t("bookPage.image.nearGote"));
    expect(board()?.flipped).toBe(true);
    await waitFor(() => expect(opens()).toHaveLength(1));
    fireEvent.click(opens()[0]);
    expect(open).toHaveBeenCalledWith(route([]).line, "image", {
        ply: 0,
        given: true,
        flipped: true,
    });
});

it("先後を入れ替えた局面だけが定跡にあれば、後手が手前の画像として、画像と同じ向きの盤を出す", async () => {
    const cells = cellsOf(HIRATE);
    reader.read.mockResolvedValue(readAs(cells));
    const { open, board } = setup(PHONE, [route(["2g2f"], true)]);
    await screen.findByText(t("bookPage.image.known"));
    expect(board()?.flipped).toBe(true);
    // 画像の左上は、後手を手前にすると 1九になる。
    expect(board()?.position.board["1i"]).toMatchObject({ type: "L", owner: "sente" });
    expect(screen.queryByRole("button", { name: t("bookPage.image.nearGote") })).toBeNull();
    fireEvent.click(named(t("bookPage.image.open")));
    expect(open).toHaveBeenCalledWith(route(["2g2f"]).line, "image", {
        ply: 1,
        given: true,
        flipped: true,
    });
});

it("画像から読めない持ち駒も、見つかった局面の分を盤の横に出す", async () => {
    const moves = "7g7f 3c3d 8h2b+ 3a2b".split(" ");
    const last = walkLine(route(moves).line)[moves.length];
    reader.read.mockResolvedValue(readAs(cellsOf(last.sfen)));
    const { board } = setup(PHONE, [route(moves)]);
    await screen.findByText(t("bookPage.image.known"));
    expect(board()?.position.hands).toMatchObject({ sente: { B: 1 }, gote: { B: 1 } });
});

it("定跡に無ければ似た局面を出し、押すと定跡の中の手順で開く", async () => {
    reader.read.mockResolvedValue(readAs(cellsOf(KINGS)));
    const { open, book } = setup(WIDE);
    const [{ sfen }] = walkLine(route([]).line);
    vi.mocked(book.similar).mockImplementation(async (_, onFound) => onFound(near(sfen)));
    vi.mocked(book.route).mockResolvedValue(route([]));
    await screen.findByText(t("bookPage.image.unknown"));
    fireEvent.click(await screen.findByRole("button", { name: /^1か所違い/ }));
    await waitFor(() =>
        expect(open).toHaveBeenCalledWith(route([]).line, "image", {
            ply: 0,
            given: true,
            flipped: false,
        }),
    );
    expect(book.route).toHaveBeenLastCalledWith(sfen);
});

it("定跡を読めなくなって引けなければ、探し直すのでなく、開き直させる", async () => {
    reader.read.mockResolvedValue(readAs(cellsOf(HIRATE)));
    const { book, openBook } = setup(WIDE, [], "gone");
    vi.mocked(book.withBoard).mockRejectedValue(new Error("gone"));
    const failed = await screen.findByRole("alert");
    expect(failed.textContent).toContain(t("bookPage.moves.unreadable"));
    fireEvent.click(within(failed).getByRole("button"));
    expect(openBook).toHaveBeenCalledWith(expect.anything(), { keepView: true });
});

it("似た局面を探すところで定跡を読めなくなっても、開き直させる", async () => {
    reader.read.mockResolvedValue(readAs(cellsOf(KINGS)));
    const { book } = setup(WIDE, [], "gone");
    vi.mocked(book.similar).mockRejectedValue(new Error("gone"));
    const failed = await screen.findByRole("alert");
    expect(failed.textContent).toContain(t("bookPage.moves.unreadable"));
});

it("見つけた後に定跡を読めなくなったら、見つけた局面の下に、開き直すボタンも出す", async () => {
    reader.read.mockResolvedValue(readAs(cellsOf(HIRATE)));
    setup(WIDE, [route(["2g2f"])], null, "gone");
    const failed = await screen.findByRole("alert");
    expect(failed.textContent).toContain(t("bookPage.moves.unreadable"));
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    screen.getByRole("button", { name: t("bookPage.image.open") });
});

it("定跡を読めなくなった後に先後を入れ替えて、盤を探し直せなくても、入れかけた持ち駒で開ける", async () => {
    const cells = cellsOf(HIRATE);
    cells[8] = { piece: "", choices: ["", "l"], doubtful: false };
    reader.read.mockResolvedValue(readAs(cells));
    const { book, open } = setup(WIDE, [], null, "gone");
    fireEvent.click(await screen.findByRole("button", { name: t("bookPage.image.openAsIs") }));
    fireEvent.click(named("後手の香 ＋"));
    vi.mocked(book.withBoard).mockRejectedValue(new Error("gone"));
    fireEvent.click(named(t("bookPage.image.reverse")));
    await waitFor(() => expect(screen.queryByText(t("bookPage.image.unknown"))).toBeNull());
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(book.withBoard).toHaveBeenCalledTimes(2);
    fireEvent.click(named(t("bookPage.image.open")));
    // 入れた持ち駒も、盤の駒と一緒に先後が替わる。
    const start = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/1NSGKGSNL b L";
    expect(open).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ start }),
        "image",
        expect.anything(),
    );
});

it("定跡を読めなくなった後に画像を読み直す間は、入れた持ち駒を残し、前に読んだ盤を開かせない", async () => {
    const cells = cellsOf(HIRATE);
    cells[8] = { piece: "", choices: ["", "l"], doubtful: false };
    reader.read.mockResolvedValueOnce(readAs(cells)).mockReturnValueOnce(new Promise(() => {}));
    setup(WIDE, [], null, "gone");
    fireEvent.click(await screen.findByRole("button", { name: t("bookPage.image.openAsIs") }));
    fireEvent.click(named("後手の香 ＋"));
    expect(opens()[0].hasAttribute("disabled")).toBe(false);
    load(90);
    fireEvent.keyDown(named(t("bookPage.image.topLeft")), { key: "ArrowDown" });
    expect(opens()[0].hasAttribute("disabled")).toBe(true);
    const form = screen.getByRole("group", { name: t("bookPage.image.openAsIs"), hidden: true });
    within(form).getByText(t("bookPage.image.reading"));
    expect(opens()[0].closest("[inert]")).not.toBeNull();
});

it.each([
    ["スマホ", PHONE],
    ["広い画面", WIDE],
])("%sで定跡を読めなくなっても、定跡に無い盤は、手番と持ち駒を入れて開ける", async (_, layout) => {
    reader.read.mockResolvedValue(readAs(cellsOf(KINGS)));
    const { open } = setup(layout, [], null, "gone");
    const failed = await screen.findByRole("alert");
    expect(failed.textContent).toContain(t("bookPage.moves.unreadable"));
    expect(screen.queryByRole("heading", { name: t("bookPage.similar.title") })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t("bookPage.image.openAsIs") }));
    expect(screen.getAllByRole("alert")).toEqual([failed]);
    fireEvent.click(named(t("bookPage.image.openMissing")));
    expect(open).toHaveBeenCalledOnce();
});

it("足りない駒があっても、ほかの理由で開けない盤のボタンは、足りないまま開くと言わない", async () => {
    const cells = cellsOf(KINGS);
    cells[40] = { piece: "K", choices: ["K", ""], doubtful: false };
    reader.read.mockResolvedValue(readAs(cells));
    setup(WIDE);
    fireEvent.click(await screen.findByRole("button", { name: t("bookPage.image.openAsIs") }));
    screen.getByText(t("bookPage.image.duplicateKing", { n: 2 }));
    expect(named(t("bookPage.image.open")).hasAttribute("disabled")).toBe(true);
    await press("5e");
    fireEvent.click(named(t("bookPage.image.erase")));
    await screen.findByRole("button", { name: t("bookPage.image.openMissing") });
});

it("定跡に無い盤を、手番と持ち駒を入れて開く", async () => {
    const cells = cellsOf(HIRATE);
    cells[40] = { piece: "K", choices: ["K", ""], doubtful: false };
    reader.read.mockResolvedValue(readAs(cells));
    const { open } = setup(WIDE);
    expect(screen.queryByRole("button", { name: t("bookPage.image.gote") })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: t("bookPage.image.openAsIs") }));
    // 押したボタンと入れ替わりに、手番と持ち駒の欄へ移る。
    expect(screen.queryByRole("button", { name: t("bookPage.image.openAsIs") })).toBeNull();
    const form = screen.getByRole("group", { name: t("bookPage.image.openAsIs") });
    await waitFor(() => expect(document.activeElement).toBe(form));
    screen.getByText(t("bookPage.image.duplicateKing", { n: 2 }));
    expect(opens()[0].hasAttribute("disabled")).toBe(true);
    await press("5e");
    fireEvent.click(named(t("bookPage.image.erase")));
    fireEvent.click(await screen.findByRole("button", { name: t("bookPage.image.gote") }));
    fireEvent.click(opens()[0]);
    expect(open).toHaveBeenCalledWith(
        { start: HIRATE.replace(" b ", " w "), startPly: 1, moves: [] },
        "image",
        { ply: 1, flipped: false },
    );
});

it("画像を読み直す間と、直した盤を探し直す間も、手番と持ち駒の欄を描き直さず、フォーカスを取らない", async () => {
    const cells = cellsOf(HIRATE);
    cells[40] = { piece: "K", choices: ["K", ""], doubtful: false };
    const again = deferred<BoardReadResult>();
    reader.read.mockResolvedValueOnce(readAs(cells)).mockReturnValueOnce(again.promise);
    setup(WIDE);
    fireEvent.click(await screen.findByRole("button", { name: t("bookPage.image.openAsIs") }));
    const form = screen.getByRole("group", { name: t("bookPage.image.openAsIs") });
    await waitFor(() => expect(document.activeElement).toBe(form));
    load(90);
    const corner = named(t("bookPage.image.topLeft"));
    act(() => corner.focus());
    fireEvent.keyDown(corner, { key: "ArrowDown" });
    within(form).getByText(t("bookPage.image.reading"));
    await act(async () => again.resolve(readAs(cells)));
    await waitFor(() => expect(form.closest("[inert]")).toBeNull());
    expect([form.isConnected, document.activeElement]).toEqual([true, corner]);
    await press("5e");
    fireEvent.click(named(t("bookPage.image.erase")));
    await act(async () => undefined);
    expect(form.isConnected).toBe(true);
});

it("直した盤が定跡にあるか分かるまでは、手番と持ち駒を入れても開かせない", async () => {
    const cells = cellsOf(HIRATE);
    cells[40] = { piece: "K", choices: ["K", ""], doubtful: false };
    reader.read.mockResolvedValue(readAs(cells));
    const { book } = setup(WIDE);
    fireEvent.click(await screen.findByRole("button", { name: t("bookPage.image.openAsIs") }));
    const looked = deferred<string[]>();
    vi.mocked(book.withBoard).mockReturnValueOnce(looked.promise);
    await press("5e");
    fireEvent.click(named(t("bookPage.image.erase")));
    expect(opens()[0].hasAttribute("disabled")).toBe(true);
    expect(opens()[0].closest("[inert]")).toBeNull();
    // 押せないわけを、すぐに終わらないときだけ書く。
    expect(screen.queryByText(t("bookPage.image.looking"))).toBeNull();
    await screen.findByText(t("bookPage.image.looking"));
    await act(async () => looked.resolve([]));
    expect(opens()[0].hasAttribute("disabled")).toBe(false);
    expect(screen.queryByText(t("bookPage.image.looking"))).toBeNull();
});

it("画像を読み直すのに掛かった時間は、定跡にあるかを探している時間に入れない", async () => {
    const cells = cellsOf(HIRATE);
    cells[40] = { piece: "K", choices: ["K", ""], doubtful: false };
    const again = deferred<BoardReadResult>();
    reader.read.mockResolvedValueOnce(readAs(cells)).mockReturnValueOnce(again.promise);
    const { book } = setup(WIDE);
    fireEvent.click(await screen.findByRole("button", { name: t("bookPage.image.openAsIs") }));
    load(90);
    vi.useFakeTimers();
    try {
        fireEvent.keyDown(named(t("bookPage.image.topLeft")), { key: "ArrowDown" });
        await act(() => vi.advanceTimersByTimeAsync(1000));
        vi.mocked(book.withBoard).mockReturnValueOnce(new Promise(() => undefined));
        await act(async () => again.resolve(readAs(cellsOf(HIRATE))));
        expect(screen.queryByText(t("bookPage.image.reading"))).toBeNull();
        expect(screen.queryByText(t("bookPage.image.looking"))).toBeNull();
        await act(() => vi.advanceTimersByTimeAsync(300));
        screen.getByText(t("bookPage.image.looking"));
    } finally {
        vi.useRealTimers();
    }
});

it("直した盤を探し直す間は、似た局面の前の札を押せない形で残し、次の札がそろってから替える", async () => {
    fakeClock();
    const cells = cellsOf(HIRATE);
    cells[40] = { piece: "K", choices: ["K", ""], doubtful: false };
    reader.read.mockResolvedValue(readAs(cells));
    const { book } = setup(WIDE);
    vi.mocked(book.similar).mockImplementationOnce(async (_, onFound) => {
        onFound(near(HIRATE));
        onFound(near(`${KINGS} 1`));
    });
    const cards = () => screen.queryAllByRole("button", { name: /違い/, hidden: true });
    await waitFor(() => expect(cards()).toHaveLength(2));
    const [first] = cards();
    expect(first.closest("[inert]")).toBeNull();
    const looked = deferred<string[]>();
    vi.mocked(book.withBoard).mockReturnValueOnce(looked.promise);
    const found = deferred<undefined>();
    let progress: (at: BookProgress) => void = () => {};
    vi.mocked(book.similar).mockImplementationOnce(async (_, onFound, options) => {
        progress = options?.onProgress ?? progress;
        onFound(near(`${KINGS} 1`));
        await found.promise;
    });
    const says = () => screen.queryByText(/^似た局面(を| \d|は)/)?.textContent;
    await press("5e");
    fireEvent.click(named(t("bookPage.image.erase")));
    await act(async () => undefined);
    const kept = () => [cards().length, first.closest("[inert]") !== null];
    expect([kept(), says()]).toEqual([[2, true], undefined]);
    await act(async () => looked.resolve([]));
    expect([kept(), says()]).toEqual([[2, true], t("bookPage.similar.searching")]);
    // 長くかかっても、途中までの札には替えない。
    act(() => progress({ done: 1, total: 2 }));
    await waitLong();
    screen.getByText("50%");
    expect(kept()).toEqual([2, true]);
    await act(async () => found.resolve(undefined));
    await waitFor(() => expect(cards()).toHaveLength(1));
    expect(cards()[0].closest("[inert]")).toBeNull();
});

it("初めの探しが長引いたら、届いた札から押せるように出す", async () => {
    fakeClock();
    reader.read.mockResolvedValue(readAs(cellsOf(KINGS)));
    const { book } = setup(WIDE);
    let progress: (at: BookProgress) => void = () => {};
    vi.mocked(book.similar).mockImplementationOnce((_, onFound, options) => {
        progress = options?.onProgress ?? progress;
        onFound(near(HIRATE));
        return new Promise(() => {});
    });
    await waitFor(() => expect(book.similar).toHaveBeenCalledOnce());
    expect(screen.queryByRole("button", { name: /違い/, hidden: true })).toBeNull();
    act(() => progress({ done: 1, total: 2 }));
    await waitLong();
    expect(named(/違い/).closest("[inert]")).toBeNull();
});

it("探し直しが長引いても、前の札と同じ数がそろえば替える", async () => {
    fakeClock();
    const cells = cellsOf(HIRATE);
    cells[40] = { piece: "K", choices: ["K", ""], doubtful: false };
    reader.read.mockResolvedValue(readAs(cells));
    const { book } = setup(WIDE);
    vi.mocked(book.similar).mockImplementationOnce(async (_, onFound) => onFound(near(HIRATE)));
    const before = (await screen.findByRole("button", { name: /違い/ })).innerHTML;
    let progress: (at: BookProgress) => void = () => {};
    vi.mocked(book.similar).mockImplementationOnce((_, onFound, options) => {
        progress = options?.onProgress ?? progress;
        onFound(near(KINGS));
        return new Promise(() => {});
    });
    await press("5e");
    fireEvent.click(named(t("bookPage.image.erase")));
    await waitFor(() => expect(book.similar).toHaveBeenCalledTimes(2));
    act(() => progress({ done: 1, total: 2 }));
    await waitLong();
    expect(named(/違い/).closest("[inert]")).toBeNull();
    expect(named(/違い/).innerHTML).not.toBe(before);
});

it("探し直す間に先後を入れ替えても、残した前の札の盤は回さない", async () => {
    const cells = cellsOf(HIRATE);
    cells[40] = { piece: "K", choices: ["K", ""], doubtful: false };
    reader.read.mockResolvedValue(readAs(cells));
    const { book } = setup(WIDE);
    vi.mocked(book.similar).mockImplementationOnce(async (_, onFound) => onFound(near(HIRATE)));
    const card = await screen.findByRole("button", { name: /違い/ });
    const before = card.innerHTML;
    fireEvent.click(named(t("bookPage.image.openAsIs")));
    const found = deferred<undefined>();
    vi.mocked(book.similar).mockImplementationOnce(async (_, onFound) => {
        await found.promise;
        onFound(near(HIRATE));
    });
    fireEvent.click(named(t("bookPage.image.reverse")));
    await screen.findByText(t("bookPage.similar.searching"));
    expect(card.closest("[inert]")).not.toBeNull();
    expect(card.innerHTML).toBe(before);
    await act(async () => found.resolve(undefined));
    await waitFor(() => expect(card.closest("[inert]")).toBeNull());
    expect(screen.getByRole("button", { name: /違い/ }).innerHTML).not.toBe(before);
});

it("足した手が替わったら、同じ盤のまま引き直し、似た局面も探し直す", async () => {
    reader.read.mockResolvedValue(readAs(cellsOf(KINGS)));
    const { book, touchAdditions } = setup(WIDE);
    vi.mocked(book.similar).mockImplementationOnce(async (_, onFound) => onFound(near(HIRATE)));
    const card = await screen.findByRole("button", { name: /違い/ });
    const before = card.innerHTML;
    const found = deferred<undefined>();
    vi.mocked(book.similar).mockImplementationOnce(async (_, onFound) => {
        await found.promise;
        onFound(near(KINGS));
    });
    touchAdditions();
    await screen.findByText(t("bookPage.similar.searching"));
    expect(card.closest("[inert]")).not.toBeNull();
    await act(async () => found.resolve(undefined));
    expect(named(/違い/).closest("[inert]")).toBeNull();
    expect(named(/違い/).innerHTML).not.toBe(before);
    vi.mocked(book.withBoard).mockResolvedValue(["0"]);
    vi.mocked(book.route).mockResolvedValue(route([]));
    touchAdditions();
    await screen.findByText(t("bookPage.image.known"));
    expect(screen.queryByText(t("bookPage.similar.title"))).toBeNull();
});

it("やめた探しは、足した手が替わっても始めず、前の札を外して、頼まれるのを待つ", async () => {
    fakeClock();
    reader.read.mockResolvedValue(readAs(cellsOf(KINGS)));
    const { book, touchAdditions } = setup(WIDE);
    let progress: (at: BookProgress) => void = () => {};
    vi.mocked(book.similar).mockImplementationOnce((_, onFound, options) => {
        progress = options?.onProgress ?? progress;
        onFound(near(HIRATE));
        return new Promise(() => {});
    });
    await waitFor(() => expect(book.similar).toHaveBeenCalledOnce());
    act(() => progress({ done: 1, total: 2 }));
    await waitLong();
    fireEvent.click(named(t("bookPage.similar.stop")));
    expect(named(/違い/).closest("[inert]")).toBeNull();
    touchAdditions();
    const again = () => screen.findByRole("button", { name: t("bookPage.similar.search") });
    await again();
    expect(screen.queryByRole("button", { name: /違い/, hidden: true })).toBeNull();
    touchAdditions();
    expect(screen.queryByRole("button", { name: t("bookPage.similar.search") })).toBeNull();
    const button = await again();
    expect(book.similar).toHaveBeenCalledOnce();
    vi.mocked(book.similar).mockImplementationOnce(async (_, onFound) => onFound(near(KINGS)));
    fireEvent.click(button);
    expect((await screen.findByRole("button", { name: /違い/ })).closest("[inert]")).toBeNull();
});

it("やめた後に盤を替えたら、また探す。やめた盤に戻しても同じ", async () => {
    fakeClock();
    const cells = cellsOf(HIRATE);
    cells[40] = { piece: "K", choices: ["K", ""], doubtful: false };
    reader.read.mockResolvedValue(readAs(cells));
    const { book } = setup(WIDE);
    let progress: (at: BookProgress) => void = () => {};
    vi.mocked(book.similar).mockImplementation((_, _onFound, options) => {
        progress = options?.onProgress ?? progress;
        return new Promise(() => {});
    });
    await waitFor(() => expect(book.similar).toHaveBeenCalledOnce());
    act(() => progress({ done: 1, total: 2 }));
    await waitLong();
    fireEvent.click(named(t("bookPage.similar.stop")));
    fireEvent.click(named(t("bookPage.image.openAsIs")));
    fireEvent.click(named(t("bookPage.image.reverse")));
    await waitFor(() => expect(book.similar).toHaveBeenCalledTimes(2));
    fireEvent.click(named(t("bookPage.image.reverse")));
    await waitFor(() => expect(book.similar).toHaveBeenCalledTimes(3));
    const boards = vi.mocked(book.similar).mock.calls.map(([query]) => query);
    expect(boards[2]).toEqual(boards[0]);
    expect(boards[1]).not.toEqual(boards[0]);
});

it("先後を入れ替えても同じ盤なら、札の盤をすぐ回し、次に駒を直しても戻さない", async () => {
    reader.read.mockResolvedValue(readAs(cellsOf(KINGS)));
    const { book } = setup(WIDE);
    vi.mocked(book.similar).mockImplementationOnce(async (_, onFound) => onFound(near(HIRATE)));
    const card = await screen.findByRole("button", { name: /違い/ });
    const before = card.innerHTML;
    fireEvent.click(named(t("bookPage.image.openAsIs")));
    fireEvent.click(named(t("bookPage.image.reverse")));
    const turned = card.innerHTML;
    expect(turned).not.toBe(before);
    vi.mocked(book.withBoard).mockReturnValueOnce(new Promise(() => {}));
    await press("5a");
    fireEvent.click(named(t("bookPage.image.erase")));
    expect(card.closest("[inert]")).not.toBeNull();
    expect(card.innerHTML).toBe(turned);
});

it("似た局面が無かった盤を直しても、定跡にあるか分かるまでは、似た局面を探していると言わない", async () => {
    reader.read.mockResolvedValue(readAs(cellsOf(KINGS)));
    const { book } = setup(WIDE);
    await screen.findByText(t("bookPage.similar.none"));
    const looked = deferred<string[]>();
    vi.mocked(book.withBoard).mockReturnValueOnce(looked.promise);
    vi.mocked(book.similar).mockReturnValueOnce(new Promise(() => {}));
    await press("5a");
    fireEvent.click(named(t("bookPage.image.erase")));
    const heading = screen.getByText(t("bookPage.similar.title"));
    const says = () => heading.nextElementSibling?.textContent;
    expect(says()).toBe("");
    await act(async () => looked.resolve([]));
    expect(says()).toBe(t("bookPage.similar.searching"));
});

it("四隅を動かしても同じ盤に読めたら、似た局面を探し直さない", async () => {
    reader.read.mockImplementation(async () => readAs(cellsOf(KINGS)));
    const { book } = setup(WIDE);
    vi.mocked(book.similar).mockImplementationOnce(async (_, onFound) => onFound(near(HIRATE)));
    const card = await screen.findByRole("button", { name: /違い/ });
    load(90);
    fireEvent.keyDown(named(t("bookPage.image.topLeft")), { key: "ArrowDown" });
    expect(card.closest("[inert]")).not.toBeNull();
    await waitFor(() => expect(card.closest("[inert]")).toBeNull());
    expect(reader.read).toHaveBeenCalledTimes(2);
    expect(book.withBoard).toHaveBeenCalledTimes(1);
    expect(book.similar).toHaveBeenCalledTimes(1);
});

it("似た局面を探している間に四隅を動かしても、同じ盤に読めたら、その探しを続ける", async () => {
    reader.read.mockImplementation(async () => readAs(cellsOf(KINGS)));
    const { book } = setup(WIDE);
    vi.mocked(book.similar).mockReturnValue(new Promise(() => {}));
    await waitFor(() => expect(book.similar).toHaveBeenCalledOnce());
    load(90);
    fireEvent.keyDown(named(t("bookPage.image.topLeft")), { key: "ArrowDown" });
    await waitFor(() => expect(reader.read).toHaveBeenCalledTimes(2));
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 30)));
    expect(book.withBoard).toHaveBeenCalledOnce();
    expect(book.similar).toHaveBeenCalledOnce();
    expect(vi.mocked(book.similar).mock.calls[0][2]?.signal?.aborted).toBe(false);
});

it("四隅を動かして別の盤に読めたら、引き終わるまで、前に読んだ盤で見つけた局面を出さない", async () => {
    reader.read
        .mockResolvedValueOnce(readAs(cellsOf(HIRATE)))
        .mockResolvedValueOnce(readAs(cellsOf(KINGS)));
    const { book } = setup(WIDE, [route([])]);
    await screen.findByText(t("bookPage.image.known"));
    vi.mocked(book.withBoard).mockReturnValue(new Promise(() => {}));
    load(90);
    fireEvent.keyDown(named(t("bookPage.image.topLeft")), { key: "ArrowDown" });
    await waitFor(() => expect(book.withBoard).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(t("bookPage.image.known"))).toBeNull();
});

it("直した盤を引けなければ、前の盤の似た局面を残さず、画像を読み直す間は、引けなかったとも言わない", async () => {
    const cells = cellsOf(HIRATE);
    cells[40] = { piece: "K", choices: ["K", ""], doubtful: false };
    reader.read.mockResolvedValue(readAs(cells));
    const { book } = setup(WIDE);
    vi.mocked(book.similar).mockImplementationOnce(async (_, onFound) => onFound(near(HIRATE)));
    await screen.findByRole("button", { name: /違い/ });
    vi.mocked(book.withBoard).mockRejectedValueOnce(new Error("読めない"));
    await press("5e");
    fireEvent.click(named(t("bookPage.image.erase")));
    await screen.findByText(t("bookPage.place.failed"));
    expect(screen.queryByText(t("bookPage.similar.title"))).toBeNull();
    // 画像を読み直す間は、前に読んだ盤を引き直させない。
    reader.read.mockReturnValueOnce(new Promise(() => {}));
    load(90);
    fireEvent.keyDown(named(t("bookPage.image.topLeft")), { key: "ArrowDown" });
    expect(screen.queryByText(t("bookPage.place.failed"))).toBeNull();
});

it("直した盤が定跡に見つかったら、似た局面を片付け、手番と持ち駒の欄は、もう一度押すまで出さない", async () => {
    const cells = cellsOf(HIRATE);
    cells[40] = { piece: "K", choices: ["K", ""], doubtful: false };
    reader.read.mockResolvedValue(readAs(cells));
    const { book } = setup(WIDE, [route([])]);
    const opener = () => screen.findByRole("button", { name: t("bookPage.image.openAsIs") });
    const form = () => screen.queryByRole("group", { name: t("bookPage.image.openAsIs") });
    const similar = () => screen.queryByText(t("bookPage.similar.title"));
    vi.mocked(book.withBoard).mockImplementation(async (board) =>
        board.includes("4K4/") ? [] : ["0"],
    );
    vi.mocked(book.similar).mockImplementation(async (_, onFound) => onFound(near(HIRATE)));
    fireEvent.click(await opener());
    await screen.findByRole("button", { name: /違い/ });
    expect([form(), similar()]).not.toContain(null);
    await press("5e");
    fireEvent.click(named(t("bookPage.image.erase")));
    await screen.findByText(t("bookPage.image.known"));
    expect([form(), similar()]).toEqual([null, null]);
    fireEvent.click(named(t("bookPage.image.undo", { square: "5五" })));
    await opener();
    expect(form()).toBeNull();
});

it("足りない駒が残っていれば、開くボタンでもそう言い、入れると普通の言い方に戻る", async () => {
    const cells = cellsOf(HIRATE);
    cells[8] = { piece: "", choices: ["", "l"], doubtful: false };
    reader.read.mockResolvedValue(readAs(cells));
    const { open } = setup(WIDE);
    fireEvent.click(await screen.findByRole("button", { name: t("bookPage.image.openAsIs") }));
    screen.getByText(`${t("bookPage.image.missing")}: 香1`);
    expect(screen.queryByRole("button", { name: t("bookPage.image.open") })).toBeNull();
    fireEvent.click(named(t("bookPage.image.openMissing")));
    expect(open).toHaveBeenCalledOnce();
    fireEvent.click(named("後手の香 ＋"));
    expect(opens()).toHaveLength(1);
});

it("先後を入れ替えてから画像を読み直しても、入れ替えた後の持ち駒を残す", async () => {
    const cells = cellsOf(HIRATE);
    cells[8] = { piece: "", choices: ["", "l"], doubtful: false };
    reader.read.mockResolvedValue(readAs(cells));
    const { open } = setup(WIDE);
    fireEvent.click(await screen.findByRole("button", { name: t("bookPage.image.openAsIs") }));
    fireEvent.click(named("後手の香 ＋"));
    fireEvent.click(named(t("bookPage.image.reverse")));
    load(90);
    fireEvent.keyDown(named(t("bookPage.image.topLeft")), { key: "ArrowDown" });
    await waitFor(() => expect(opens()[0].hasAttribute("disabled")).toBe(false));
    expect(reader.read).toHaveBeenCalledTimes(2);
    fireEvent.click(opens()[0]);
    expect(open.mock.lastCall?.[0].start).toMatch(/ b L$/);
});

it("持ち駒の行は、盤に全部ある駒の分を出さない", async () => {
    const cells = cellsOf(HIRATE);
    cells[40] = { piece: "", choices: ["", "P"], doubtful: false };
    cells[8] = { piece: "", choices: ["", "l"], doubtful: false };
    reader.read.mockResolvedValue(readAs(cells));
    setup(WIDE);
    fireEvent.click(await screen.findByRole("button", { name: t("bookPage.image.openAsIs") }));
    const form = screen.getByRole("group", { name: t("bookPage.image.openAsIs") });
    const names = within(form)
        .getAllByRole("button", { name: /＋$/ })
        .map((button) => button.getAttribute("aria-label"));
    expect(names).toEqual(["先手の香 ＋", "後手の香 ＋"]);
});

it("does not reread a clamped corner and locks stale corrections during a new read", async () => {
    const cells = cellsOf(KINGS);
    cells[0] = { piece: "", choices: ["", "l", "P"], doubtful: true };
    reader.read.mockResolvedValueOnce(readAs(cells)).mockReturnValueOnce(new Promise(() => {}));
    setup(WIDE);
    await screen.findByText(t("bookPage.similar.none"));
    load(90);
    const corner = named(t("bookPage.image.topLeft"));
    fireEvent.keyDown(corner, { key: "ArrowLeft" });
    expect(reader.read).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(corner, { key: "ArrowDown" });
    expect(reader.read).toHaveBeenCalledTimes(2);
    screen.getByText(t("bookPage.image.reading"));
    expect(screen.getByText(t("bookPage.image.more")).closest("[inert]")).not.toBeNull();
    expect(screen.queryByText(t("bookPage.similar.none"))).toBeNull();
});

it("直した升と四隅が、欄を行き来しても残り、読み直さない", async () => {
    reader.read.mockResolvedValue(readAs(cellsOf("4k4/9/9/9/9/9/P8/9/4K4 b -")));
    const { leaveAndReturn } = setup(WIDE);
    await screen.findByText(t("bookPage.image.unknown"));
    load(90);
    fireEvent.keyDown(named(t("bookPage.image.topLeft")), { key: "ArrowDown" });
    await screen.findByText(t("bookPage.image.unknown"));
    expect(reader.read).toHaveBeenCalledTimes(2);

    await press("9g");
    fireEvent.click(named(t("bookPage.image.erase")));
    leaveAndReturn();
    load(90);
    named(t("bookPage.image.undo", { square: "9七" }));
    expect(named(t("bookPage.image.topLeft")).style.top).toBe(`${100 / 90}%`);
    expect(reader.read).toHaveBeenCalledTimes(2);
});

it("読み終える前に離れたら、戻ったときに読む", async () => {
    reader.read
        .mockReturnValueOnce(new Promise(() => {}))
        .mockResolvedValueOnce(readAs(cellsOf(KINGS)));
    const { leaveAndReturn } = setup();
    leaveAndReturn();
    await screen.findByText(t("bookPage.image.unknown"));
    expect(reader.read).toHaveBeenCalledTimes(2);
});

it("盤が見つからない画像で合わせた四隅も、欄を行き来しても残る", async () => {
    reader.read.mockResolvedValue({ ok: false, reason: "noBoard" });
    const { leaveAndReturn } = setup(WIDE);
    await screen.findByRole("alert");
    load(100);
    fireEvent.keyDown(named(t("bookPage.image.topLeft")), { key: "ArrowLeft", shiftKey: true });
    leaveAndReturn();
    await screen.findByRole("alert");
    load(100);
    expect(named(t("bookPage.image.topLeft")).style.left).toBe("10%");
    expect(reader.read).toHaveBeenCalledTimes(1);
});

it("盤に案内が重なっていれば、囲み直しでなく撮り直しを、直す升より先に勧める", async () => {
    const squares = cellsOf(KINGS);
    squares[40] = { piece: "P", choices: ["P", ""], doubtful: true };
    reader.read.mockResolvedValue({
        ok: true,
        reading: { squares, needsCheck: true, obstructed: true, corners: CORNERS },
    });
    setup();
    const told = await screen.findByRole("alert");
    expect(told.textContent).toBe(t("bookPage.image.obstructed"));
    expect(screen.queryByText(t("bookPage.image.warning"))).toBeNull();
    const asked = screen.getByText(t("bookPage.image.check", { n: 1 }));
    expect(told.compareDocumentPosition(asked)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
});

it("画像を替えても、読み取りの道具を取り直さない", async () => {
    reader.read.mockResolvedValue(readAs(cellsOf(KINGS)));
    const { give } = setup();
    await screen.findByText(t("bookPage.image.unknown"));
    const next = new File(["next"], "next.png", { type: "image/png" });
    give(next);
    await waitFor(() => expect(reader.read).toHaveBeenCalledTimes(2));
    expect(reader.read).toHaveBeenLastCalledWith(next, expect.anything());
    expect(createBoardReader).toHaveBeenCalledOnce();
    expect(reader.dispose).not.toHaveBeenCalled();
});

/** 5五の歩に自信が無く、サーバーで読み直せる盤。 */
const reviewable = () => {
    const squares = cellsOf(KINGS);
    squares[40] = { piece: "P", choices: ["P", ""], doubtful: true };
    return { squares, needsCheck: false, corners: CORNERS, review: "available" as const };
};
const sent = expect.objectContaining({ remote: true });
const SEND = () => t("bookPage.image.sendCells");

it("ビルドで有効にしていなければ、読み直せる升があっても、送るボタンを出さない", async () => {
    vi.stubEnv("VITE_BOARD_REVIEW", "");
    reader.read.mockResolvedValue({ ok: true, reading: reviewable() });
    setup();
    await screen.findByText(t("bookPage.image.check", { n: 1 }));
    expect(screen.queryByRole("button", { name: SEND() })).toBeNull();
    expect(reader.read).toHaveBeenCalledOnce();
    expect(reader.read).not.toHaveBeenCalledWith(expect.any(File), sent);
});

it("サーバーの読み直しを選んだ回だけ送り、読み直せたら盤を替える", async () => {
    vi.stubEnv("VITE_BOARD_REVIEW", "true");
    const squares = cellsOf(KINGS);
    squares[40] = { piece: "G", choices: ["G", "P"], doubtful: false };
    reader.read.mockResolvedValueOnce({ ok: true, reading: reviewable() }).mockResolvedValueOnce({
        ok: true,
        reading: { ...reviewable(), squares, review: "completed" },
    });
    const { board } = setup();
    const button = await screen.findByRole("button", { name: SEND() });
    expect(reader.read).toHaveBeenCalledOnce();
    expect(reader.read).not.toHaveBeenCalledWith(expect.any(File), sent);
    fireEvent.click(button);
    await screen.findByText(t("bookPage.image.remoteDone"));
    expect(reader.read).toHaveBeenLastCalledWith(expect.any(File), sent);
    expect(board()?.squares).toEqual([]);
    expect(board()?.position.board["5e"]).toMatchObject({ type: "G" });
});

it.each<[string, BoardReadResult]>([
    ["読み取りの道具を取れない", { ok: false, reason: "unavailable" }],
    [
        "端末で読み直した別の盤が付いてくる",
        { ok: true, reading: { ...reviewable(), squares: cellsOf(HIRATE), review: "failed" } },
    ],
    [
        "送る升の決まらなかった盤が届く",
        { ok: true, reading: { ...reviewable(), squares: cellsOf(HIRATE), review: undefined } },
    ],
])("サーバーの読み直しに失敗して、%s ときも、前に読めていた盤を残す", async (_, result) => {
    vi.stubEnv("VITE_BOARD_REVIEW", "true");
    reader.read
        .mockResolvedValueOnce({ ok: true, reading: reviewable() })
        .mockResolvedValueOnce(result);
    const { board } = setup();
    fireEvent.click(await screen.findByRole("button", { name: SEND() }));
    await screen.findByText(t("bookPage.image.remoteFailed"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(board()?.squares).toEqual(["5e"]);
    expect(board()?.position.board["5e"]).toMatchObject({ type: "P" });
    expect(board()?.position.board["1a"]).toBeNull();
    expect(board()?.dimmed).toBe(false);
});

it("サーバーの読み直しの途中で離れたら、戻っても読めていた盤のままにして、頼むまで送らない", async () => {
    vi.stubEnv("VITE_BOARD_REVIEW", "true");
    reader.read
        .mockResolvedValueOnce({ ok: true, reading: reviewable() })
        .mockReturnValue(new Promise(() => {}));
    const { board, leaveAndReturn } = setup();
    fireEvent.click(await screen.findByRole("button", { name: SEND() }));
    expect(board()?.dimmed).toBe(true);
    leaveAndReturn();
    expect(board()?.dimmed).toBe(false);
    expect(board()?.squares).toEqual(["5e"]);
    expect(reader.read).toHaveBeenCalledTimes(2);
    fireEvent.click(named(SEND()));
    expect(reader.read).toHaveBeenCalledTimes(3);
});

it("サーバーの読み直しの途中で画像を替えたら、前の画像の結果を入れず、待つのもやめる", async () => {
    vi.stubEnv("VITE_BOARD_REVIEW", "true");
    let answer = (_: BoardReadResult) => {};
    reader.read
        .mockResolvedValueOnce({ ok: true, reading: reviewable() })
        .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
        .mockResolvedValue(readAs(cellsOf(KINGS)));
    const { board, give } = setup();
    fireEvent.click(await screen.findByRole("button", { name: SEND() }));
    expect(named(SEND()).disabled).toBe(true);
    give(new File(["next"], "next.png", { type: "image/png" }));
    await act(async () =>
        answer({
            ok: true,
            reading: { ...reviewable(), squares: cellsOf(HIRATE), review: "completed" },
        }),
    );
    await waitFor(() => expect(board()?.dimmed).toBe(false));
    expect(board()?.position.board["1a"]).toBeNull();
    expect(board()?.squares).toEqual([]);
    expect(screen.queryByText(t("bookPage.image.remoteDone"))).toBeNull();
});

it("利用者が直した後は再判定で上書きしない", async () => {
    vi.stubEnv("VITE_BOARD_REVIEW", "true");
    reader.read.mockResolvedValue({ ok: true, reading: reviewable() });
    const { leaveAndReturn } = setup();
    await screen.findByRole("button", { name: SEND() });
    fireEvent.click(named(t("bookPage.image.erase")));
    leaveAndReturn();
    expect(screen.queryByRole("button", { name: SEND() })).toBeNull();
    expect(reader.read).toHaveBeenCalledTimes(1);
});

it("欄を離れて戻っても、似た局面を探し直さず、手番と持ち駒の欄と送った位置を残す", async () => {
    reader.read.mockResolvedValue(readAs(cellsOf(KINGS)));
    const { book, leaveAndReturn, container } = setup(WIDE);
    vi.mocked(book.similar).mockImplementation(async (_, onFound) => onFound(near(HIRATE)));
    await screen.findByRole("button", { name: /違い/ });
    fireEvent.click(named(t("bookPage.image.openAsIs")));
    const panel = () => container.querySelector("[data-kifu-scroll]") as HTMLElement;
    panel().scrollTop = 120;
    leaveAndReturn();
    // 戻った初めの描画から、札がそろっている。
    named(/違い/);
    expect(panel().scrollTop).toBe(120);
    const form = screen.getByRole("group", { name: t("bookPage.image.openAsIs") });
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
    expect(form.contains(document.activeElement)).toBe(false);
    expect(book.withBoard).toHaveBeenCalledOnce();
    expect(book.similar).toHaveBeenCalledOnce();
});

it("やめた探しは、欄を離れて戻っても始めず、やめるまでの札を残す", async () => {
    fakeClock();
    reader.read.mockResolvedValue(readAs(cellsOf(KINGS)));
    const { book, leaveAndReturn } = setup(WIDE);
    vi.mocked(book.similar).mockImplementation((_, onFound) => {
        onFound(near(HIRATE));
        return new Promise(() => {});
    });
    await waitFor(() => expect(book.similar).toHaveBeenCalledOnce());
    await waitLong();
    fireEvent.click(named(t("bookPage.similar.stop")));
    leaveAndReturn();
    named(/違い/);
    fireEvent.click(named(t("bookPage.similar.retry")));
    expect(book.similar).toHaveBeenCalledTimes(2);
});

it("後手が手前の画像だと分かった後は、定跡に無い盤に直して欄を離れても、盤の向きを替えない", async () => {
    reader.read.mockResolvedValue(readAs(cellsOf(KINGS)));
    const { book, board, leaveAndReturn } = setup(PHONE, [route(["2g2f"], true)]);
    await screen.findByText(t("bookPage.image.known"));
    vi.mocked(book.withBoard).mockResolvedValue([]);
    act(() => board()?.onSquare?.("5a"));
    fireEvent.click(named(t("bookPage.image.erase")));
    await screen.findByText(t("bookPage.image.unknown"));
    const shown = () => [board()?.flipped, board()?.position];
    const before = shown();
    expect(before[0]).toBe(true);
    leaveAndReturn();
    expect(shown()).toEqual(before);
});

it("駒を直すたびに「定跡にありません」を外さず、探し直しが長引いたら外す", async () => {
    fakeClock();
    reader.read.mockResolvedValue(readAs(cellsOf(KINGS)));
    const { book } = setup(WIDE);
    await screen.findByText(t("bookPage.image.unknown"));
    vi.mocked(book.withBoard).mockReturnValue(new Promise(() => {}));
    await press("5a");
    fireEvent.click(named(t("bookPage.image.erase")));
    screen.getByText(t("bookPage.image.unknown"));
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(screen.queryByText(t("bookPage.image.unknown"))).toBeNull();
});

it("直した盤を引き直す間は、前の盤で見つけた局面を開かせず、盤にも、その局面の持ち駒を出さない", async () => {
    reader.read.mockResolvedValue(readAs(cellsOf(HIRATE)));
    const { book, board, open } = setup(PHONE, [route([])]);
    await screen.findByText(t("bookPage.image.known"));
    expect(opens()[0].closest("[inert]")).toBeNull();
    const looked = deferred<string[]>();
    vi.mocked(book.withBoard).mockReturnValueOnce(looked.promise);
    act(() => board()?.onSquare?.("5a"));
    fireEvent.click(named(t("bookPage.image.erase")));
    const kept = screen.getAllByRole("button", { name: t("bookPage.image.open"), hidden: true });
    expect(kept[0].closest("[inert]")).not.toBeNull();
    expect(board()?.position.board["5a"]).toBeNull();
    await act(async () => looked.resolve([]));
    await screen.findByText(t("bookPage.image.unknown"));
    expect(open).not.toHaveBeenCalled();
});

it.each(["駒を直した", "別の画像を渡した", "欄を閉じた"])(
    "札を押してから開くまでに%sら、前の札の局面を開かない",
    async (change) => {
        reader.read.mockResolvedValue(readAs(cellsOf(KINGS)));
        const { book, open, give, rerender } = setup(WIDE);
        vi.mocked(book.similar).mockImplementation(async (_, onFound) => onFound(near(HIRATE)));
        const card = await screen.findByRole("button", { name: /違い/ });
        const found = deferred<BookRoute>();
        vi.mocked(book.route).mockReturnValueOnce(found.promise);
        fireEvent.click(card);
        if (change === "駒を直した") {
            await press("5a");
            fireEvent.click(named(t("bookPage.image.erase")));
        } else if (change === "別の画像を渡した") {
            await give(new File([""], "other.png", { type: "image/png" }));
        } else rerender(<div />);
        await act(async () => found.resolve(route(["2g2f"])));
        expect(open).not.toHaveBeenCalled();
    },
);

type Moves = Record<"scroll" | "shrink", (to: number) => void>;
it.each([
    { does: "何もしていなければ、前の所まで送る", touch: () => undefined, to: 120 },
    { does: "升を押していれば、動かさない", touch: () => press("5e"), to: 40 },
    {
        does: "利用者が送っていれば、動かさない",
        touch: () => fireEvent.wheel(document.body),
        to: 40,
    },
    {
        does: "読み上げソフトなどが送っていれば、そこから動かさない",
        touch: ({ scroll }: Moves) => scroll(30),
        to: 30,
    },
    {
        does: "欄が縮んで詰まっただけなら、前の所まで送る",
        touch: ({ shrink }: Moves) => shrink(20),
        to: 120,
    },
])("開き直した定跡で見つかった局面が届いたとき、$does", async ({ touch, to }) => {
    reader.read.mockResolvedValue(readAs(cellsOf(KINGS)));
    const { book, leaveAndReturn, touchAdditions } = setup(WIDE);
    vi.mocked(book.similar).mockImplementation(async (_, onFound) => onFound(near(HIRATE)));
    await screen.findByRole("button", { name: /違い/ });
    // 欄が低い間は、下まで送れない。
    let [top, lowest] = [0, 500];
    vi.spyOn(Element.prototype, "scrollTop", "get").mockImplementation(() => top);
    vi.spyOn(Element.prototype, "scrollTop", "set").mockImplementation((next) => {
        top = Math.min(next, lowest);
    });
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(() => lowest);
    const scroll = (next: number) => {
        top = next;
        fireEvent.scroll(document.querySelector("[data-kifu-scroll]") as Element);
    };
    const shrink = (next: number) => {
        lowest = next;
        scroll(next);
    };
    scroll(500);
    touchAdditions();
    expect(top).toBe(500);
    scroll(120);
    const looked = deferred<string[]>();
    vi.mocked(book.withBoard).mockReturnValue(looked.promise);
    leaveAndReturn(() => {
        touchAdditions();
        lowest = 40;
    });
    expect(top).toBe(40);
    // メニューを押し、出している間に局面が届いてから離れても、前の所を忘れない。
    fireEvent.pointerDown(document.body);
    lowest = 500;
    touchAdditions();
    expect(top).toBe(40);
    leaveAndReturn(() => {
        lowest = 40;
    });
    expect(top).toBe(40);
    await touch({ scroll, shrink });
    lowest = 500;
    await act(async () => looked.resolve([]));
    await screen.findByRole("button", { name: /違い/ });
    expect(top).toBe(to);
    // 着いた後に欄の上の物が伸びたら、いまの所に留め、利用者が送った後は戻さない。
    if (to === 120) {
        top = 200;
        touchAdditions();
        expect(top).toBe(120);
    }
    scroll(60);
    touchAdditions();
    expect(top).toBe(60);
    // 着いた所へ送り直してから離れても、前の所へは戻さない。
    leaveAndReturn(() => {
        lowest = 0;
    });
    lowest = 500;
    fireEvent.wheel(document.body);
    scroll(300);
    scroll(0);
    leaveAndReturn(() => undefined);
    expect(top).toBe(0);
});
