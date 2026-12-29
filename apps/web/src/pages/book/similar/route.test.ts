import { t } from "@shogi/i18n";
import { expect, it, vi } from "vitest";
import { createTestBook, HIRATE } from "../book-test-support";
import { startView } from "../view";
import type { BookViewer } from "../viewer/context";
import { openInBook } from "./route";

it.each([
    [null, 1],
    // 開き直すボタンは、欄の側に出る。
    ["gone", 0],
] as const)("定跡の失敗が %s のときに開けなければ、知らせは %i 回", async (failure, times) => {
    const { book } = createTestBook({});
    const actions = { open: vi.fn(), notify: vi.fn() };
    const viewer = {
        book: {
            ...book,
            getState: () => ({ ...book.getState(), failure }),
            route: async () => Promise.reject(new Error("read")),
        },
        view: startView({ start: HIRATE, startPly: 0, moves: [] }),
        actions,
    } as unknown as BookViewer;
    await openInBook(viewer, HIRATE, "image", () => true);
    const told = { message: t("bookPage.place.failed") };
    expect(actions.notify.mock.calls).toEqual(Array(times).fill([told]));
    expect(actions.open).not.toHaveBeenCalled();
});

it("手順が届く前に、開かせた盤が替わっていたら、開かず、失敗も知らせない", async () => {
    const { book } = createTestBook({});
    const actions = { open: vi.fn(), notify: vi.fn() };
    const line = { start: HIRATE, startPly: 0, moves: [] };
    const route = vi.fn().mockResolvedValueOnce({ line, mirrored: false });
    route.mockRejectedValueOnce(new Error("read"));
    const viewer = { book: { ...book, route }, view: startView(line), actions };
    for (const _ of [1, 2]) {
        await openInBook(viewer as unknown as BookViewer, HIRATE, "image", () => false);
    }
    expect(route).toHaveBeenCalledTimes(2);
    expect(actions.open).not.toHaveBeenCalled();
    expect(actions.notify).not.toHaveBeenCalled();
});
