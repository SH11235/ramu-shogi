import { setNoticeSpace } from "@shogi/ui/components/book/noticeSpace";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createTestBook, HIRATE } from "../book-test-support";
import { type BookLayout, bookLayout } from "../layout";
import { SimilarAskProvider } from "../similar/ask";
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
const client = { ...book, similar: async () => undefined };

interface Shown {
    layout?: BookLayout;
    panel?: BookPanel;
    moves?: string[];
}

function show(
    start: string,
    { layout = bookLayout(1280, 800), panel = "moves", moves = [] }: Shown = {},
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
            actions: {},
            setBoardMarks: () => undefined,
            setPreview: () => undefined,
        } as unknown as BookViewer;
        return (
            <BookViewerContext value={viewer}>
                <SimilarAskProvider>
                    <MovesArea analysis={{ reading: false } as never} exporting={false} />
                </SimilarAskProvider>
            </BookViewerContext>
        );
    }
    render(<Page />);
}

it("定跡にある局面からは、手順を並べる", async () => {
    show(HIRATE);
    await screen.findByRole("button", { name: "1手目 1位 2六歩" });
    expect(screen.getByRole("heading", { name: "手順" })).toBeTruthy();
});

it("手が 1 つも無い手順は、見出しだけを残さない", async () => {
    show(UNKNOWN);
    await screen.findByText("近い局面は定跡にありません");
    expect(screen.queryByRole("heading", { name: "手順" })).toBeNull();
});

describe("スマホでは、押すまで残る知らせが隠す分だけ、送れる所を低くする", () => {
    const layout = bookLayout(390, 844);
    const height = () => {
        const scrollers = document.querySelectorAll<HTMLElement>("[data-kifu-scroll]");
        return Number.parseFloat(scrollers[scrollers.length - 1].style.height) * 16;
    };
    function expectLowered() {
        const before = height();
        act(() => setNoticeSpace(72));
        expect(height()).toBe(before - 72);
        act(() => setNoticeSpace(0));
        expect(height()).toBe(before);
    }

    it("候補手と手順", async () => {
        show(HIRATE, { layout });
        expect(height()).toBe(layout.movesHeight);
        expectLowered();
    });

    it("ほかの手数の候補", async () => {
        show(HIRATE, { layout, moves: ["2g2f"] });
        fireEvent.click(await screen.findByRole("button", { name: "1手目 ほか2" }));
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
        act(() => setNoticeSpace(72));
        expect(height()).toBe(low.movesHeight);
        act(() => setNoticeSpace(0));
    });
});
