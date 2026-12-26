import type { BookClient, ExportJob, ExportResult, OpenBook } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { beforeEach, expect, it, vi } from "vitest";
import { confirmDialog } from "../../../components/AppDialogs";
import { createTestBook } from "../book-test-support";
import { exportStoreOf } from "./exportStore";
import { abandonExport, confirmLeave } from "./leave";

vi.mock("../../../components/AppDialogs", () => ({ confirmDialog: vi.fn() }));
vi.mock("@shogi/ui/components/study-workspace/studyFile", () => ({ downloadBlobFile: vi.fn() }));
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
    const { book: opened, setState } = createTestBook({});
    const book: OpenBook = Object.assign(opened, { startExport: () => job });
    const client = {
        keep: async () => ({ id: "kept" }),
        discardExport: vi.fn(async () => undefined),
    } as unknown as BookClient;
    const store = exportStoreOf(book, client);
    const file = new File(["merged"], "a");
    return {
        book,
        setState,
        client,
        job,
        store,
        file,
        finish: () => finish({ file } as ExportResult),
    };
}

it("書き出していなければ尋ねない", async () => {
    const { book } = setup();
    expect(await confirmLeave(book)).toBe(true);
    expect(confirmDialog).not.toHaveBeenCalled();
});

it("書き出しの途中なら尋ね、離れたときに止めて、もう尋ねない", async () => {
    const { book, job, store } = setup();
    void store.start();
    vi.mocked(confirmDialog).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    expect(await confirmLeave(book)).toBe(false);
    expect(job.cancel).not.toHaveBeenCalled();
    expect(await confirmLeave(book)).toBe(true);
    // 次の定跡を開けなければ、そのまま続ける。
    expect(job.cancel).not.toHaveBeenCalled();
    abandonExport(book);
    expect(job.cancel).toHaveBeenCalled();
    expect(await confirmLeave(book)).toBe(true);
    expect(confirmDialog).toHaveBeenCalledTimes(2);
});

it("保存の途中で離れたら、書くのを止めて書きかけを残さない", async () => {
    const { book, client, store, finish, file } = setup();
    // 1 度に届くと、止める前に書き終わる。
    file.stream = () =>
        new ReadableStream({ pull: (controller) => controller.enqueue(new Uint8Array(8)) });
    let release = () => {};
    const write = vi.fn(
        () =>
            new Promise<void>((resolve) => {
                release = resolve;
            }),
    );
    const remove = vi.fn(async () => undefined);
    vi.stubGlobal("showSaveFilePicker", async () => ({
        getFile: async () => ({ size: 0 }),
        createWritable: async () => new WritableStream({ write }),
        remove,
    }));
    const started = store.start();
    finish();
    await started;
    const saving = store.save();
    vi.mocked(confirmDialog).mockResolvedValue(true);
    await vi.waitFor(() => expect(write).toHaveBeenCalled());
    expect(await confirmLeave(book)).toBe(true);
    abandonExport(book);
    release();
    await saving;
    expect(write).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalled();
    expect(store.get()).toEqual({ kind: "idle" });
    // 残さない結果の一時ファイルも消す。
    expect(client.discardExport).toHaveBeenCalled();
    vi.unstubAllGlobals();
});

it("足した手を残せていなければ尋ね、ファイルに保存していれば尋ねない", async () => {
    const { book, setState } = setup();
    const { additions } = book.getState();
    const group = { id: "a", addedAt: 5, steps: [], line: null, connected: true };
    setState({ additions: { ...additions, groups: [group], moves: 1, saved: false } });
    vi.mocked(confirmDialog).mockResolvedValue(false);
    expect(await confirmLeave(book)).toBe(false);
    setState({ additions: { ...book.getState().additions, savedToFileAt: 5 } });
    expect(await confirmLeave(book)).toBe(true);
    expect(confirmDialog).toHaveBeenCalledTimes(1);
});

it("できた定跡をどこかに置いたら、もう尋ねない", async () => {
    const { book, store, finish } = setup();
    const started = store.start();
    finish();
    await started;
    vi.mocked(confirmDialog).mockResolvedValue(false);
    expect(await confirmLeave(book)).toBe(false);
    await store.keep();
    expect(await confirmLeave(book)).toBe(true);
});

it("ダウンロードで渡しただけなら尋ね、保存できたと確かめたら尋ねない", async () => {
    const { book, store, finish } = setup();
    const started = store.start();
    finish();
    await started;
    await store.save();
    vi.mocked(confirmDialog).mockResolvedValue(false);
    expect(await confirmLeave(book)).toBe(false);
    expect(confirmDialog).toHaveBeenCalledWith(
        expect.objectContaining({ title: t("bookPage.export.leave.unsure") }),
    );
    store.confirmSaved();
    expect(await confirmLeave(book)).toBe(true);
});
