import { cleanup, renderHook } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { HIRATE } from "../book-test-support";
import { walkLine } from "../positions";
import { openLine, startView } from "../view";
import { type BookViewer, BookViewerContext } from "../viewer/context";
import { useCutNotice, useRecordOutcome } from "./useConclusion";

afterEach(cleanup);

const LINE = { start: HIRATE, startPly: 0, moves: ["2g2f", "9c9d"] };

/** 3 手目の反則で止めた棋譜。`book` は、手数ごとの候補手。 */
function show(book: string[], given: string) {
    const first = startView({ ...LINE, moves: [] });
    const { view } = openLine(first, LINE, "kifu", { ply: 1, cut: { usi: "P*2e" } });
    const notify = vi.fn();
    const shown = { ...view, given, opened: { ...view.opened, given } };
    const line = walkLine(LINE).map((point, i) => ({
        ...point,
        known: book[i] !== undefined,
        moves: book[i] ? [{ usi: book[i] }] : [],
    })) as unknown as BookViewer["line"];
    function wrapper({ children }: PropsWithChildren) {
        const record = useRecordOutcome(shown, line);
        const viewer = { view: shown, line, record, actions: { notify } } as unknown as BookViewer;
        return <BookViewerContext value={viewer}>{children}</BookViewerContext>;
    }
    renderHook(useCutNotice, { wrapper });
    return notify;
}

it("結論が定跡を外れた手のことを書いていれば、反則で止めたことを、棋譜ごとに 1 度だけ知らせる", () => {
    const notify = show(["2g2f", "8c8d"], "外れた棋譜");
    expect(notify).toHaveBeenCalledExactlyOnceWith({
        message: "3手目 ☗2五歩打 は反則なので、2手目までを開きました",
    });
    cleanup();
    expect(show(["2g2f", "8c8d"], "外れた棋譜")).not.toHaveBeenCalled();
    expect(show(["2g2f", "8c8d"], "別の棋譜")).toHaveBeenCalledOnce();
});

it("結論が反則のことを書いていれば、重ねて知らせない", () => {
    expect(show(["2g2f", "9c9d", "2f2e"], "定跡の中の棋譜")).not.toHaveBeenCalled();
});
