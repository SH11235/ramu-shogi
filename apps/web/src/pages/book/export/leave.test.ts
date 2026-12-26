import type { BookClient, ExportJob, ExportResult, OpenBook } from "@shogi/book-client";
import { beforeEach, expect, it, vi } from "vitest";
import { confirmDialog } from "../../../components/AppDialogs";
import { createTestBook } from "../book-test-support";
import { exportStoreOf } from "./exportStore";
import { confirmLeaveExport } from "./leave";

vi.mock("../../../components/AppDialogs", () => ({ confirmDialog: vi.fn() }));
beforeEach(() => void vi.mocked(confirmDialog).mockReset());

function setup() {
    let finish: (result: ExportResult) => void = () => undefined;
    const job: ExportJob = {
        result: new Promise((resolve) => {
            finish = resolve;
        }),
        onProgress: () => () => undefined,
        cancel: vi.fn(),
    };
    const book: OpenBook = Object.assign(createTestBook({}).book, { startExport: () => job });
    const client = { keep: async () => ({ id: "kept" }) } as unknown as BookClient;
    const store = exportStoreOf(book, client);
    return { book, job, store, finish: () => finish({ file: new File([], "a") } as ExportResult) };
}

it("書き出していなければ尋ねない", async () => {
    const { book } = setup();
    expect(await confirmLeaveExport(book)).toBe(true);
    expect(confirmDialog).not.toHaveBeenCalled();
});

it("書き出しの途中で離れるなら止め、とどまるなら続ける", async () => {
    const { book, job, store } = setup();
    void store.start();
    vi.mocked(confirmDialog).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    expect(await confirmLeaveExport(book)).toBe(false);
    expect(job.cancel).not.toHaveBeenCalled();
    expect(await confirmLeaveExport(book)).toBe(true);
    expect(job.cancel).toHaveBeenCalled();
});

it("できた定跡をどこかに置いたら、もう尋ねない", async () => {
    const { book, store, finish } = setup();
    const started = store.start();
    finish();
    await started;
    vi.mocked(confirmDialog).mockResolvedValue(false);
    expect(await confirmLeaveExport(book)).toBe(false);
    await store.keep();
    expect(await confirmLeaveExport(book)).toBe(true);
});
