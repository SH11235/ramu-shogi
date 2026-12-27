import { setNoticeSpace } from "@shogi/ui/components/book/noticeSpace";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestBook, HIRATE } from "../book-test-support";
import { type BookLayout, bookLayout } from "../layout";
import { SimilarAskProvider } from "../similar/ask";
import { useTreeView } from "../tree/useTreeView";
import { useBookLine } from "../useBookLine";
import { type BookPanel, startView } from "../view";
import { type BookViewer, BookViewerContext } from "../viewer/context";
import { MovesArea } from "./MovesArea";

vi.mock("@tanstack/react-router", () => ({ useBlocker: () => undefined }));
vi.mock("../analyze/useBookReader", () => ({
    useBookReader: () => ({ readings: new Map(), ready: true, trouble: null }),
}));

const UNKNOWN = HIRATE.replace("9/PPPPPPPPP", "P8/1PPPPPPPP");
const { book } = createTestBook({
    "": "2g2f:44 7g7f:40 1g1f:30 9g9f:20 5g5f:10 3g3f:0",
    "2g2f": "8c8d:44",
});
const analysis = { reading: false, toggle: () => undefined } as never;
const client = { ...book, similar: async () => undefined };

interface Shown {
    layout?: BookLayout;
    panel?: BookPanel;
    moves?: string[];
    actions?: Partial<BookViewer["actions"]>;
}

const headings = () => screen.getAllByRole("heading").map(({ textContent }) => textContent);

function show(
    start: string,
    { layout = bookLayout(1280, 800), panel = "moves", moves = [], actions = {} }: Shown = {},
) {
    const view = { ...startView({ start, startPly: 0, moves }, moves.length), panel };
    function Page() {
        const state = book.getState();
        const viewer = {
            ...useBookLine(book, view, state.additions),
            book: client,
            state,
            view,
            layout,
            actions,
            setBoardMarks: () => undefined,
            setPreview: () => undefined,
        } as unknown as BookViewer;
        return (
            <BookViewerContext value={viewer}>
                <SimilarAskProvider>
                    <MovesArea analysis={analysis} exporting={false} tree={useTreeView(HIRATE)} />
                </SimilarAskProvider>
            </BookViewerContext>
        );
    }
    render(<Page />);
}

beforeEach(() => localStorage.clear());

it("次の手の欄と棋譜の欄を並べる", async () => {
    show(HIRATE);
    await screen.findByRole("button", { name: "1手目 ☗2六歩 評価値 +44" });
    expect(headings()).toEqual(["次の手 ☗先手", "棋譜"]);
});

it("棋譜の「ほか n」を押すと、1 手前の局面の候補を全部出す", async () => {
    const goTo = vi.fn();
    show(HIRATE, { moves: ["2g2f"], actions: { goTo } });
    fireEvent.click(await screen.findByRole("button", { name: "1手目 ほか5" }));
    expect(goTo).toHaveBeenCalledWith(0);
});

it("ツリーにすると、同じ見出しの下に木を出し、棋譜の欄は出さない", async () => {
    show(HIRATE);
    await screen.findByRole("button", { name: /^2六歩/ });
    fireEvent.click(screen.getByRole("button", { name: "ツリー" }));
    expect(headings()).toEqual(["次の手 ☗先手"]);
    expect(screen.getByRole("button", { name: "表" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "検討する" })).toBeTruthy();
    expect(await screen.findByRole("button", { name: /^1手目 2六歩/ })).toBeTruthy();
});

it("定跡に無い局面だけの手順では、始まりの局面を棋譜に出す", async () => {
    show(UNKNOWN);
    await screen.findByText("近い局面は定跡に無い");
    expect(screen.getByRole("button", { name: /開始局面/, current: "step" })).toBeTruthy();
});

it("スマホでは、棋譜を次の手の欄に重ね、行を選んでも開いておく", async () => {
    const goTo = vi.fn();
    show(HIRATE, { layout: bookLayout(390, 664), moves: ["2g2f"], actions: { goTo } });
    fireEvent.click(await screen.findByRole("button", { name: "棋譜" }));
    const sheet = within(screen.getByRole("dialog", { name: "棋譜" }));
    fireEvent.click(await sheet.findByRole("button", { name: /^0手目 開始局面/ }));
    expect(goTo).toHaveBeenCalledWith(0);
    fireEvent.click(await sheet.findByRole("button", { name: "1手目 ほか5" }));
    expect(screen.queryByRole("dialog")).toBeNull();
});

describe("スマホでは、押すまで残る知らせが隠す分だけ、送れる所を低くする", () => {
    const layout = bookLayout(390, 844);
    const height = () => {
        const area = document.querySelector<HTMLElement>("section");
        return Number.parseFloat(area?.style.height ?? "") * 16;
    };
    function expectLowered() {
        const before = height();
        act(() => setNoticeSpace(72));
        expect(height()).toBe(before - 72);
        act(() => setNoticeSpace(0));
        expect(height()).toBe(before);
    }

    it("次の手", () => {
        show(HIRATE, { layout });
        expectLowered();
    });

    it("検討", async () => {
        show(HIRATE, { layout, panel: "analyze" });
        await screen.findByRole("heading", { name: "検討" });
        expectLowered();
    });

    it("ページを縦に送る低い窓では、低くしない", () => {
        const low = bookLayout(412, 430);
        show(HIRATE, { layout: low });
        const before = height();
        act(() => setNoticeSpace(72));
        expect(height()).toBe(before);
        act(() => setNoticeSpace(0));
    });
});
