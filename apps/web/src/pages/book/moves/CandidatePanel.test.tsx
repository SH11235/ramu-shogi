import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { createTestBook, HIRATE } from "../book-test-support";
import { bookLayout, rem } from "../layout";
import { useBookLine } from "../useBookLine";
import { startView } from "../view";
import { type BookViewer, BookViewerContext } from "../viewer/context";
import { CandidatePanel, type OpenedMoves } from "./CandidatePanel";
import { UnreadableBook } from "./UnreadableBook";

afterEach(() => vi.unstubAllGlobals());

const VIEW = startView({ start: HIRATE, startPly: 0, moves: [] });

interface PageProps {
    book: ReturnType<typeof createTestBook>["book"];
    loading?: boolean;
    choose?: (usi: string) => void;
}

function Page({ book, loading = false, choose = () => undefined }: PageProps) {
    const [opened, setOpened] = useState<OpenedMoves | null>(null);
    const state = book.getState();
    const found = useBookLine(book, VIEW, state.additions);
    const at = found.current;
    const viewer = {
        ...found,
        loading,
        book,
        state,
        view: VIEW,
        layout: bookLayout(1280, 800),
        actions: { choose },
        setPreview: () => undefined,
    } as unknown as BookViewer;
    return (
        <BookViewerContext value={viewer}>
            <CandidatePanel
                at={at}
                next={null}
                played={null}
                height={400}
                opened={opened}
                onOpen={() => setOpened({ sfen: at.sfen, reveals: true })}
            />
        </BookViewerContext>
    );
}

it("読み込んでいる間は、前の局面の手をキーで選べない", async () => {
    const { book } = createTestBook({ "": "2g2f:44 7g7f:40" });
    const choose = vi.fn();
    const { rerender } = render(<Page book={book} loading choose={choose} />);
    fireEvent.click(await screen.findByRole("button", { name: /^2六歩/ }));
    expect(choose).not.toHaveBeenCalled();
    rerender(<Page book={book} choose={choose} />);
    fireEvent.click(screen.getByRole("button", { name: /^2六歩/ }));
    expect(choose).toHaveBeenCalledWith("2g2f");
});

const NAMES = ["2六歩", "7六歩", "1六歩", "9六歩", "5六歩"];
const names = () =>
    screen.getAllByRole("button").map((row) => row.getAttribute("aria-label")?.split(",")[0]);

it("最善に近い手だけを出し、「ほか n」を押すと、残りがその下に続く", async () => {
    const { book } = createTestBook({ "": "2g2f:44 7g7f:40 1g1f:14 9g9f:13 5g5f:0" });
    render(<Page book={book} />);
    fireEvent.click(await screen.findByRole("button", { name: "1手目 ほか2" }));
    expect(names()).toEqual(NAMES);
});

it("欄の高さは、出している行の分だけにする", async () => {
    const { book } = createTestBook({ "": "2g2f:44" });
    render(<Page book={book} />);
    await screen.findByRole("button", { name: /^2六歩/ });
    const scroller = screen.getByRole("list").parentElement;
    expect(scroller?.style.height).toBe(rem(bookLayout(1280, 800).moveRow));
});

it.each([
    ["unsorted", "並べ替えていない大きな定跡は開けない", "別のファイルを選ぶ", { kind: "file" }],
    ["gone", "定跡ファイルを読めなくなりました", "選び直す", { kind: "recent", id: "mine" }],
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
