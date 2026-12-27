import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { createTestBook, HIRATE } from "../book-test-support";
import { bookLayout } from "../layout";
import { useBookLine } from "../useBookLine";
import { startView } from "../view";
import { type BookViewer, BookViewerContext } from "../viewer/context";
import { UnreadableBook } from "./CandidateHeader";
import { CandidatePanel } from "./CandidatePanel";
import { PhoneMoves } from "./PhoneMoves";

afterEach(() => vi.unstubAllGlobals());

const { book } = createTestBook({ "": "2g2f:44 7g7f:40" });
const VIEW = startView({ start: HIRATE, startPly: 0, moves: [] });

it.each([
    ["幅の広い画面", 1280, 800, false],
    ["スマホ", 390, 664, true],
])("%sでも、読み込んでいる間は前の局面の手をキーで選べない", async (_, width, height, phone) => {
    const choose = vi.fn();
    function Page({ loading }: { loading: boolean }) {
        const state = book.getState();
        const found = useBookLine(book, VIEW, state.additions);
        const viewer = {
            ...found,
            loading,
            book,
            state,
            view: VIEW,
            layout: bookLayout(width, height),
            actions: { choose },
            setPreview: () => undefined,
        } as unknown as BookViewer;
        const shown = { at: found.current, next: null, played: null, height: 400 };
        return (
            <BookViewerContext value={viewer}>
                {phone ? (
                    <PhoneMoves {...shown} onMore={() => undefined} />
                ) : (
                    <CandidatePanel {...shown} />
                )}
            </BookViewerContext>
        );
    }
    const { rerender } = render(<Page loading />);
    fireEvent.click(await screen.findByRole("button", { name: /^2六歩/ }));
    expect(choose).not.toHaveBeenCalled();
    rerender(<Page loading={false} />);
    fireEvent.click(screen.getByRole("button", { name: /^2六歩/ }));
    expect(choose).toHaveBeenCalledWith("2g2f");
});

it.each([
    ["unsorted", "並べ替えていない大きな定跡は開けません", "別のファイルを選ぶ", { kind: "file" }],
    ["gone", "定跡ファイルを読めなくなった", "選び直す", { kind: "recent", id: "mine" }],
])("%s で読めなくなったら、理由に合うファイルの選び方を出す", async (code, text, label, source) => {
    const file = new File([], "b.db");
    const handle = { getFile: async () => file };
    vi.stubGlobal("showOpenFilePicker", async () => [handle]);
    const openBook = vi.fn();
    const viewer = { book: { id: "mine" }, failure: code, actions: { openBook } };
    render(
        <BookViewerContext value={viewer as unknown as BookViewer}>
            <UnreadableBook />
        </BookViewerContext>,
    );
    expect(screen.getByRole("alert").textContent).toContain(text);
    fireEvent.click(screen.getByRole("button", { name: label }));
    await vi.waitFor(() => expect(openBook).toHaveBeenCalled());
    expect(openBook.mock.calls[0][0]).toEqual({ ...source, file, handle });
});
