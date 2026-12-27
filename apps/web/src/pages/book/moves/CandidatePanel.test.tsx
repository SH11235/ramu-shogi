import type { AddedGroup, AddedStep } from "@shogi/book-client";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bookValueOf, type Reading } from "../analyze/reading";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { createTestBook, HIRATE, testGroup, testReading } from "../book-test-support";
import { bookLayout, rem } from "../layout";
import { walkLine } from "../positions";
import { SimilarAskProvider } from "../similar/ask";
import { useBookLine } from "../useBookLine";
import { type BookView, startView } from "../view";
import { type BookViewer, BookViewerContext } from "../viewer/context";
import { CandidateBody } from "./CandidatePanel";
import { UnreadableBook } from "./UnreadableBook";
import { useMoveTable } from "./useMoveTable";

vi.mock("@tanstack/react-router", () => ({ useBlocker: () => undefined }));
beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

const VIEW = startView({ start: HIRATE, startPly: 0, moves: [] });

interface PageProps {
    book: ReturnType<typeof createTestBook>["book"];
    view?: BookView;
    loading?: boolean;
    /** 検討の間だけ渡す。 */
    reading?: Reading;
    actions?: Partial<BookViewer["actions"]>;
}

function Page({ book, view = VIEW, loading = false, reading, actions = {} }: PageProps) {
    const state = useSyncExternalStore(book.subscribe, book.getState);
    const viewer = {
        ...useBookLine(book, view, state.additions),
        loading,
        book,
        state,
        view: reading ? { ...view, panel: "analyze" } : view,
        layout: bookLayout(1280, 800),
        actions,
        setPreview: () => undefined,
        setBoardMarks: () => undefined,
    } as unknown as BookViewer;
    return (
        <BookViewerContext value={viewer}>
            <SimilarAskProvider>
                <Body reading={reading} />
            </SimilarAskProvider>
        </BookViewerContext>
    );
}

function Body({ reading }: Pick<PageProps, "reading">) {
    const analysis = { reading: reading?.running === true } as AnalysisSwitch;
    const readings = new Map(reading ? [[reading.sfen, reading]] : []);
    const table = useMoveTable(analysis, readings);
    return <CandidateBody table={table} analysis={analysis} ready height={2000} told={false} />;
}

it("読み込んでいる間は、前の局面の手をキーで選べない", async () => {
    const { book } = createTestBook({ "": "2g2f:44 7g7f:40" });
    const choose = vi.fn();
    const { rerender } = render(<Page book={book} actions={{ choose }} />);
    await screen.findByRole("button", { name: /^2六歩/ });
    rerender(<Page book={book} loading actions={{ choose }} />);
    fireEvent.click(screen.getByRole("button", { name: /^2六歩/ }));
    expect(choose).not.toHaveBeenCalled();
    rerender(<Page book={book} actions={{ choose }} />);
    fireEvent.click(screen.getByRole("button", { name: /^2六歩/ }));
    expect(choose).toHaveBeenCalledWith("2g2f");
});

const NAMES = ["2六歩", "7六歩", "1六歩", "9六歩", "5六歩"];
const names = () =>
    screen.getAllByRole("button").map((row) => row.getAttribute("aria-label")?.split(",")[0]);

it("最善に近い手だけを出し、「ほか n」を押すと残りがその下に続き、また畳める", async () => {
    const { book } = createTestBook({ "": "2g2f:44 7g7f:40 1g1f:14 9g9f:13 5g5f:0" });
    render(<Page book={book} />);
    fireEvent.click(await screen.findByRole("button", { name: "1手目 ほか2" }));
    expect(names()).toEqual([...NAMES, "全5手をたたむ"]);
    fireEvent.click(screen.getByRole("button", { name: "全5手をたたむ" }));
    expect(names()).toEqual([...NAMES.slice(0, 3), "1手目 ほか2"]);
});

it("欄の高さは、出している行の分だけにする", async () => {
    const { book } = createTestBook({ "": "2g2f:44" });
    render(<Page book={book} />);
    await screen.findByRole("button", { name: /^2六歩/ });
    const scroller = screen.getByRole("list").parentElement;
    expect(scroller?.style.height).toBe(rem(bookLayout(1280, 800).moveRow));
});

describe("検討", () => {
    /** 定跡にある局面では、並び替わる手の中に、定跡の手・「ほか」の中の手・定跡に無い手がある。 */
    const IN_BOOK = { "": "2g2f:44 7g7f:40 1g1f:30 9g9f:-60 5g5f:-90" };
    const POOL = ["2g2f", "7g7f", "9g9f", "4g4f", "3g3f", "6g6f", "6i7h"];

    /** 足す・取り消すが効く定跡と、読みを進められる画面。 */
    function setUp(tree: Record<string, string>) {
        const { book: base, setState } = createTestBook(tree);
        let groups: AddedGroup[] = [];
        const setGroups = (next: AddedGroup[]) => {
            groups = next;
            setState({ additions: { ...base.getState().additions, groups } });
        };
        const add = vi.fn(async (steps: AddedStep[]) => {
            const group = testGroup({ id: `${add.mock.calls.length}`, steps, line: VIEW.line });
            setGroups([...groups, group]);
            return group;
        });
        const remove = vi.fn(async (ids: readonly string[]) => {
            const removed = groups.filter(({ id }) => ids.includes(id));
            setGroups(groups.filter((group) => !removed.includes(group)));
            return removed;
        });
        const book = {
            ...base,
            additions: { add, remove, settle: async () => undefined },
            similar: async () => undefined,
        } as unknown as typeof base;
        const actions = { choose: vi.fn(), notify: vi.fn(), setPanel: vi.fn() };
        const page = (reading: Reading) => <Page book={book} reading={reading} actions={actions} />;
        const { rerender } = render(page(testReading(HIRATE, 1, "2g2f:1", { placed: [] })));
        return {
            add,
            remove,
            ...actions,
            groups: () => groups,
            read: (reading: Reading) => act(async () => rerender(page(reading))),
        };
    }

    /** 行の手の名前を上から。 */
    const rows = () =>
        [...document.querySelectorAll("[data-book-candidate]")].map(
            (row) => row.getAttribute("aria-label")?.split(/[, ]/)[0] ?? "",
        );
    const buttonAt = (index: number) =>
        document
            .querySelectorAll("[data-book-candidate]")
            [index].closest("li, [role=listitem], div")
            ?.querySelector<HTMLElement>("button:not([data-book-candidate])");
    const NAME_OF: Record<string, string> = {
        "2g2f": "2六歩",
        "7g7f": "7六歩",
        "1g1f": "1六歩",
        "9g9f": "9六歩",
        "5g5f": "5六歩",
        "4g4f": "4六歩",
        "3g3f": "3六歩",
        "6g6f": "6六歩",
        "6i7h": "7八金",
    };

    /** 同じ列を毎回つくる、0 以上 1 未満の数。 */
    function createRandom(seed: number) {
        let state = seed;
        return () => {
            state = (state * 1103515245 + 12345) % 2147483648;
            return state / 2147483648;
        };
    }

    it.each([
        ["定跡にある局面", IN_BOOK],
        ["定跡に無い局面", {}],
    ])(
        "%s: 読みが替わり続けても、見ていた行を押すと、その手へ進み、その手が足される",
        async (_, tree) => {
            const { read, choose, add, remove, groups } = setUp(tree);
            const random = createRandom(7);
            let placed: Reading["placed"] = [];
            /** 順位と値が毎回替わる読み。 */
            const next = async (depth: number) => {
                const text = [...POOL]
                    .sort(() => random() - 0.5)
                    .slice(0, 5)
                    .map((usi, i) => `${usi}:${90 - i * 20 + depth}`)
                    .join(" ");
                const latest = testReading(HIRATE, depth, text);
                const kept = placed.map(
                    (move) => latest.moves.find(({ usi }) => usi === move.usi) ?? move,
                );
                const fresh = latest.moves.filter(
                    ({ usi }) => !placed.some((at) => at.usi === usi),
                );
                placed = [...kept, ...fresh.slice(0, 1)];
                await read({ ...latest, placed });
            };
            for (let depth = 1; depth <= 6; depth++) await next(depth);

            const pressed = { rows: 0, added: 0, undone: 0 };
            for (let depth = 7; depth < 127; depth++) {
                const seen = rows();
                const index = Math.floor(random() * seen.length);
                const name = seen[index];
                const label = buttonAt(index)?.getAttribute("aria-label");
                await next(depth);
                if (name.startsWith("1手目")) continue;
                const row = document.querySelectorAll<HTMLElement>("[data-book-candidate]")[index];
                await act(async () => void fireEvent.click(row));
                expect(NAME_OF[choose.mock.lastCall?.[0]]).toBe(name);
                pressed.rows += 1;

                const button = buttonAt(index);
                const calls = add.mock.calls.length + remove.mock.calls.length;
                if (!button || button.hasAttribute("disabled")) continue;
                const now = button.getAttribute("aria-label") ?? "";
                const before = groups();
                // 値だけは進むが、手とすることは替わらない。
                expect(now.replace(/[+-]\d+/, "")).toBe(label?.replace(/[+-]\d+/, ""));
                await act(async () => void fireEvent.click(button, { detail: 1 }));
                expect(add.mock.calls.length + remove.mock.calls.length).toBe(calls + 1);
                if (now.includes("取り消す")) {
                    const gone = before.find((group) => !groups().includes(group));
                    expect(NAME_OF[gone?.steps[0].usi ?? ""]).toBe(name);
                    pressed.undone += 1;
                } else {
                    const [step] = add.mock.lastCall?.[0] ?? [];
                    expect(NAME_OF[step.usi]).toBe(name);
                    const read = placed.find(({ usi }) => usi === step.usi);
                    expect(read && bookValueOf(read.score)).toBe(step.value);
                    pressed.added += 1;
                }
            }
            expect(pressed.rows).toBeGreaterThan(80);
            expect(pressed.added).toBeGreaterThan(20);
            expect(pressed.undone).toBeGreaterThan(20);
        },
        // 120 回描き直すので、ほかの試験と並んで走ると既定の 5 秒に収まらない。
        20_000,
    );

    it("値を替えた知らせと、取り消した手を元に戻すボタンを出す", async () => {
        const { read, notify, groups } = setUp(IN_BOOK);
        await read(testReading(HIRATE, 9, "7g7f:70 2g2f:60"));
        const press = (name: string, detail = 1) =>
            act(async () => void fireEvent.click(screen.getByRole("button", { name }), { detail }));
        await press("7六歩 値を替える");
        expect(notify).toHaveBeenCalledExactlyOnceWith({ message: "☗7六歩 を +70 に替えました" });
        await read(testReading(HIRATE, 10, "7g7f:72 2g2f:60"));
        // 続けて押した 2 回目では、取り消さない。
        await press("7六歩 取り消す", 2);
        expect(groups()).toHaveLength(1);
        await press("7六歩 取り消す");
        expect(groups()).toEqual([]);
        expect(notify.mock.lastCall?.[0]).toMatchObject({
            message: expect.stringContaining("☗7六歩 を取り消し"),
            action: { label: "元に戻す" },
        });
    });

    it.each([
        ["手前の評価値も変わったら", "3四歩 足す", "8c8d:40", "☖3四歩 を足しました"],
        ["値を替えて手前も変わったら", "8四歩 値を替える", "8c8d:60", "☖8四歩 を +60 に替えました"],
        [
            "先の手から値が決まったら",
            "3四歩 足す",
            "3c3d:0",
            "☖3四歩 を、先の手の値 0 で足しました",
        ],
    ])("%s、「%s」の知らせに書く", async (_, name, added, told) => {
        const message = `${told}。☗2六歩 は +40 → +60`;
        const view = startView({ start: HIRATE, startPly: 0, moves: ["2g2f"] }, 1);
        const { sfen } = walkLine(view.line)[1];
        const { book: base } = createTestBook({ "": "2g2f:40", "2g2f": "8c8d:40" });
        const { book: after } = createTestBook({ "": "2g2f:60", "2g2f": added });
        const add = vi.fn(async (steps: AddedStep[]) => testGroup({ id: "1", steps }));
        const book: typeof base = {
            ...base,
            additions: { ...base.additions, add, settle: async () => undefined },
            line: (...asked) => (add.mock.calls.length > 0 ? after : base).line(...asked),
            similar: async () => undefined,
        };
        const notify = vi.fn();
        const reading = testReading(sfen, 12, "3c3d:50 8c8d:60");
        render(<Page book={book} view={view} reading={reading} actions={{ notify }} />);
        fireEvent.click(await screen.findByRole("button", { name }));
        await waitFor(() => expect(notify).toHaveBeenCalledExactlyOnceWith({ message }));
    });

    it("今の読みで最善の手に帯が移って列の見出しにも出し、行の順と番号は変えない", async () => {
        const { read } = setUp(IN_BOOK);
        await read(testReading(HIRATE, 9, "2g2f:50 7g7f:40"));
        const before = rows();
        const filled = () =>
            [...document.querySelectorAll("[data-book-candidate]")]
                .filter((row) => row.querySelector("[class~='bg-wafuu-shu/15']"))
                .map((row) => row.textContent?.slice(0, 4));
        const told = () => document.querySelector("[data-best-read]")?.textContent;
        expect([filled(), told()]).toEqual([["12六歩"], "最善☗2六歩+50"]);
        await read(testReading(HIRATE, 10, "7g7f:80 2g2f:50"));
        expect([filled(), told()]).toEqual([["27六歩"], "最善☗7六歩+80"]);
        expect(rows()).toEqual(before);
    });

    it("止めた後は読んだ値を残し、「読みを隠す」で元の表に戻す", async () => {
        const { read, setPanel } = setUp(IN_BOOK);
        await read(testReading(HIRATE, 16, "7g7f:80 2g2f:50"));
        expect(screen.getByText("深さ 16")).toBeTruthy();
        expect(screen.queryByRole("button", { name: "読みを隠す" })).toBeNull();
        await read(testReading(HIRATE, 16, "7g7f:80 2g2f:50", { running: false }));
        expect(screen.getByText("深さ 16")).toBeTruthy();
        expect(screen.getByRole("button", { name: /^7六歩, 2位, .*今の読み \+80/ })).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "読みを隠す" }));
        expect(setPanel).toHaveBeenCalledExactlyOnceWith("moves");
    });

    it.each([
        ["混ざるときだけ、値を替えられない行にわけを書く", "2g2f:50 7g7f:70", 1],
        ["混ざらなければ、わけを繰り返さない", "2g2f:50 4g4f:70", 0],
    ])("替えられる行と%s", async (_, text, count) => {
        const { read } = setUp({ "": "2g2f:44 7g7f:40", "2g2f": "8c8d:44" });
        await read(testReading(HIRATE, 9, text));
        await waitFor(() => expect(rows().length).toBeGreaterThan(1));
        expect(screen.queryAllByText("先の手で決まる")).toHaveLength(count);
        expect(screen.queryByRole("button", { name: "2六歩 値を替える" })).toBeNull();
    });

    it("定跡にない局面では、読めた手の順に並べ、止めたら良い順にする", async () => {
        const { read } = setUp({});
        const text = "4g4f:30 6i7h:20 3g3f:10";
        const [best, second, third] = testReading(HIRATE, 5, text).moves;
        const at = (running: boolean) =>
            testReading(HIRATE, 5, text, { placed: [third, second, best], running });
        await read(at(true));
        await waitFor(() => expect(rows()).toEqual(["3六歩", "7八金", "4六歩"]));
        await read(at(false));
        expect(rows()).toEqual(["4六歩", "7八金", "3六歩"]);
    });
});

it.each([
    ["unsorted", "並べ替えていない大きな定跡は開けません", "別のファイルを選ぶ", { kind: "file" }],
    ["gone", "定跡ファイルを読めなくなりました", "選び直す", { kind: "recent", id: "mine" }],
])("%s で読めなくなったら、理由に合うファイルの選び方を出す", async (code, text, label, source) => {
    const file = new File([], "b.db");
    const handle = { getFile: async () => file };
    vi.stubGlobal("showOpenFilePicker", async () => [handle]);
    const openBook = vi.fn();
    const viewer = { book: { id: "mine" }, failure: code, actions: { openBook } };
    render(
        <BookViewerContext value={viewer as unknown as BookViewer}>
            <UnreadableBook />
        </BookViewerContext>,
    );
    expect(screen.getByRole("alert").textContent).toContain(text);
    fireEvent.click(screen.getByRole("button", { name: label }));
    await vi.waitFor(() => expect(openBook).toHaveBeenCalled());
    expect(openBook.mock.calls[0][0]).toEqual({ ...source, file, handle });
});
