import type { CutOptions, CutRequest, CutResult } from "@shogi/book-client";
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
const isOutdated = vi.hoisted(() => vi.fn(async () => false));
vi.mock("../outdated", () => ({ isOutdated }));
vi.mock("@shogi/ui/components/study-workspace/studyFile", () => ({ downloadBlobFile: vi.fn() }));

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
});

interface Cutting extends CutOptions {
    request: CutRequest;
    resolve(positions: number): void;
    reject(code: string): void;
}

const settle = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

async function setup() {
    const { book, setState } = createTestBook({});
    setState({ positions: 1000 });
    const cuts: Cutting[] = [];
    Object.assign(book, {
        id: "mine",
        name: "定跡.ybb",
        cut: (request: CutRequest, options: CutOptions) =>
            new Promise<CutResult>((resolve, reject) => {
                cuts.push({
                    ...options,
                    request,
                    resolve: (positions) => resolve({ file: new File(["cut"], "cut"), positions }),
                    reject: (code) =>
                        reject(Object.assign(new Error(code), { name: "BookError", code })),
                });
            }),
    });
    const line = { start: HIRATE, startPly: 0, moves: ["2g2f", "8c8d"] };
    const points = walkLine(line);
    const actions = { openBook: vi.fn(), setPanel: vi.fn(), notify: vi.fn() };
    const opened = { id: "cut", store: vi.fn(async () => undefined), close: vi.fn() };
    const client = {
        open: vi.fn(async (_source: { file: File }) => opened),
        recent: vi.fn(async () => [{ id: "mine" }]),
        forget: vi.fn(async (_id: string) => undefined),
    };
    const at = (ply: number) => (
        <BookViewerContext
            value={
                {
                    client,
                    book,
                    state: book.getState(),
                    view: startView(line, ply),
                    layout: bookLayout(1280, 800),
                    line: points,
                    current: points[ply],
                    actions,
                } as unknown as BookViewer
            }
        >
            <CutPanel />
        </BookViewerContext>
    );
    const { rerender, unmount } = render(at(1));
    await settle(300);
    const goTo = (ply: number) => rerender(at(ply));
    return { cuts, client, opened, actions, unmount, goTo };
}

const press = (name: string, group?: string) => {
    const scope = group ? within(screen.getByRole("group", { name: group })) : screen;
    return act(async () => void fireEvent.click(scope.getByRole("button", { name })));
};
const finish = (cutting: Cutting, positions: number) => act(async () => cutting.resolve(positions));
const SAVE = "ファイルに保存";
const OPEN = "切り出して開く";
const openedAt = (ply: number) => ({
    view: expect.objectContaining({ ply, panel: "moves" }),
});

function stubPicker(size: number) {
    const written = { size };
    const handle = {
        name: "切り出し.ybb",
        getFile: async () => written,
        createWritable: vi.fn(async () => new WritableStream()),
        remove: vi.fn(async () => undefined),
    };
    const picker = vi.fn(async () => handle);
    vi.stubGlobal("showSaveFilePicker", picker);
    return { handle, written, picker };
}

it("条件を替えたら前の切り出しを止め、数え始めるまで前の大きさを残す", async () => {
    const { cuts } = await setup();
    expect(cuts[0].request).toMatchObject({
        ply: 1,
        margins: { sente: 30, gote: 0 },
        maxPlies: null,
    });
    act(() => cuts[0].onProgress?.(12_340));
    screen.getByText("12,340局面まで数えた");
    await finish(cuts[0], 123);
    screen.getByText(/123局面・/);

    await press(t("bookPage.cut.all"), t("bookPage.cut.gote"));
    await settle(300);
    expect(cuts[1].request.margins).toEqual({ sente: 30, gote: null });
    await press("20");
    expect(cuts[1].signal?.aborted).toBe(true);
    await settle(300);
    act(() => cuts[1].onProgress?.(999));
    expect(screen.queryByText(/999局面/)).toBeNull();
    expect(screen.getByText(/123局面/).closest("[aria-busy=true]")).not.toBeNull();
    await finish(cuts[2], 45);
    screen.getByText(/45局面/);
});

it("大きすぎれば理由を出し、選んだ条件は残す", async () => {
    const { cuts } = await setup();
    await act(async () => cuts[0].reject("tooLarge"));
    expect(screen.getByRole("alert").textContent).toBe(t("bookPage.cut.tooLarge"));
    expect(screen.getByRole("button", { name: SAVE })).toHaveProperty("disabled", true);
    await press("20");
    expect(screen.queryByRole("alert")).toBeNull();
});

it("定跡に無い局面からは切り出せない", async () => {
    const { cuts } = await setup();
    await finish(cuts[0], 0);
    expect(screen.getByRole("alert").textContent).toBe(t("bookPage.similar.unknownPosition"));
    for (const name of [OPEN, SAVE]) {
        expect(screen.getByRole("button", { name })).toHaveProperty("disabled", true);
    }
});

it("元の半分を超えるときは確かめ、やめたら保存先を尋ねない", async () => {
    const { cuts } = await setup();
    const { picker } = stubPicker(0);
    await finish(cuts[0], 620);
    vi.mocked(confirmDialog).mockResolvedValue(false);
    await press(SAVE);
    expect(confirmDialog).toHaveBeenCalledWith(
        expect.objectContaining({ title: t("bookPage.cut.percent", { n: 62 }) }),
    );
    expect(picker).not.toHaveBeenCalled();
});

it("数えている間に押すと、できしだい、押したときの局面から開く", async () => {
    const { cuts, client, opened, actions, goTo } = await setup();
    await press(OPEN);
    goTo(2);
    await settle(300);
    expect(cuts).toHaveLength(1);
    expect(cuts[0].signal?.aborted).toBe(false);
    await finish(cuts[0], 5);
    await settle();
    const [source] = client.open.mock.calls[0];
    expect(source.file.name).toBe("定跡 1手目2六歩から.ybb");
    expect(opened.store).toHaveBeenCalled();
    expect(opened.close).toHaveBeenCalled();
    expect(actions.openBook).toHaveBeenCalledWith({ kind: "recent", id: "cut" }, openedAt(1));
});

it("保存先は押した直後に尋ね、大きさの確かめでやめたら空のファイルを残さない", async () => {
    const { cuts } = await setup();
    const { handle, picker } = stubPicker(0);
    vi.mocked(confirmDialog).mockResolvedValue(false);
    await press(SAVE);
    expect(picker).toHaveBeenCalled();
    await finish(cuts[0], 620);
    await settle();
    expect(handle.createWritable).not.toHaveBeenCalled();
    expect(handle.remove).toHaveBeenCalled();
    screen.getByRole("button", { name: SAVE });
});

it("待つのをやめても数え続け、もう一度押したときに使う", async () => {
    const { cuts, actions } = await setup();
    await press(OPEN);
    await press(t("bookPage.cut.cancel"));
    await settle();
    expect(cuts[0].signal?.aborted).toBe(false);
    await finish(cuts[0], 5);
    expect(actions.openBook).not.toHaveBeenCalled();
    await press(OPEN);
    await settle();
    expect(actions.openBook).toHaveBeenCalledTimes(1);
    expect(cuts).toHaveLength(1);
});

it("押した後は欄を閉じても続け、できたら知らせる", async () => {
    const { cuts, actions, unmount } = await setup();
    await press(OPEN);
    unmount();
    expect(cuts[0].signal?.aborted).toBe(false);
    await finish(cuts[0], 5);
    await settle();
    expect(actions.openBook).not.toHaveBeenCalled();
    const [{ message, action }] = actions.notify.mock.calls[0];
    expect(message).toBe(t("bookPage.cut.made"));
    action.onSelect();
    expect(actions.openBook).toHaveBeenCalledWith({ kind: "recent", id: "cut" }, openedAt(1));
});

it("ブラウザに残せなくても、切り出した定跡を開く", async () => {
    const { cuts, client, opened, actions } = await setup();
    opened.store.mockRejectedValue(new Error("noOpfs"));
    const row = { id: "cut", addedMoves: 0, stored: false, stamp: "cut" };
    client.recent.mockResolvedValueOnce([{ id: "mine" }]).mockResolvedValueOnce([row]);
    await finish(cuts[0], 5);
    await press(OPEN);
    await settle();
    expect(actions.openBook).toHaveBeenCalledWith(
        { kind: "file", file: expect.any(File) },
        openedAt(1),
    );
    // 開けなくなる行を、前に開いた定跡に残さない。
    expect(client.forget).toHaveBeenCalledWith("cut", row);
});

it("保存した定跡は切り出し直さずに開き、条件を替えたら前の結果を消す", async () => {
    const { cuts, actions } = await setup();
    const { handle, written } = stubPicker(3);
    await finish(cuts[0], 5);
    await press(SAVE);
    await settle();
    expect(screen.getByRole("status").textContent).toBe("切り出し.ybb を保存した");
    await press(t("bookPage.export.open"));
    await settle();
    expect(actions.openBook).toHaveBeenCalledWith(
        { kind: "file", file: written, handle },
        openedAt(1),
    );
    expect(cuts).toHaveLength(1);
    await press("20");
    expect(screen.queryByRole("button", { name: t("bookPage.export.open") })).toBeNull();
});

it("ダウンロードで渡したら、保存したとは言わない", async () => {
    const { cuts } = await setup();
    await finish(cuts[0], 5);
    await press(SAVE);
    await settle();
    expect(screen.getByRole("status").textContent).toBe(t("bookPage.export.downloadStarted"));
});

it("失敗したら理由を出し、選んだ保存先に空のファイルを残さず、押すとやり直す", async () => {
    const { cuts } = await setup();
    const { handle } = stubPicker(0);
    await press(SAVE);
    await act(async () => cuts[0].reject("crashed"));
    await settle();
    expect(screen.getByRole("alert").textContent).toBe(t("bookPage.cut.failed"));
    expect(handle.remove).toHaveBeenCalled();
    await press(OPEN);
    await settle();
    expect(cuts).toHaveLength(2);
    expect(screen.queryByRole("alert")).toBeNull();
});

it("版が替わって動かなければ、読み込み直すボタンだけにする", async () => {
    const { cuts } = await setup();
    isOutdated.mockResolvedValueOnce(true);
    await act(async () => cuts[0].reject("crashed"));
    await settle();
    expect(screen.getByRole("alert").textContent).toBe(t("bookPage.viewer.outdated"));
    screen.getByRole("button", { name: t("bookPage.viewer.reload") });
    expect(screen.queryByRole("button", { name: OPEN })).toBeNull();
});
