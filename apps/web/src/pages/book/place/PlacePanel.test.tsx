import { type PieceType, parseStudySfen } from "@shogi/app-core";
import type { PlacedPosition, PlacedResult } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type PointerEvent, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestBook, deferred, HIRATE } from "../book-test-support";
import { ViewerGive } from "../give/ViewerGive";
import { bookLayout } from "../layout";
import { walkLine } from "../positions";
import { type BoardOverride, type BookViewer, BookViewerContext } from "../viewer/context";
import { PlacePanel } from "./PlacePanel";
import { NOT_PLACED, startPlacing } from "./placement";

vi.mock("@tanstack/react-router", () => ({ useBlocker: vi.fn() }));

const { book } = createTestBook({});
const actions = { open: vi.fn(), openBook: vi.fn(), setPanel: vi.fn(), notify: vi.fn() };
const readText = vi.fn(async () => "");
let board: BoardOverride | null = null;
const setBoardOverride = (value: BoardOverride | null) => {
    board = value;
};
const NOTHING: PlacedResult = { matched: 0, positions: [] };
beforeEach(() => {
    board = null;
    book.placed = vi.fn(async () => NOTHING);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { readText } });
});
afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
});

function Screen({
    shown = true,
    layout = bookLayout(1280, 800),
    from = HIRATE,
    failure = null as BookViewer["failure"],
}) {
    const [placing, setPlacing] = useState(() => startPlacing(NOT_PLACED, parseStudySfen(from)));
    const viewer = {
        book,
        state: book.getState(),
        current: { position: parseStudySfen(from), sfen: from },
        view: { flipped: false, panel: shown ? "place" : "moves" },
        layout,
        failure,
        actions,
        placing,
        setPlacing,
        setBoardOverride,
    } as unknown as BookViewer;
    return (
        <BookViewerContext value={viewer}>
            <ViewerGive>{shown && <PlacePanel />}</ViewerGive>
        </BookViewerContext>
    );
}
const at = (moves: string[], part: Partial<PlacedPosition> = {}): PlacedPosition => {
    const line = { start: HIRATE, startPly: 0, moves };
    const { sfen, position } = walkLine(line)[moves.length];
    return {
        sfen,
        turn: position.turn,
        differences: [],
        changes: 0,
        places: 0,
        squares: [],
        best: null,
        line,
        mirrored: false,
        ...part,
    };
};
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const boxPiece = (name: string) => screen.getAllByAltText(name)[0].closest("button") as HTMLElement;
const pick = (name: string) => fireEvent.click(boxPiece(name));
const press = (square: string) => act(async () => board?.onSquare?.(square));
const undo = () => button("元に戻す");
const hirate = () => act(async () => void fireEvent.click(button(t("bookPage.place.hirate"))));
const count = (piece: PieceType) =>
    Object.values(board?.position.board ?? {}).filter((on) => on?.type === piece).length;
const searched = () => vi.mocked(book.placed).mock.calls.map(([placement]) => placement);

it("玉を待たずに、置くたびに探す。空の盤では探さない", async () => {
    render(<Screen />);
    screen.getByText(t("bookPage.place.none"));
    expect(book.placed).not.toHaveBeenCalled();
    pick("先手の金");
    await press("7h");
    await press("6h");
    expect(searched()).toEqual(["9/9/9/9/9/9/9/2G6/9", "9/9/9/9/9/9/9/2GG5/9"]);
});

it("次を探す間も前の結果を残し、古い探しは止める", async () => {
    const first = deferred<PlacedResult>();
    const second = deferred<PlacedResult>();
    vi.mocked(book.placed)
        .mockResolvedValueOnce({ matched: 1234, positions: [at(["2g2f"])] })
        .mockReturnValueOnce(first.promise)
        .mockReturnValueOnce(second.promise);
    render(<Screen />);
    pick("先手の金");
    await press("7h");
    screen.getByText("1,234");
    screen.getByText(t("bookPage.place.more", { n: 1 }));
    await press("6h");
    screen.getByText("1,234");
    await press("6h");
    fireEvent.click(button(t("bookPage.image.erase")));
    fireEvent.click(button(t("bookPage.place.clear")));
    expect(screen.queryByText("1,234")).toBeNull();
    expect(vi.mocked(book.placed).mock.calls[1][1]?.signal?.aborted).toBe(true);
    await act(async () => first.resolve({ matched: 9, positions: [] }));
    expect(screen.queryByText("9")).toBeNull();
});

it("見つかった局面を定跡の中の手順で開き、先後が逆なら盤も回す", async () => {
    const positions = [at(["2g2f"]), at(["7g7f", "3c3d"], { mirrored: true })];
    vi.mocked(book.placed).mockResolvedValue({ matched: 2, positions });
    render(<Screen />);
    pick("先手の金");
    await press("4i");
    fireEvent.click(button(/^1手目 ☗2六歩/));
    const given = { given: true, flipped: false };
    expect(actions.open).toHaveBeenCalledWith(positions[0].line, "placed", { ...given, ply: 1 });
    fireEvent.click(button(/^2手目 ☖3四歩（先後逆）/));
    expect(actions.open).toHaveBeenCalledWith(positions[1].line, "placed", {
        ...given,
        ply: 2,
        flipped: true,
    });
});

it("全部を含む局面が無ければ、違いを書いた近い局面を出す", async () => {
    const near = at([], {
        changes: 1,
        places: 1,
        squares: ["5e"],
        differences: [{ kind: "missing", square: "5e", piece: "R" }],
    });
    vi.mocked(book.placed).mockResolvedValue({ matched: 0, positions: [near] });
    render(<Screen />);
    pick("先手の飛");
    await press("5e");
    screen.getByText(t("bookPage.place.near"));
    button(/^1か所違い/);
    screen.getByText("☗5五飛 なし");
});

it("似た局面だけなら、見出しでもそう言う", async () => {
    vi.mocked(book.placed).mockResolvedValue({ matched: 0, positions: [at([], { changes: 1 })] });
    render(<Screen />);
    screen.getByRole("heading", { name: t("bookPage.place.found") });
    pick("先手の飛");
    await press("5e");
    screen.getByRole("heading", { name: t("bookPage.similar.title") });
    expect(screen.queryByRole("heading", { name: t("bookPage.place.found") })).toBeNull();
});

it("見つかった局面は、先後のままのものから手数の順に並べ、押した局面を開く", async () => {
    const positions = [
        at(["2g2f"], { mirrored: true }),
        at(["7g7f", "3c3d", "2g2f"]),
        at(["7g7f"]),
    ];
    vi.mocked(book.placed).mockResolvedValue({ matched: 3, positions });
    render(<Screen />);
    pick("先手の金");
    await press("4i");
    const cards = screen.getAllByRole("button", { name: /^\d手目/ });
    expect(cards.map((card) => card.textContent?.slice(0, 3))).toEqual(["1手目", "3手目", "1手目"]);
    fireEvent.click(cards[1]);
    expect(actions.open.mock.lastCall?.[0]).toBe(positions[1].line);
});

it("探せなかったら、もう一度探せる", async () => {
    vi.mocked(book.placed).mockRejectedValueOnce(new Error("read"));
    render(<Screen />);
    pick("先手の飛");
    await press("5e");
    expect(screen.getByRole("alert").textContent).toBe(t("bookPage.place.failed"));
    await act(async () => void fireEvent.click(button(t("bookPage.similar.retry"))));
    expect(screen.queryByRole("alert")).toBeNull();
    screen.getByText(t("bookPage.place.nothing"));
});

it("定跡を読めなくなって探せなければ、探し直すのでなく、開き直させる", async () => {
    vi.mocked(book.placed).mockRejectedValue(new Error("gone"));
    render(<Screen failure="gone" />);
    pick("先手の飛");
    await press("5e");
    expect(screen.getByRole("alert").textContent).toContain(t("bookPage.moves.unreadable"));
    fireEvent.click(within(screen.getByRole("alert")).getByRole("button"));
    expect(actions.openBook).toHaveBeenCalledWith(expect.anything(), { keepView: true });
    expect(book.placed).toHaveBeenCalledOnce();
});

it("置いた玉は、置き切った駒と同じに薄くし、押して移せるようにしておく", async () => {
    render(<Screen />);
    const king = () => boxPiece("先手の玉") as HTMLButtonElement;
    expect(king().className).not.toMatch(/(^| )opacity-30/);
    pick("先手の玉");
    await press("5i");
    expect(king().className).not.toMatch(/(^| )opacity-30/);
    pick("先手の金");
    expect(king().className).toMatch(/(^| )opacity-30/);
    expect(king().disabled).toBe(false);
});

it("選んだ駒を、使い切っても別の駒を選ぶまで持ったままにする", async () => {
    render(<Screen />);
    pick("先手の飛");
    await press("2h");
    await press("5e");
    expect(count("R")).toBe(2);
    screen.getByText(t("bookPage.place.usedUp", { piece: "☗飛" }));
    await press("5f");
    expect(count("R")).toBe(2);
    expect(boxPiece("先手の飛").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(undo());
    pick("先手の飛");
    await press("5f");
    expect(count("R")).toBe(2);
});

it("盤の駒は、押すと選び、行き先を押すと動く", async () => {
    render(<Screen />);
    await hirate();
    await press("2h");
    expect(board?.selectedSquare).toBe("2h");
    // 別の駒を押すと、取らずに選び直す。
    await press("5i");
    await press("2h");
    await press("5e");
    expect(board?.position.board["5i"]).toMatchObject({ type: "K" });
    expect(board?.position.board["5e"]).toMatchObject({ type: "R" });
    expect(board?.position.board["2h"]).toBeFalsy();
    expect(board?.selectedSquare).toBeNull();

    await press("5e");
    await act(async () => board?.onCancel?.());
    expect(board?.selectedSquare).toBeNull();
    expect(board?.onCancel).toBeUndefined();
});

it("選んだ駒の先後と成りを、選んだまま替えて消せる", async () => {
    render(<Screen />);
    pick("先手の飛");
    await press("2h");
    await press("2h");
    fireEvent.click(button(t("bookPage.place.toGote")));
    fireEvent.click(button(t("bookPage.place.promote")));
    expect(board?.position.board["2h"]).toMatchObject({ owner: "gote", promoted: true });
    button(t("bookPage.place.toSente"));
    button(t("bookPage.place.unpromote"));
    fireEvent.click(button(t("bookPage.image.erase")));
    expect(count("R")).toBe(0);
    expect(board?.selectedSquare).toBeNull();
});

it("続けて置いている途中に、置いた駒を消さない", async () => {
    render(<Screen />);
    pick("先手の歩");
    await press("2h");
    pick("先手の飛");
    await press("2h");
    expect(board?.position.board["2h"]).toMatchObject({ type: "P" });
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
    await hirate();
    await press("2h");
    await press("5e");
    fireEvent.click(button(t("bookPage.place.clear")));
    expect(count("P")).toBe(0);

    fireEvent.click(undo());
    expect(board?.position.board["5e"]).toMatchObject({ type: "R" });
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(board?.position.board["2h"]).toMatchObject({ type: "R" });
    fireEvent.click(undo());
    expect(count("P")).toBe(0);
    expect(undo().disabled).toBe(true);
});

/** ☗７六歩まで。 */
const OPENED = "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2";

it("途中の局面から開いたら、見ていた駒から始め、元に戻すでもそこより前へは戻らない", async () => {
    render(<Screen from={OPENED} />);
    await act(async () => undefined);
    expect(searched()).toEqual([OPENED.split(" ")[0]]);
    expect(undo().disabled).toBe(true);
    await act(async () => void fireEvent.click(button(t("bookPage.place.clear"))));
    expect(count("P")).toBe(0);
    fireEvent.click(undo());
    expect(board?.position.board["7f"]).toMatchObject({ type: "P" });
    expect(undo().disabled).toBe(true);
});

describe("局面を貼る", () => {
    const paste = () => act(async () => void fireEvent.click(button(t("bookPage.place.paste"))));
    const key = (text: string) =>
        act(async () => {
            fireEvent.paste(document.body, { clipboardData: { getData: () => text, files: [] } });
        });

    it("写しに局面があれば、押すだけで盤に並び、元に戻せる", async () => {
        readText.mockResolvedValueOnce(OPENED);
        render(<Screen />);
        await paste();
        expect(board?.position.board["7f"]).toMatchObject({ type: "P", owner: "sente" });
        expect(searched()).toEqual([OPENED.split(" ")[0]]);
        expect(screen.queryByRole("textbox")).toBeNull();
        fireEvent.click(undo());
        expect(count("P")).toBe(0);
        expect(actions.open).not.toHaveBeenCalled();
    });

    it("Ctrl+V でも並び、選んでいた駒を放す", async () => {
        render(<Screen />);
        await hirate();
        await press("2h");
        expect(board?.selectedSquare).toBe("2h");
        await key("position startpos moves 7g7f");
        expect(board?.position.board["7f"]).toMatchObject({ type: "P" });
        expect(board?.selectedSquare).toBeNull();
        expect(actions.open).not.toHaveBeenCalled();
    });

    it.each([
        ["幅のある画面", bookLayout(1280, 800)],
        ["スマホ", bookLayout(390, 664)],
    ])("%sで写しを読めなければ、貼る欄を出す", async (_, layout) => {
        readText.mockRejectedValueOnce(new Error("denied"));
        render(<Screen layout={layout} />);
        await paste();
        screen.getByRole("dialog", { name: t("bookPage.place.paste") });
        const input = screen.getByRole("textbox", { name: t("bookPage.place.pastePlaceholder") });
        fireEvent.change(input, { target: { value: OPENED } });
        await act(async () => void fireEvent.click(button(t("bookPage.place.pasteSubmit"))));
        expect(board?.position.board["7f"]).toMatchObject({ type: "P" });
        expect(actions.open).not.toHaveBeenCalled();
    });

    it("途中に指せない手のある棋譜は、その手前の局面を並べて、止まった手を知らせる", async () => {
        readText.mockResolvedValueOnce("position startpos moves 7g7f 3c3e 2g2f");
        render(<Screen />);
        await paste();
        expect(board?.position.board["7f"]).toMatchObject({ type: "P" });
        expect(board?.position.board["2g"]).toMatchObject({ type: "P" });
        expect(actions.notify).toHaveBeenCalledWith({
            message: t("bookPage.line.illegal", { n: 2, move: "☖3五歩" }),
        });
    });

    it("写しを読んでいる間に欄を離れたら、戻った盤を替えず、貼る欄も出さない", async () => {
        for (const text of [OPENED, ""]) {
            const { promise, resolve } = deferred<string>();
            readText.mockReturnValueOnce(promise);
            const { rerender, unmount } = render(<Screen />);
            await paste();
            rerender(<Screen shown={false} />);
            await act(async () => resolve(text));
            expect(screen.queryByRole("textbox")).toBeNull();
            rerender(<Screen />);
            expect(count("P")).toBe(0);
            unmount();
        }
    });

    it("貼る欄を出したまま欄を離れたら、貼る欄も閉じる", async () => {
        const layout = bookLayout(390, 664);
        const { rerender } = render(<Screen layout={layout} />);
        await key("今日の天気");
        screen.getByRole("textbox");
        rerender(<Screen layout={layout} shown={false} />);
        await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
    });

    it("読めない字を貼ったら、並べた駒を残して、欄に理由を書く", async () => {
        render(<Screen />);
        await hirate();
        await key("今日の天気");
        screen.getByRole("dialog", { name: t("bookPage.place.paste") });
        expect(screen.getByRole("alert").textContent).toBe(t("bookPage.give.unreadable"));
        expect(count("P")).toBe(18);
    });
});

it("欄を閉じても、並べた駒と見つかった局面が残り、探し直さない", async () => {
    vi.mocked(book.placed).mockResolvedValue({ matched: 77, positions: [at(["2g2f"])] });
    const { rerender } = render(<Screen />);
    await hirate();
    rerender(<Screen shown={false} />);
    expect(board).toBeNull();
    rerender(<Screen />);
    expect(count("P")).toBe(18);
    screen.getByText("77");
    expect(book.placed).toHaveBeenCalledTimes(1);
});

it("スマホでは見つかった数だけを出し、押すと一覧を開く", async () => {
    vi.mocked(book.placed).mockResolvedValue({ matched: 77, positions: [at(["2g2f"])] });
    render(<Screen layout={bookLayout(390, 664)} />);
    const found = () => button(new RegExp(`^${t("bookPage.place.found")}`));
    expect(found().disabled).toBe(true);
    await hirate();
    expect(found().textContent).toContain("77");
    expect(screen.queryByText(/1手目/)).toBeNull();
    fireEvent.click(found());
    screen.getByRole("dialog", { name: t("bookPage.place.found") });
    button(/^1手目/);
    await act(async () => void fireEvent.keyDown(window, { key: "z", ctrlKey: true }));
    expect(screen.queryByRole("dialog")).toBeNull();
});

it("スマホで探せなかったら、一覧を開かせずに、その場で知らせる", async () => {
    vi.mocked(book.placed)
        .mockRejectedValueOnce(new Error("read"))
        .mockResolvedValue({ matched: 77, positions: [at(["2g2f"])] });
    render(<Screen layout={bookLayout(390, 664)} />);
    await hirate();
    expect(screen.getByRole("alert").textContent).toBe(t("bookPage.place.failed"));
    await act(async () => void fireEvent.click(button(t("bookPage.similar.retry"))));
    expect(button(new RegExp(`^${t("bookPage.place.found")}`)).textContent).toContain("77");
});

it("スマホで一覧を開いたまま探せなくなったら、一覧を引っ込めて知らせ、読めたら一覧に戻す", async () => {
    vi.mocked(book.placed).mockResolvedValueOnce({ matched: 77, positions: [at(["2g2f"])] });
    const layout = bookLayout(390, 664);
    const { rerender } = render(<Screen layout={layout} />);
    await hirate();
    fireEvent.click(button(new RegExp(`^${t("bookPage.place.found")}`)));
    vi.mocked(book.placed).mockRejectedValue(new Error("gone"));
    const { additions } = book.getState();
    const changed = vi.spyOn(book, "getState");
    changed.mockReturnValue({ ...book.getState(), additions: { ...additions } });
    await act(async () => rerender(<Screen layout={layout} failure="gone" />));
    const list = () => screen.queryByRole("dialog", { name: t("bookPage.place.found") });
    expect(list()).toBeNull();
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain(t("bookPage.moves.unreadable"));
    expect(document.activeElement).toBe(alert.parentElement);
    vi.mocked(book.placed).mockResolvedValue({ matched: 77, positions: [at(["2g2f"])] });
    changed.mockReturnValue({ ...book.getState(), additions: { ...additions } });
    await act(async () => rerender(<Screen layout={layout} />));
    expect(list()).toBeTruthy();
    changed.mockRestore();
});

it("スマホで読めなくなった後は、次の盤を探す間も、知らせを一覧のボタンに戻さない", async () => {
    const next = deferred<PlacedResult>();
    vi.mocked(book.placed)
        .mockRejectedValueOnce(new Error("gone"))
        .mockReturnValueOnce(next.promise);
    render(<Screen layout={bookLayout(390, 664)} failure="gone" />);
    await hirate();
    const alert = screen.getByRole("alert");
    await press("7g");
    await press("7f");
    expect(book.placed).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("alert")).toBe(alert);
    await act(async () => next.resolve({ matched: 77, positions: [at(["2g2f"])] }));
    expect(screen.queryByRole("alert")).toBeNull();
    button(new RegExp(`^${t("bookPage.place.found")}`));
});

it("スマホで似た局面だけが見つかったら、0 とは書かずに、その数を出す", async () => {
    vi.mocked(book.placed).mockResolvedValue({ matched: 0, positions: [at(["2g2f"])] });
    render(<Screen layout={bookLayout(390, 664)} />);
    await hirate();
    const near = button(new RegExp(`^${t("bookPage.similar.title")}`));
    expect(near.textContent).toContain("1");
    fireEvent.click(near);
    screen.getByRole("dialog", { name: t("bookPage.similar.title") });
    screen.getByText(t("bookPage.place.near"));
});
