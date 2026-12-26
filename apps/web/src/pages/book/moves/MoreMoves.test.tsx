import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { createTestBook, HIRATE } from "../book-test-support";
import { bookLayout } from "../layout";
import { useBookLine } from "../useBookLine";
import { startView } from "../view";
import { type BookViewer, BookViewerContext } from "../viewer/context";
import { useBookKeys } from "../viewer/useBookKeys";
import { MoreMoves } from "./MoreMoves";

vi.mock("@tanstack/react-router", () => ({ useBlocker: () => undefined }));

const { book } = createTestBook({ "": "2g2f:44 7g7f:40", "2g2f": "8c8d:38 3c3d:41" });
const VIEW = startView({ start: HIRATE, startPly: 0, moves: ["2g2f"] }, 1);

it("開いている間のキーは、後ろの局面でなく、出している候補手に効く", async () => {
    const actions = { choose: vi.fn(), goTo: vi.fn() };
    const onAnalysis = vi.fn();
    function Page() {
        const state = book.getState();
        const viewer = {
            ...useBookLine(book, VIEW, state.additions),
            book,
            state,
            view: VIEW,
            layout: bookLayout(1280, 800),
            actions,
            setPreview: () => undefined,
        } as unknown as BookViewer;
        useBookKeys(viewer, { disabled: false, onAnalysis, onHelp: vi.fn() });
        return (
            <BookViewerContext value={viewer}>
                <MoreMoves ply={1} height={400} onClose={() => undefined} />
            </BookViewerContext>
        );
    }
    render(<Page />);
    await screen.findByRole("button", { name: /^7六歩/ });
    const press = (key: string) => fireEvent.keyDown(document.activeElement as Element, { key });
    press("ArrowLeft");
    press(" ");
    expect(actions.goTo).not.toHaveBeenCalled();
    expect(onAnalysis).not.toHaveBeenCalled();
    press("2");
    expect(actions.choose.mock.calls).toEqual([["7g7f", 0]]);
});
