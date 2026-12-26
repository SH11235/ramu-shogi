import type { CutRequest, CutSize } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { confirmDialog } from "../../../components/AppDialogs";
import { createTestBook, HIRATE } from "../book-test-support";
import { bookLayout } from "../layout";
import { walkLine } from "../positions";
import { startView } from "../view";
import { type BookViewer, BookViewerContext } from "../viewer/context";
import { CutPanel } from "./CutPanel";

vi.mock("../../../components/AppDialogs", () => ({ confirmDialog: vi.fn() }));

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
});

function setup() {
    const { book, setState } = createTestBook({});
    setState({ positions: 1000 });
    const counts: {
        request: CutRequest;
        signal: AbortSignal;
        resolve(size: CutSize): void;
        reject(error: Error): void;
    }[] = [];
    const cut = vi.fn(async () => new File(["cut"], "cut.ybb"));
    Object.assign(book, {
        id: "mine",
        name: "定跡.ybb",
        cut,
        cutSize: (request: CutRequest, signal: AbortSignal) =>
            new Promise<CutSize>((resolve, reject) => {
                counts.push({ request, signal, resolve, reject });
            }),
    });
    const line = { start: HIRATE, startPly: 0, moves: ["2g2f"] };
    const points = walkLine(line);
    const actions = { openBook: vi.fn(), setPanel: vi.fn(), notify: vi.fn() };
    const opened = { id: "cut", store: vi.fn(async () => undefined), close: vi.fn() };
    const client = {
        open: vi.fn(async (_source: { file: File }) => opened),
        recent: vi.fn(async () => [{ id: "mine" }]),
        forget: vi.fn(async (_id: string) => undefined),
    };
    const viewer = {
        client,
        book,
        state: book.getState(),
        view: startView(line, 1),
        layout: bookLayout(1280, 800),
        line: points,
        current: points[1],
        actions,
    } as unknown as BookViewer;
    render(
        <BookViewerContext value={viewer}>
            <CutPanel />
        </BookViewerContext>,
    );
    return { counts, cut, client, opened, actions };
}

const settle = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const press = (name: string, group?: string) => {
    const scope = group ? within(screen.getByRole("group", { name: group })) : screen;
    return act(async () => void fireEvent.click(scope.getByRole("button", { name })));
};
const SAVE = "ファイルに保存";

function stubPicker(size: number) {
    const written = { size };
    const handle = {
        getFile: async () => written,
        createWritable: async () => new WritableStream(),
        remove: vi.fn(async () => undefined),
    };
    vi.stubGlobal("showSaveFilePicker", async () => handle);
    return { handle, written };
}

it("条件を替えたら前の要求を止め、数え終わるまで前の数を残す", async () => {
    const { counts } = setup();
    await settle(300);
    expect(counts[0].request).toMatchObject({
        ply: 1,
        margins: { sente: 30, gote: 0 },
        maxPlies: null,
    });
    counts[0].resolve({ positions: 123, bytes: 4096 });
    await settle();
    screen.getByText(/123局面/);

    await press(t("bookPage.cut.all"), t("bookPage.cut.gote"));
    await settle(300);
    expect(counts[1].request.margins).toEqual({ sente: 30, gote: null });
    await press("20");
    expect(counts[1].signal.aborted).toBe(true);
    counts[1].resolve({ positions: 999, bytes: 1 });
    await settle(300);
    expect(screen.queryByText(/999局面/)).toBeNull();
    expect(screen.getByText(/123局面/).closest("[aria-busy=true]")).not.toBeNull();
    counts[2].resolve({ positions: 45, bytes: 1024 });
    await settle();
    screen.getByText(/45局面/);
});

it("大きすぎれば理由を出し、選んだ条件は残す", async () => {
    const { counts } = setup();
    await settle(300);
    counts[0].reject(Object.assign(new Error("tooLarge"), { name: "BookError", code: "tooLarge" }));
    await settle();
    expect(screen.getByRole("alert").textContent).toBe(t("bookPage.cut.tooLarge"));
    expect(screen.getByRole("button", { name: SAVE })).toHaveProperty("disabled", true);
    await press("20");
    expect(screen.queryByRole("alert")).toBeNull();
});

it("元の半分を超えるときは確かめ、やめたら書かない", async () => {
    const { counts, cut } = setup();
    await settle(300);
    counts[0].resolve({ positions: 620, bytes: 4096 });
    await settle();
    vi.mocked(confirmDialog).mockResolvedValue(false);
    await press(SAVE);
    expect(confirmDialog).toHaveBeenCalledWith(
        expect.objectContaining({ title: t("bookPage.cut.percent", { n: 62 }) }),
    );
    expect(cut).not.toHaveBeenCalled();
});

it("切り出して開くと、ブラウザに残してから、いまの手順のまま開く", async () => {
    const { counts, cut, client, opened, actions } = setup();
    await settle(300);
    counts[0].resolve({ positions: 5, bytes: 4096 });
    await settle();
    await press(t("bookPage.cut.open"));
    await settle();
    const [source] = client.open.mock.calls[0];
    expect(source.file.name).toBe("定跡 1手目2六歩から.ybb");
    expect(opened.store).toHaveBeenCalled();
    expect(opened.close).toHaveBeenCalled();
    expect(actions.openBook).toHaveBeenCalledWith(
        { kind: "recent", id: "cut" },
        { keepView: true },
    );
    expect(cut).toHaveBeenCalledTimes(1);
});

it("ブラウザに残せなくても、切り出した定跡を開く", async () => {
    const { counts, client, opened, actions } = setup();
    opened.store.mockRejectedValue(new Error("noOpfs"));
    await settle(300);
    counts[0].resolve({ positions: 5, bytes: 4096 });
    await settle();
    await press(t("bookPage.cut.open"));
    await settle();
    expect(actions.openBook).toHaveBeenCalledWith(
        { kind: "file", file: expect.any(File) },
        { keepView: true },
    );
    // 開けなくなる行を、前に開いた定跡に残さない。
    expect(client.forget).toHaveBeenCalledWith("cut");
});

it("保存した定跡は切り出し直さずに開き、条件を替えたら前の結果を消す", async () => {
    const { counts, cut, actions } = setup();
    const { handle, written } = stubPicker(3);
    await settle(300);
    counts[0].resolve({ positions: 5, bytes: 4096 });
    await settle();
    await press(SAVE);
    await settle();
    await press(t("bookPage.export.open"));
    await settle();
    expect(actions.openBook).toHaveBeenCalledWith(
        { kind: "file", file: written, handle },
        { keepView: true },
    );
    expect(cut).toHaveBeenCalledTimes(1);
    await press("20");
    expect(screen.queryByRole("button", { name: t("bookPage.export.open") })).toBeNull();
});

it.each([
    ["crashed", "bookPage.cut.failed"],
    ["tooLittleMemory", "bookPage.cut.memory"],
] as const)("%s なら理由を出し、選んだ保存先に空のファイルを残さない", async (code, text) => {
    const { counts, cut } = setup();
    const { handle } = stubPicker(0);
    cut.mockRejectedValue(Object.assign(new Error(code), { name: "BookError", code }));
    await settle(300);
    counts[0].resolve({ positions: 5, bytes: 4096 });
    await settle();
    await press(SAVE);
    await settle();
    expect(screen.getByRole("alert").textContent).toBe(t(text));
    expect(handle.remove).toHaveBeenCalled();
});
