import type {
    BookClient,
    BookErrorCode,
    BookState,
    ExportEstimate,
    ExportProgress,
    ExportResult,
    OpenBook,
    RecentBook,
} from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState, useSyncExternalStore } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createTestBook, HIRATE, testGroup } from "../book-test-support";
import { bookLayout } from "../layout";
import { type BookPanel, startView } from "../view";
import { type BookViewer, BookViewerContext, type Notice } from "../viewer/context";
import { ExportPanel } from "./ExportPanel";
import { useBookExport } from "./useBookExport";

vi.mock("@tanstack/react-router", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@tanstack/react-router")>()),
    useBlocker: vi.fn(),
}));

const isOutdated = vi.hoisted(() => vi.fn(async () => false));
vi.mock("../outdated", () => ({ isOutdated }));

let handheld = false;
beforeEach(() => {
    vi.stubGlobal("matchMedia", () => ({
        matches: handheld,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
    }));
});
afterEach(() => {
    cleanup();
    handheld = false;
    vi.unstubAllGlobals();
});

const LINE = { start: HIRATE, startPly: 0, moves: [] };
const groupsOf = (...ids: string[]) =>
    ids.map((id) =>
        testGroup({
            id,
            steps: [{ sfen: HIRATE, ply: 0, usi: "7g7f", value: 40, depth: 20 }],
            line: LINE,
        }),
    );
const ESTIMATE: ExportEstimate = {
    method: "full",
    positions: 2_330_000,
    memoryBytes: 1_700_000_000,
    storageBytes: 2_500_000_000,
    seconds: 200,
    blocked: null,
};
const RESULT = {
    file: new File(["merged"], "a-merged.ybb"),
    stamp: "stamp",
    method: "full",
    positions: 2_330_005,
    moves: 1,
    changedValues: 1234,
    changedMoves: 56,
    seconds: 133,
} as unknown as ExportResult;
const fail = (code: BookErrorCode, position?: string) =>
    Object.assign(new Error(code), { name: "BookError", code, position });

interface SetupOptions {
    added?: string[];
    estimate?: Partial<ExportEstimate>;
    recent?: Partial<RecentBook>[];
}

function setup({ added = ["first"], estimate = {}, recent = [] }: SetupOptions = {}) {
    const { book, setState } = createTestBook({});
    const additions = (...ids: string[]): Partial<BookState> => ({
        additions: { ...book.getState().additions, groups: groupsOf(...ids), moves: ids.length },
    });
    setState({ positions: 2_330_000, ...additions(...added) });

    let job: { resolve(result: ExportResult): void; reject(error: Error): void };
    let report: (progress: ExportProgress) => void = () => undefined;
    const cancel = vi.fn(() => job.reject(new DOMException("", "AbortError")));
    const startExport = vi.fn(() => {
        const result = new Promise<ExportResult>((resolve, reject) => {
            job = { resolve, reject };
        });
        return {
            result,
            onProgress(listener: typeof report) {
                report = listener;
                return () => undefined;
            },
            cancel,
        };
    });
    const opened: OpenBook = Object.assign(createTestBook({}).book, {
        additions: { inherit: vi.fn(async (_from: string, _after?: string) => 1) },
    });
    Object.assign(book, {
        id: "mine",
        name: "my book.ybb",
        estimateExport: vi.fn(async () => ({ ...ESTIMATE, ...estimate })),
        startExport,
    });
    const kept = { id: "kept" } as RecentBook;
    const client = {
        recent: vi.fn(async () => recent as RecentBook[]),
        keep: vi.fn(async () => kept),
        open: vi.fn(async () => opened),
        dismissUnfinishedExport: vi.fn(async () => undefined),
    } as unknown as BookClient;
    const actions = {
        notify: vi.fn<(notice: Notice) => void>(),
        openBook: vi.fn(async () => undefined),
        open: vi.fn(),
        closeBook: vi.fn(),
    };

    function Harness() {
        const [panel, setPanel] = useState<BookPanel>("export");
        const state = useSyncExternalStore(book.subscribe, book.getState);
        const viewer = {
            client,
            book,
            state,
            view: { ...startView(LINE), panel },
            layout: bookLayout(1280, 800),
            actions: { ...actions, setPanel },
        } as unknown as BookViewer;
        const exporting = useBookExport(viewer);
        return (
            <BookViewerContext value={viewer}>
                <output aria-label="percent">{exporting.percent}</output>
                <button type="button" onClick={() => setPanel("export")}>
                    reopen
                </button>
                {panel === "export" && <ExportPanel exporting={exporting} />}
            </BookViewerContext>
        );
    }
    render(<Harness />);
    return {
        book,
        client,
        opened,
        actions,
        startExport,
        add: (...ids: string[]) => act(async () => setState(additions(...ids))),
        report: (progress: ExportProgress) => act(async () => report(progress)),
        finish: () => act(async () => job.resolve(RESULT)),
        crash: (error: Error) => act(async () => job.reject(error)),
    };
}

const button = (name: string) => screen.getByRole("button", { name });
const press = (name: string) => act(async () => void fireEvent.click(button(name)));
const percentShown = () => screen.getByRole("status", { name: "percent" }).textContent;
const START = "新しい定跡を書き出す";

it("書き出しは欄を閉じても続き、終わったら知らせる", async () => {
    const { report, finish, actions } = setup();
    await screen.findByText(/約1\.6 GB/);
    await press(START);
    await report({ phase: "solve", method: "full", done: 1, total: 5 });
    const solving = screen.getByText(t("bookPage.export.stage.solve"));
    expect(solving.closest("[aria-current=step]")).not.toBeNull();
    const percent = percentShown();
    expect(Number(percent)).toBeGreaterThan(33);
    fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
    expect(screen.queryByText(t("bookPage.export.title"))).toBeNull();
    expect(percentShown()).toBe(percent);
    await finish();
    expect(actions.notify).toHaveBeenCalledTimes(1);
    await press("reopen");
    screen.getByText("1,234");
    screen.getByText("2分13秒");
});

it("中止すると始める前に戻り、もう一度始められる", async () => {
    const { startExport, actions } = setup();
    await press(START);
    await press(t("bookPage.export.cancel"));
    await press(START);
    expect(startExport).toHaveBeenCalledTimes(2);
    expect(actions.notify).not.toHaveBeenCalled();
});

it("ブラウザに残した定跡を開く前に、始めた後に足した手だけを写す", async () => {
    const { finish, add, client, opened, actions } = setup();
    await press(START);
    await add("first", "second");
    await finish();
    await press(t("bookPage.export.keep"));
    await press(t("bookPage.export.open"));
    const source = { kind: "recent", id: "kept" };
    expect(client.open).toHaveBeenCalledWith(source);
    expect(opened.additions.inherit).toHaveBeenCalledWith("mine", "stamp");
    expect(actions.openBook).toHaveBeenCalledWith(source, { keepView: true, left: 0 });
});

it("後から足した手を写せなければ、残した数を伝えて開く", async () => {
    const { finish, add, opened, actions } = setup();
    vi.mocked(opened.additions.inherit).mockRejectedValue(new Error("notSaved"));
    await press(START);
    await add("first", "second");
    await finish();
    await press(t("bookPage.export.keep"));
    await press(t("bookPage.export.open"));
    expect(actions.openBook).toHaveBeenCalledWith(
        { kind: "recent", id: "kept" },
        { keepView: true, left: 1 },
    );
});

it("できたことを、始める前からある所で読み上げる", async () => {
    const { finish } = setup();
    const [status] = screen.getAllByRole("status").filter(({ className }) => className);
    expect(status.textContent).toBe("");
    await press(START);
    await finish();
    expect(status.textContent).toBe(t("bookPage.export.made"));
});

it("版が替わって動かなければ、読み込み直すボタンだけにする", async () => {
    isOutdated.mockResolvedValueOnce(true);
    const { crash } = setup();
    await press(START);
    await crash(fail("crashed"));
    expect(screen.getByRole("alert").textContent).toBe(t("bookPage.viewer.outdated"));
    button(t("bookPage.viewer.reload"));
    expect(screen.queryByRole("button", { name: START })).toBeNull();
});

it("足した手が増えていなければ、写さずに開く", async () => {
    const { finish, client, actions } = setup();
    await press(START);
    await finish();
    await press(t("bookPage.export.keep"));
    await press(t("bookPage.export.open"));
    expect(client.open).not.toHaveBeenCalled();
    expect(actions.openBook).toHaveBeenCalledTimes(1);
});

it("メモリが足りなければコマンドを選んだ状態にし、足した手を変えたら元へ戻す", async () => {
    const { crash, add } = setup();
    await press(START);
    await crash(fail("tooLittleMemory"));
    await screen.findByText(/必要 約1\.6 GB/);
    expect(screen.getByRole("alert").textContent).toContain(t("bookPage.export.failure.memory"));
    expect(screen.queryByRole("button", { name: START })).toBeNull();
    screen.getByText('book_merge --base "my book.ybb"', { exact: false });
    await add("first", "second");
    expect(screen.queryByRole("alert")).toBeNull();
    button(START);
});

it("指の端末でメモリが足りなければ、足した手の保存を主ボタンにする", async () => {
    handheld = true;
    const { crash } = setup();
    await press(START);
    await crash(fail("tooLittleMemory"));
    button(t("bookPage.export.saveAdded"));
    expect(screen.queryByText(/book_merge/)).toBeNull();
});

it("千日手で決められなければ、その局面へ移れる", async () => {
    const { crash, actions } = setup();
    await press(START);
    await crash(fail("mutualCheck", HIRATE));
    await press(t("bookPage.export.showPosition"));
    expect(actions.open).toHaveBeenCalledWith({ start: HIRATE, startPly: 0, moves: [] }, "book");
});

it("空きが足りず、ブラウザに残した定跡があれば、その一覧へ案内する", async () => {
    const { actions } = setup({
        estimate: { blocked: "tooLittleStorage" },
        recent: [{ id: "old", stored: true }],
    });
    fireEvent.click(await screen.findByRole("button", { name: t("bookPage.export.showStored") }));
    expect(actions.closeBook).toHaveBeenCalled();
    expect(screen.getByRole("radio", { name: /このブラウザ/ })).toHaveProperty("disabled", true);
});

it("大きすぎれば始める前に伝え、コマンドの手順を出す", async () => {
    setup({ estimate: { blocked: "tooLarge", memoryBytes: 5 * 2 ** 30 } });
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(t("bookPage.export.failure.tooLarge"));
    expect(alert.textContent).toContain("5.0 GB");
    expect(screen.getByRole("radio", { name: /このブラウザ/ })).toHaveProperty("disabled", true);
    screen.getByText(/^cargo install /);
    screen.getByText(/^book_merge --base /);
});

it("保存先の空きが足りなければ、理由と必要な量を出し、別の場所に保存できる", async () => {
    const write = vi.fn(async () => {
        throw new DOMException("", "QuotaExceededError");
    });
    vi.stubGlobal("showSaveFilePicker", async () => ({
        getFile: async () => ({ size: 1 }),
        createWritable: async () => new WritableStream({ write }),
    }));
    const { finish } = setup();
    await press(START);
    await finish();
    await press(t("bookPage.export.save"));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(t("bookPage.export.failure.full"));
    write.mockResolvedValue(undefined as never);
    await press(t("bookPage.export.saveElsewhere"));
    await screen.findByRole("button", { name: t("bookPage.export.open") });
    expect(screen.queryByRole("alert")).toBeNull();
});

it("前の書き出しが途中で閉じられていたら 1 度だけ知らせ、押すと始める", async () => {
    const { actions, startExport, client } = setup({
        recent: [{ id: "mine", unfinishedExport: true }],
    });
    await screen.findByText(t("bookPage.export.failure.unfinished"));
    expect(client.dismissUnfinishedExport).toHaveBeenCalledWith("mine");
    const [notice] = actions.notify.mock.calls[0];
    await act(async () => notice.action?.onSelect());
    expect(startExport).toHaveBeenCalledTimes(1);
});

it("足した手が無くても、評価値を伝え直せる", async () => {
    const { startExport } = setup({ added: [] });
    screen.getByText(t("bookPage.export.addedNone"));
    await press(t("bookPage.export.startValues"));
    expect(startExport).toHaveBeenCalled();
});
