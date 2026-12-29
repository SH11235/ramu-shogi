import type {
    BookClient,
    BookError,
    BookErrorCode,
    BookState,
    ExportEstimate,
    ExportProgress,
    ExportResult,
    RecentBook,
} from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState, useSyncExternalStore } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createTestBook, HIRATE, testGroup } from "../book-test-support";
import { bookLayout } from "../layout";
import { SAMPLE_ID } from "../sample";
import type { BookPanel } from "../search";
import { startView } from "../view";
import { type BookViewer, BookViewerContext, type Notice } from "../viewer/context";
import { ExportBar } from "./ExportBar";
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
    unscored: 0,
    seconds: 133,
} as unknown as ExportResult;
const fail = (code: BookErrorCode, details: Partial<Pick<BookError, "position" | "needed">> = {}) =>
    Object.assign(new Error(code), { name: "BookError", code, ...details });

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
    Object.assign(book, {
        id: "mine",
        name: "my book.ybb",
        estimateExport: vi.fn(async () => ({ ...ESTIMATE, ...estimate })),
        startExport,
        additions: {
            toFile: vi.fn(async () => new File(["added"], "added")),
            keptFile: vi.fn(async () => undefined),
        },
    });
    const kept = { id: "kept" } as RecentBook;
    const client = {
        recent: vi.fn(async () => recent as RecentBook[]),
        keep: vi.fn(async () => kept),
        open: vi.fn(),
        dismissUnfinishedExport: vi.fn(async () => undefined),
        settleExport: vi.fn(),
        discardExport: vi.fn(async () => undefined),
    } as unknown as BookClient;
    const actions = {
        notify: vi.fn<(notice: Notice) => void>(),
        openBook: vi.fn(async () => undefined),
        open: vi.fn(),
        closeBook: vi.fn(),
    };

    function Harness() {
        const [panel, setPanel] = useState<BookPanel>("added");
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
                <button type="button" onClick={() => setPanel("added")}>
                    reopen
                </button>
                <button type="button" onClick={() => setPanel("moves")}>
                    close
                </button>
                {panel === "added" && <ExportBar exporting={exporting} />}
            </BookViewerContext>
        );
    }
    render(<Harness />);
    return {
        book,
        client,
        actions,
        startExport,
        add: (...ids: string[]) => act(async () => setState(additions(...ids))),
        report: (progress: ExportProgress) => act(async () => report(progress)),
        finish: (result: Partial<ExportResult> = {}) =>
            act(async () => job.resolve({ ...RESULT, ...result })),
        setState: (next: Partial<BookState>) => act(async () => setState(next)),
        crash: (error: Error) => act(async () => job.reject(error)),
    };
}

const button = (name: string) => screen.getByRole("button", { name });
const press = (name: string) => act(async () => void fireEvent.click(button(name)));
const percentShown = () => screen.getByRole("status", { name: "percent" }).textContent;
const alertText = () => screen.getByRole("alert").textContent;
const START = "新しい定跡を書き出す";
const SAVE = "保存する";
const OPEN = "この定跡を開く";
const AGAIN = "もう一度書き出す";

/** 選んだ所へ保存できるブラウザにする。 */
function stubPicker(write = vi.fn()) {
    const file = { size: 1 };
    const handle = {
        name: "保存先.ybb",
        getFile: async () => file,
        createWritable: async () => new WritableStream({ write }),
    };
    vi.stubGlobal("showSaveFilePicker", async () => handle);
    return { kind: "file", file, handle };
}

it("書き出しは欄を閉じても続き、終わったら知らせて、押すと保存する", async () => {
    const { report, finish, actions } = setup();
    screen.getByText(t("bookPage.export.originalKept"));
    await press(START);
    await report({ phase: "solve", method: "full", done: 1, total: 5 });
    const percent = percentShown();
    expect(Number(percent)).toBeGreaterThan(33);
    await press("close");
    expect(percentShown()).toBe(percent);
    await finish();
    const [{ message, action }] = actions.notify.mock.calls[0];
    expect(message).toBe(t("bookPage.export.made", { name: "足した手入り my book.ybb" }));
    stubPicker();
    await act(async () => action?.onSelect());
    await screen.findByText(t("bookPage.export.saved"));
});

it("中止すると始める前に戻り、もう一度始められる", async () => {
    const { startExport, actions } = setup();
    await press(START);
    await press(t("bookPage.export.cancel"));
    await press(START);
    expect(startExport).toHaveBeenCalledTimes(2);
    expect(actions.notify).not.toHaveBeenCalled();
});

it("書き出す・保存する・開くを同じ所で替え、保存したファイルをそのまま開く", async () => {
    const source = stubPicker();
    const { finish, client, actions } = setup();
    await press(START);
    await finish();
    expect(screen.queryByRole("button", { name: START })).toBeNull();
    // 状態の言葉は、ボタンの上の 1 つの文だけに書く。下に行を足すと、一覧が長いときにボタンが動く。
    const onlyButtons = (name: string) =>
        [...(button(name).parentElement?.children ?? [])].every(
            ({ tagName }) => tagName === "BUTTON",
        );
    screen.getByText(t("bookPage.export.notSaved"));
    expect(onlyButtons(SAVE)).toBe(true);
    await press(SAVE);
    await screen.findByText(t("bookPage.export.saved"));
    expect(screen.queryByText(t("bookPage.export.notSaved"))).toBeNull();
    expect(screen.queryByText(/保存先\.ybb/)).toBeNull();
    expect(onlyButtons(OPEN)).toBe(true);
    expect(screen.queryByRole("button", { name: SAVE })).toBeNull();
    await press(OPEN);
    expect(client.keep).not.toHaveBeenCalled();
    expect(client.open).not.toHaveBeenCalled();
    expect(actions.openBook).toHaveBeenCalledWith(source, { keepView: true });
});

it("保存しないで開くときは、ブラウザに残して開く", async () => {
    const { finish, client, actions } = setup();
    await press(START);
    await finish();
    await press(OPEN);
    expect(client.keep).toHaveBeenCalled();
    expect(actions.openBook).toHaveBeenCalledWith(
        { kind: "recent", id: "kept" },
        { keepView: true },
    );
});

it("始めた後に手を足したら、入っていないと書き、書き出し直すだけにする", async () => {
    const { finish, add } = setup();
    stubPicker();
    await press(START);
    await finish();
    await press(SAVE);
    await add("first", "second");
    screen.getByText(t("bookPage.export.outdated"));
    button(AGAIN);
    expect(screen.queryByRole("button", { name: OPEN })).toBeNull();
});

it("ブラウザに残せなければ、保存すれば開けることを書く", async () => {
    const { finish, client, actions } = setup();
    vi.mocked(client.keep).mockRejectedValue(new DOMException("", "QuotaExceededError"));
    await press(START);
    await finish();
    await press(OPEN);
    expect(alertText()).toBe(t("bookPage.export.failure.notKept"));
    expect(actions.openBook).not.toHaveBeenCalled();
    button(SAVE);
});

it("できたことを、始める前からある所で読み上げる", async () => {
    const { finish } = setup();
    const [status] = screen.getAllByRole("status").filter(({ className }) => className);
    expect(status.textContent).toBe("");
    await press(START);
    await finish();
    expect(status.textContent).toBe(
        t("bookPage.export.made", { name: "足した手入り my book.ybb" }),
    );
});

it("版が替わって動かなければ、読み込み直すボタンだけにする", async () => {
    isOutdated.mockResolvedValueOnce(true);
    const { crash } = setup();
    await press(START);
    await crash(fail("crashed"));
    expect(alertText()).toBe(t("bookPage.viewer.outdated"));
    button(t("bookPage.viewer.reload"));
    expect(screen.queryByRole("button", { name: START })).toBeNull();
});

it("メモリが足りなければコマンドの手順を出し、足した手を変えたら元へ戻す", async () => {
    const { crash, add, startExport } = setup();
    await press(START);
    await crash(fail("tooLittleMemory"));
    expect(alertText()).toBe(t("bookPage.export.failure.memory"));
    expect(screen.queryByRole("button", { name: START })).toBeNull();
    screen.getByText('book_merge --base "my book.ybb"', { exact: false });
    // ほかのものを閉じれば足りることがある。
    await press(AGAIN);
    expect(startExport).toHaveBeenCalledTimes(2);
    await crash(fail("tooLittleMemory"));
    await add("first", "second");
    expect(screen.queryByRole("alert")).toBeNull();
    button(START);
});

it("値の無い手があれば、0 として計算することと、計算した数を出す", async () => {
    const { setState, finish } = setup();
    const note = t("bookPage.export.unscoredNote");
    expect(screen.queryByText(note)).toBeNull();
    await setState({ unscored: true });
    screen.getByText(note);
    await press(START);
    // 段が替わっても行の数を変えず、下のボタンを動かさない。
    screen.getByText(note);
    await finish({ unscored: 1234 });
    screen.getByText(t("bookPage.export.unscored", { n: 1234 }));
});

it("値の無い手のある定跡でも、計算した所に無ければ、数を書かずに扱いだけを残す", async () => {
    const { setState, finish } = setup();
    await setState({ unscored: true });
    await press(START);
    await finish({ unscored: 0 });
    screen.getByText(t("bookPage.export.notSaved"));
    screen.getByText(t("bookPage.export.unscoredNote"));
});

it("値の無い手が数えられなければ、結果には何も書かない", async () => {
    const { finish } = setup();
    await press(START);
    await finish();
    expect(screen.queryByText(/値の無い手/)).toBeNull();
});

it("足した手を保存し直すときも、元と違う名前を勧め、定跡と同じ名前ならコマンドに使わない", async () => {
    setup({ estimate: { blocked: "tooLarge" } });
    const names: string[] = [];
    let chosen = "MY BOOK.ybb";
    vi.stubGlobal("showSaveFilePicker", async ({ suggestedName }: { suggestedName: string }) => {
        names.push(suggestedName);
        return { name: chosen, createWritable: async () => new WritableStream() };
    });
    const save = t("bookPage.export.command.save");
    await screen.findByRole("button", { name: save });
    await press(save);
    await screen.findByText(t("bookPage.export.command.sameName"));
    const command = () => screen.getByText(/^book_merge --base /).textContent;
    expect(command()).toContain('--add "足した手だけ my book.db"');
    chosen = "mine.db";
    await press(save);
    await screen.findByText(t("bookPage.export.saved"));
    expect(names).toEqual(["足した手だけ my book.db", "足した手だけ my book.db"]);
    expect(command()).toContain("--add mine.db");
});

it("指の端末で作れなければ、足した手の保存を勧め、コマンドは出さない", async () => {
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
    await crash(fail("mutualCheck", { position: HIRATE }));
    await press(t("bookPage.export.showPosition"));
    expect(actions.open).toHaveBeenCalledWith({ start: HIRATE, startPly: 0, moves: [] }, "book");
});

it("空きが足りなければ必要な量を出し、ブラウザに残した定跡の一覧へ案内する", async () => {
    const { actions } = setup({
        estimate: { blocked: "tooLittleStorage" },
        recent: [{ id: "old", stored: true }],
    });
    fireEvent.click(await screen.findByRole("button", { name: t("bookPage.export.showStored") }));
    expect(actions.closeBook).toHaveBeenCalled();
    expect(alertText()).toBe("端末の空きが足りません（約2.3 GB 必要）");
    expect(screen.queryByRole("button", { name: START })).toBeNull();
});

it("残した定跡が、一覧に出ない付属の定跡だけなら、一覧へ案内しない", async () => {
    setup({
        estimate: { blocked: "tooLittleStorage" },
        recent: [{ id: SAMPLE_ID, stored: true, last: null, addedMoves: 0 }],
    });
    await screen.findByRole("alert");
    await act(async () => {});
    expect(screen.queryByRole("button", { name: t("bookPage.export.showStored") })).toBeNull();
});

it("大きすぎれば始める前に伝え、コマンドの手順を出す", async () => {
    setup({ estimate: { blocked: "tooLarge" } });
    await screen.findByRole("alert");
    expect(alertText()).toBe(t("bookPage.export.failure.tooLarge"));
    expect(screen.queryByRole("button", { name: START })).toBeNull();
    screen.getByText(/^cargo install /);
    screen.getByText(/^book_merge --base /);
});

it("保存先の空きが足りなければ、理由と必要な量を出し、別の場所に保存できる", async () => {
    const write = vi.fn(async () => {
        throw new DOMException("", "QuotaExceededError");
    });
    stubPicker(write);
    const { finish } = setup();
    await press(START);
    await finish();
    await press(SAVE);
    await screen.findByRole("alert");
    expect(alertText()).toContain("保存先の空きが足りません（約");
    write.mockResolvedValue(undefined as never);
    await press(t("bookPage.export.saveElsewhere"));
    await screen.findByText(t("bookPage.export.saved"));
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

it("足した手が無ければ、評価値が手前に反映されていない定跡でだけ書き出せる", async () => {
    const { startExport, setState } = setup({ added: [] });
    expect(screen.queryByRole("button", { name: START })).toBeNull();
    await setState({ propagated: false });
    screen.getByText(t("bookPage.export.notSpread"));
    await press(t("bookPage.export.startSpread"));
    expect(startExport).toHaveBeenCalled();
});
