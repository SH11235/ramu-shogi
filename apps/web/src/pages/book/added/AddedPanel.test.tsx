import type { AddedGroup, BookClient, OpenBook } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState, useSyncExternalStore } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createTestBook, testGroup } from "../book-test-support";
import type { BookExport } from "../export/useBookExport";
import { bookLayout } from "../layout";
import { walkLine } from "../positions";
import { SAMPLE_ID, sampleLine } from "../sample";
import type { BookPanel } from "../search";
import { startView } from "../view";
import { type BookViewer, BookViewerContext } from "../viewer/context";
import { AddedButton } from "./AddedButton";
import { AddedPanel } from "./AddedPanel";

beforeEach(() => {
    vi.stubGlobal(
        "ResizeObserver",
        class {
            observe = () => undefined;
            disconnect = () => undefined;
        },
    );
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

const LINE = sampleLine("kakugawari");
const ADDED = ["3g3f", "8e8f", "8g8f"];
const POINTS = walkLine({ ...LINE, moves: [...LINE.moves, ...ADDED] });

/** 角換わりの手順の終わりから、`index` 手目に続けて足した手。 */
function added(index: number, usi = ADDED[index]): AddedGroup {
    const ply = LINE.moves.length + index;
    const { sfen } = POINTS[ply];
    return testGroup({
        id: `${index}${usi === ADDED[index] ? "" : usi}`,
        addedAt: usi === ADDED[index] ? 0 : 1,
        steps: [{ sfen, ply, usi, value: 31 - index, depth: 1 }],
        line: { ...LINE, moves: [...LINE.moves, ...ADDED.slice(0, index)] },
        status: [{ connected: true, known: index === 0, value: 31 - index, before: null }],
    });
}

async function setup(
    first: AddedGroup[],
    exporting: Partial<BookExport> = {},
    analysis = { open: false },
) {
    const { book: opened, setState } = createTestBook({});
    const setGroups = (groups: AddedGroup[]) =>
        setState({
            additions: { ...opened.getState().additions, groups, moves: groups.length },
        });
    setGroups(first);
    const groups = () => opened.getState().additions.groups;
    const additions = {
        remove: vi.fn(async (ids: readonly string[]) => {
            const removed = groups().filter(({ id }) => ids.includes(id));
            setGroups(groups().filter((group) => !removed.includes(group)));
            return removed;
        }),
        restore: vi.fn(async (back: AddedGroup[]) => setGroups([...groups(), ...back])),
        settle: async () => undefined,
    };
    const book: OpenBook = Object.assign(opened, {
        id: SAMPLE_ID,
        additions,
        estimateExport: async () => ({ blocked: null }),
    });
    const actions = { goTo: vi.fn(), open: vi.fn(), notify: vi.fn(), markChanged: vi.fn() };
    const view = startView(LINE);
    const line = walkLine(LINE).map((point) => ({ ...point, known: true, moves: [] }));

    function Harness() {
        const [panel, setPanel] = useState<BookPanel>("added");
        const viewer = {
            client: { recent: async () => [] } as unknown as BookClient,
            book,
            state: useSyncExternalStore(book.subscribe, book.getState),
            view,
            line,
            current: line[line.length - 1],
            layout: bookLayout(1280, 800),
            actions: { ...actions, setPanel, closePanel: () => setPanel("moves") },
        } as unknown as BookViewer;
        const exported: BookExport = {
            phase: { kind: "idle" },
            running: false,
            percent: null,
            unsaved: false,
            start: vi.fn(),
            cancel: vi.fn(),
            save: vi.fn(),
            open: vi.fn(),
            ...exporting,
        };
        return (
            <BookViewerContext value={viewer}>
                <AddedButton exporting={exported} />
                {panel === "added" && (
                    <AddedPanel
                        analysis={{ start: vi.fn(), ...analysis } as never}
                        exporting={exported}
                    />
                )}
            </BookViewerContext>
        );
    }
    await act(async () => void render(<Harness />));
    return { additions, actions };
}

const press = (name: string) =>
    act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const rows = () =>
    screen.getAllByRole("button", { name: /手目/ }).map((row) => row.getAttribute("aria-label"));

it("元の手を取り消すと続きも一緒に取り消し、そのことを一覧の中に残す", async () => {
    const { additions, actions } = await setup([added(0), added(1), added(2)]);
    expect(rows()).toEqual(["13手目 ☗3六歩", "14手目 ☖8六歩", "15手目 ☗同歩"]);
    await press("☗3六歩 ☖8六歩 ☗同歩 3手取り消す");
    expect(additions.remove).toHaveBeenCalledWith(["0", "1", "2"]);
    expect(actions.notify).not.toHaveBeenCalled();
    const removed = t("bookPage.added.removedFrom", { move: "☗3六歩", n: 3 });
    // 読み上げる所と、一覧の行。
    expect(screen.getAllByText(removed)).toHaveLength(2);
    // 書き出すものが無ければ、書き出すボタンも出さない。
    expect(screen.queryByRole("button", { name: t("bookPage.export.start") })).toBeNull();
});

it("値を伝え直している間も、行に書いた数だけ取り消し、いちばん手前の手から取り消したと書く", async () => {
    const [head, tail] = [added(0), added(1)];
    const both = testGroup({
        id: "2手",
        steps: [...head.steps, ...tail.steps],
        line: tail.line,
        used: [false, true],
    });
    const { additions } = await setup([both, { ...head, id: "替えた", status: null }]);
    await press("☗3六歩 ☖8六歩 2手取り消す");
    expect(additions.remove).toHaveBeenCalledWith(["2手", "替えた"]);
    const removed = t("bookPage.added.removedFrom", { move: "☗3六歩", n: 2 });
    expect(screen.getAllByText(removed)).toHaveLength(2);
});

it("欄を閉じて開いた後でも、元に戻すと同じ並びに戻る", async () => {
    await setup([added(0), added(1), added(0, "1g1f")]);
    const before = rows();
    await press("☗3六歩 ☖8六歩 2手取り消す");
    await press("閉じる");
    await press("足した手 1");
    const removed = t("bookPage.added.removedFrom", { move: "☗3六歩", n: 2 });
    await press(`${removed} ${t("bookPage.added.restore")}`);
    expect(rows()).toEqual(before);
    expect(screen.queryByText(removed)).toBeNull();
});

it("ファイルの手は見出しの下にまとめ、足した手と替えた値の見出しには数えない", async () => {
    // 一覧は見えている高さの分だけを描くので、全部が入る高さにする。
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(2000);
    vi.stubGlobal("ResizeObserver", function ResizeObserver(measure: () => void) {
        return { observe: measure, disconnect: () => undefined };
    });
    const [own, changed, ...loaded] = ["3g3f", "1g1f", "9g9f", "4i5h"].map((usi) => added(0, usi));
    const revise = (group: AddedGroup): AddedGroup => ({
        ...group,
        status: group.steps.map(() => ({
            connected: true,
            known: true,
            value: 31,
            before: { value: 5 },
        })),
    });
    const file = revise(
        testGroup({ id: "file", line: null, steps: loaded.flatMap(({ steps }) => steps) }),
    );
    const titles = () =>
        screen.getAllByRole("heading").map((heading) => (heading.textContent ?? "").trim());
    await setup([own, revise(changed), file]);
    expect(titles()).toEqual([
        "足した手と替えた値",
        "足した手 1",
        "替えた値 1",
        "ファイルから読み込んだ 2手",
    ]);
    // 手順の分からない手は、手数を 2 度書かない。
    expect(screen.queryByText("13手目")).toBeNull();
    await press("ファイルから読み込んだ 2手 2手取り消す");
    expect(screen.getAllByText("2手を取り消しました")).toHaveLength(2);
});

it("替えた値だけを取り消したら、元の値に戻したと書く", async () => {
    const revised = added(0);
    revised.status = [{ connected: true, known: true, value: 31, before: { value: 5 } }];
    await setup([revised]);
    await press("☗3六歩 取り消す");
    expect(screen.getAllByText("☗3六歩 を +5 に戻しました")).toHaveLength(2);
});

it("行を押すと、その手を指した局面へ移る", async () => {
    const { actions } = await setup([added(1)]);
    fireEvent.click(screen.getByRole("button", { name: /14手目/ }));
    expect(actions.open).toHaveBeenCalledWith(
        { ...LINE, moves: [...LINE.moves, "3g3f", "8e8f"] },
        "book",
        { ply: 14 },
    );
});

it("足した手が無ければ、検討と読み込みを勧め、表題の行のボタンは出さない", async () => {
    await setup([]);
    screen.getByText(t("bookPage.added.empty"));
    screen.getByRole("button", { name: t("bookPage.viewer.analyze") });
    screen.getByRole("button", { name: t("bookPage.added.import") });
    expect(screen.queryByRole("button", { name: /^足した手 \d/ })).toBeNull();
});

it("検討の上に重ねた欄では、閉じれば検討に戻るので、検討を始めるボタンを出さない", async () => {
    await setup([], {}, { open: true });
    screen.getByRole("button", { name: t("bookPage.added.import") });
    expect(screen.queryByRole("button", { name: t("bookPage.viewer.analyze") })).toBeNull();
});

it.each([
    ["手の数", {}, "足した手 2"],
    ["書き出しの割合", { percent: 40 }, "書き出し 40%"],
    ["保存していない定跡", { unsaved: true }, "新しい定跡を保存する"],
])("表題の行のボタンに %s を書き、押すと欄を開く", async (_, exporting, name) => {
    await setup([added(0), added(1)], exporting);
    await press("閉じる");
    expect(screen.queryByRole("heading")).toBeNull();
    await press(name);
    screen.getByRole("heading", { name: t("bookPage.added.title", { n: 2 }) });
});
