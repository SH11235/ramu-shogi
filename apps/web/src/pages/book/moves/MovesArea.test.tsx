import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { createTestBook, HIRATE } from "../book-test-support";
import { bookLayout } from "../layout";
import { SimilarAskProvider } from "../similar/ask";
import { useBookLine } from "../useBookLine";
import { startView } from "../view";
import { type BookViewer, BookViewerContext } from "../viewer/context";
import { MovesArea } from "./MovesArea";

vi.mock("@tanstack/react-router", () => ({ useBlocker: () => undefined }));

const UNKNOWN = HIRATE.replace("9/PPPPPPPPP", "P8/1PPPPPPPP");
const { book } = createTestBook({ "": "2g2f:44" });
const client = { ...book, similar: async () => undefined };

function show(start: string) {
    const view = startView({ start, startPly: 0, moves: [] });
    function Page() {
        const state = book.getState();
        const viewer = {
            ...useBookLine(book, view, state.additions),
            book: client,
            state,
            view,
            layout: bookLayout(1280, 800),
            actions: {},
            setBoardMarks: () => undefined,
            setPreview: () => undefined,
        } as unknown as BookViewer;
        return (
            <BookViewerContext value={viewer}>
                <SimilarAskProvider>
                    <MovesArea analysis={{} as never} exporting={false} />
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
    await screen.findByText("近い局面は定跡に無い");
    expect(screen.queryByRole("heading", { name: "手順" })).toBeNull();
});
