import type { BookClient, ExportJob, ExportResult, OpenBook } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { beforeEach, expect, it, vi } from "vitest";
import { confirmDialog, dismissDialog } from "../../../components/AppDialogs";
import { createTestBook, deferred } from "../book-test-support";
import { exportStoreOf } from "./exportStore";
import { abandonExport, confirmLeave } from "./leave";

vi.mock("../../../components/AppDialogs", () => ({
    confirmDialog: vi.fn(),
    dismissDialog: vi.fn(),
}));
vi.mock("@shogi/ui/components/study-workspace/studyFile", () => ({ downloadBlobFile: vi.fn() }));
beforeEach(() => void vi.mocked(confirmDialog).mockReset());

function setup() {
    const { promise, resolve, reject } = deferred<ExportResult>();
    const job: ExportJob = {
        result: promise,
        onProgress: () => () => undefined,
        cancel: vi.fn(),
    };
    const { book: opened, setState } = createTestBook({});
    const book: OpenBook = Object.assign(opened, { startExport: () => job });
    const client = {
        keep: async () => ({ id: "kept" }),
        discardExport: vi.fn(async () => undefined),
        settleExport: vi.fn(),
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
        finish: () => resolve({ file } as ExportResult),
        fail: () => reject(new Error("failed")),
    };
}

it("書き出していなければ尋ねない", async () => {
    const { book } = setup();
    expect(await confirmLeave(book)).toBeTruthy();
    expect(confirmDialog).not.toHaveBeenCalled();
});

it("書き出しの途中なら尋ね、離れたときに止めて、もう尋ねない", async () => {
    const { book, job, store } = setup();
    void store.start();
    vi.mocked(confirmDialog).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    expect(await confirmLeave(book)).toBeNull();
    expect(job.cancel).not.toHaveBeenCalled();
    expect(await confirmLeave(book)).toBeTruthy();
    // 次の定跡を開けなければ、そのまま続ける。
    expect(job.cancel).not.toHaveBeenCalled();
    abandonExport(book);
    expect(job.cancel).toHaveBeenCalled();
    expect(await confirmLeave(book)).toBeTruthy();
    expect(confirmDialog).toHaveBeenCalledTimes(2);
});

it("保存の途中で離れても、選んだ保存先へ書き終えてから結果を捨てる", async () => {
    const { book, client, store, finish } = setup();
    const { promise: written, resolve: release } = deferred<void>();
    const write = vi.fn(() => written);
    const close = vi.fn();
    vi.stubGlobal("showSaveFilePicker", async () => ({
        createWritable: async () => new WritableStream({ write, close }),
    }));
    const started = store.start();
    finish();
    await started;
    const saving = store.save();
    vi.mocked(confirmDialog).mockResolvedValue(true);
    await vi.waitFor(() => expect(write).toHaveBeenCalled());
    expect(await confirmLeave(book)).toBeTruthy();
    abandonExport(book);
    expect(store.get()).toEqual({ kind: "idle" });
    expect(client.discardExport).not.toHaveBeenCalled();
    release();
    await saving;
    expect(close).toHaveBeenCalled();
    expect(client.discardExport).toHaveBeenCalled();
    vi.unstubAllGlobals();
});

it("保存し終えたことと、保存できたと確かめたことを、端末の記録にも伝える", async () => {
    const { client, store, finish } = setup();
    vi.stubGlobal("showSaveFilePicker", async () => ({
        createWritable: async () => new WritableStream(),
    }));
    const started = store.start();
    finish();
    await started;
    await store.save();
    expect(client.settleExport).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();

    await store.save();
    expect(client.settleExport).toHaveBeenCalledTimes(1);
    store.confirmSaved();
    expect(client.settleExport).toHaveBeenCalledTimes(2);
});

/** 答えるまで待つ確認。取り下げると、とどまるのと同じ答えになる。 */
function waitForAnswer() {
    let answer: (ok: boolean) => void = () => undefined;
    vi.mocked(confirmDialog).mockImplementation(
        () =>
            new Promise((resolve) => {
                answer = resolve;
            }),
    );
    vi.mocked(dismissDialog).mockImplementation(() => answer(false));
    return (ok: boolean) => answer(ok);
}

it("尋ねている間に書き出しが終わったら、終わった後の文で尋ね直す", async () => {
    const { book, store, finish } = setup();
    const answer = waitForAnswer();
    const started = store.start();
    const leaving = confirmLeave(book);
    finish();
    await started;
    await vi.waitFor(() => expect(confirmDialog).toHaveBeenCalledTimes(2));
    expect(confirmDialog).toHaveBeenLastCalledWith(
        expect.objectContaining({ title: t("bookPage.export.leave.unsaved") }),
    );
    answer(false);
    expect(await leaving).toBeNull();
});

it("尋ねている間に失うものが無くなったら、尋ねるのをやめて離れる", async () => {
    const { book, store, fail } = setup();
    waitForAnswer();
    const started = store.start();
    const leaving = confirmLeave(book);
    fail();
    await started;
    expect(await leaving).toBeTruthy();
    expect(confirmDialog).toHaveBeenCalledTimes(1);
});

it("離れてよいと確かめた後は、新しく失うものが増えたときだけ尋ねる", async () => {
    const { book, setState, store } = setup();
    void store.start();
    vi.mocked(confirmDialog).mockResolvedValue(true);
    const agreed = await confirmLeave(book);
    expect(await confirmLeave(book, agreed ?? [])).toBeTruthy();
    expect(confirmDialog).toHaveBeenCalledTimes(1);
    const { additions } = book.getState();
    setState({ additions: { ...additions, unkept: true } });
    vi.mocked(confirmDialog).mockResolvedValue(false);
    expect(await confirmLeave(book, agreed ?? [])).toBeNull();
    expect(confirmDialog).toHaveBeenLastCalledWith(
        expect.objectContaining({ description: t("bookPage.export.leave.all") }),
    );
});

it("失う足した手があるときだけ尋ねる", async () => {
    const { book, setState } = setup();
    const { additions } = book.getState();
    setState({ additions: { ...additions, unkept: true } });
    vi.mocked(confirmDialog).mockResolvedValue(false);
    expect(await confirmLeave(book)).toBeNull();
    setState({ additions: { ...additions, saved: false, unkept: false } });
    expect(await confirmLeave(book)).toBeTruthy();
    expect(confirmDialog).toHaveBeenCalledTimes(1);
});

it("できた定跡をどこかに置いたら、もう尋ねない", async () => {
    const { book, store, finish } = setup();
    const started = store.start();
    finish();
    await started;
    vi.mocked(confirmDialog).mockResolvedValue(false);
    expect(await confirmLeave(book)).toBeNull();
    await store.keep();
    expect(await confirmLeave(book)).toBeTruthy();
});

it("ダウンロードで渡しただけなら尋ね、保存できたと確かめたら尋ねない", async () => {
    const { book, store, finish } = setup();
    const started = store.start();
    finish();
    await started;
    await store.save();
    vi.mocked(confirmDialog).mockResolvedValue(false);
    expect(await confirmLeave(book)).toBeNull();
    expect(confirmDialog).toHaveBeenCalledWith(
        expect.objectContaining({ title: t("bookPage.export.leave.unsure") }),
    );
    store.confirmSaved();
    expect(await confirmLeave(book)).toBeTruthy();
});
