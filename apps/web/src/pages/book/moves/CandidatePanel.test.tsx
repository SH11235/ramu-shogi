import type { AddedGroup, AddedStep, AheadMove, SimilarPosition } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bookValueOf, type Reading } from "../analyze/reading";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { createTestBook, deferred, HIRATE, testGroup, testReading } from "../book-test-support";
import { useRecordOutcome } from "../give/useConclusion";
import { bookLayout, rem } from "../layout";
import { walkLine } from "../positions";
import { SAMPLE_ID } from "../sample";
import { SimilarAskProvider } from "../similar/ask";
import { useBookLine } from "../useBookLine";
import { type BookView, openLine, startView } from "../view";
import { type BookViewer, BookViewerContext } from "../viewer/context";
import { CandidateBody } from "./CandidatePanel";
import { UnreadableBook } from "./UnreadableBook";
import { useMoveTable } from "./useMoveTable";

vi.mock("@tanstack/react-router", () => ({ useBlocker: () => undefined }));
beforeEach(() => localStorage.clear());
afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

const VIEW = startView({ start: HIRATE, startPly: 0, moves: [] });

interface PageProps {
    book: ReturnType<typeof createTestBook>["book"];
    view?: BookView;
    loading?: boolean;
    /** 検討の間だけ渡す。 */
    reading?: Reading;
    actions?: Partial<BookViewer["actions"]>;
    /** 使える高さ。省くと、全部の行が入る。 */
    height?: number;
    failure?: BookViewer["failure"];
}

function Page({ book, view = VIEW, reading, actions = {}, height, ...given }: PageProps) {
    const { loading = false, failure = null } = given;
    const state = useSyncExternalStore(book.subscribe, book.getState);
    const shown = useBookLine(book, view, state.additions);
    const viewer = {
        ...shown,
        record: useRecordOutcome(view, shown.line),
        loading,
        failure,
        opening: null,
        book,
        state,
        view: reading ? { ...view, panel: "analyze" } : view,
        layout: bookLayout(1280, 800),
        changed: new Set(),
        actions: { markChanged: () => undefined, settleNotice: () => undefined, ...actions },
        setPreview: () => undefined,
    } as unknown as BookViewer;
    return (
        <BookViewerContext value={viewer}>
            <SimilarAskProvider>
                <Body reading={reading} height={height} />
            </SimilarAskProvider>
        </BookViewerContext>
    );
}

function Body({ reading, height = 2000 }: Pick<PageProps, "reading" | "height">) {
    const analysis = {
        reading: reading?.running === true,
        open: reading !== undefined,
    } as AnalysisSwitch;
    const readings = new Map(reading ? [[reading.sfen, reading]] : []);
    const table = useMoveTable(analysis, readings, { fits: 3, near: 0 });
    const size = { width: 478, height };
    return <CandidateBody table={table} analysis={analysis} ready {...size} told={false} />;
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
    expect(choose.mock.lastCall?.[0]).toBe("2g2f");
});

const NAMES = ["2六歩", "7六歩", "1六歩", "9六歩", "5六歩"];
const names = () =>
    screen.getAllByRole("button").map((row) => row.getAttribute("aria-label")?.split(",")[0]);

it("欄に入る手だけを出し、「ほか n」を押すと残りがその下に続き、また畳める", async () => {
    const { book } = createTestBook({ "": "2g2f:44 7g7f:40 1g1f:14 9g9f:13 5g5f:0" });
    render(<Page book={book} />);
    fireEvent.click(await screen.findByRole("button", { name: "1手目 ほか2" }));
    expect(names()).toEqual([...NAMES, "たたむ"]);
    fireEvent.click(screen.getByRole("button", { name: "たたむ" }));
    expect(names()).toEqual([...NAMES.slice(0, 3), "1手目 ほか2"]);
});

it("欄の高さは、出している行の分だけにする", async () => {
    const { book } = createTestBook({ "": "2g2f:44" });
    render(<Page book={book} />);
    await screen.findByRole("button", { name: /^2六歩/ });
    const scroller = screen.getByRole("list").parentElement;
    expect(scroller?.style.height).toBe(rem(bookLayout(1280, 800).moveRow));
});

describe("定跡の終わり", () => {
    const line = { ...VIEW.line, moves: ["2g2f"] };
    const views = {
        棋譜: openLine(VIEW, line, "kifu", { ply: 1 }).view,
        自分で選んだ手順: startView(line, 1),
    };
    const setUp = (lines: Record<string, string>, view: BookView) => {
        const book = { ...createTestBook(lines).book, similar: async () => undefined };
        const choose = vi.fn();
        render(<Page book={book} view={view} actions={{ choose }} />);
        return choose;
    };

    it.each(Object.entries(views))(
        "%sで来ても、1 手で定跡に戻れるなら、そう書いて手を並べる",
        async (_, view) => {
            const choose = setUp({ "": "2g2f:44", "2g2f 3c3d": "7g7f:35" }, view);
            await screen.findByText("ここから定跡に戻れます");
            fireEvent.click(await screen.findByRole("button", { name: /^3四歩/ }));
            expect(choose.mock.lastCall?.[0]).toBe("3c3d");
        },
    );

    it.each([
        ["棋譜", "この先の手は定跡にありません"],
        ["自分で選んだ手順", "定跡は1手目 ☗2六歩 までです"],
    ] as const)("%sで来て、戻れる手が無ければ、終わりだと書く", async (from, text) => {
        setUp({ "": "2g2f:44" }, views[from]);
        await screen.findByText(text);
    });
});

describe("送った位置", () => {
    const { moveRow } = bookLayout(1280, 800);
    const { book } = createTestBook({
        "": "2g2f:44 7g7f:40 1g1f:14 9g9f:13 5g5f:0 4g4f:0 3g3f:0 6g6f:0 6i7h:0 4i5h:0",
        "2g2f": "3c3d:44 8c8d:40 1c1d:30 9c9d:20 5c5d:10",
        "2g2f 3c3d": "7g7f:44",
        "2g2f 3c3d 7g7f": "4c4d:44",
        "2g2f 3c3d 7g7f 4c4d": "3i4h:44",
    });
    const scroller = () => screen.getByRole("list").parentElement as HTMLElement;
    const scrollTo = (top: number) => {
        scroller().scrollTop = top;
        fireEvent.scroll(scroller());
    };
    async function press(name: string | RegExp) {
        const button = await screen.findByRole("button", { name });
        await act(async () => void fireEvent.click(button));
    }

    it("「ほか n」を押しても、行の続きを開いても、送らずに押した所の下へ続ける", async () => {
        render(<Page book={book} height={28 + 3 * moveRow} />);
        await press("1手目 ほか7");
        expect(scroller().scrollTop).toBe(0);
        expect(document.querySelector("[data-more-below]")).toBeTruthy();
        await press(/^2六歩 の続き/);
        await screen.findByRole("button", { name: "5手目 ☗4八銀" });
        expect(scroller().scrollTop).toBe(0);
    });

    it("「1位へ」を押すか、別の局面へ移ると、いちばん上から見せる", async () => {
        const page = (view: BookView) => <Page book={book} view={view} height={28 + 3 * moveRow} />;
        const { rerender } = render(page(VIEW));
        await press("1手目 ほか7");
        scrollTo(6 * moveRow);
        await press("1位へ");
        expect(scroller().scrollTop).toBe(0);
        expect(screen.queryByRole("button", { name: "1位へ" })).toBeNull();
        scrollTo(200);
        rerender(page(startView({ ...VIEW.line, moves: ["2g2f"] }, 1)));
        await screen.findByRole("button", { name: /^3四歩/ });
        expect(scroller().scrollTop).toBe(0);
    });
});

/** 読み上げる所に書いたこと。 */
const spoken = () => screen.getAllByRole("status").map(({ textContent }) => textContent);

describe("検討", () => {
    /** 定跡にある局面では、並び替わる手の中に、定跡の手・「ほか」の中の手・定跡に無い手がある。 */
    const IN_BOOK = { "": "2g2f:44 7g7f:40 1g1f:30 9g9f:-60 5g5f:-90" };
    const POOL = ["2g2f", "7g7f", "9g9f", "4g4f", "3g3f", "6g6f", "6i7h"];

    /** 足す・取り消すが効く定跡と、読みを進められる画面。 */
    function setUp(tree: Record<string, string>, similar: SimilarPosition[] = []) {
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
            similar: async (_: unknown, onFound: (found: SimilarPosition) => void) =>
                similar.forEach(onFound),
        } as unknown as typeof base;
        const actions = {
            choose: vi.fn(),
            notify: vi.fn(),
            settleNotice: vi.fn(),
            setPanel: vi.fn(),
        };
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
        60_000,
    );

    it("値を替えたことは読み上げでだけ伝え、取り消したら、元に戻すボタンを出す", async () => {
        const { read, notify, settleNotice, groups } = setUp(IN_BOOK);
        await read(testReading(HIRATE, 9, "7g7f:70 2g2f:60"));
        const press = (name: string, detail = 1) =>
            act(async () => void fireEvent.click(screen.getByRole("button", { name }), { detail }));
        await press("7六歩 替える");
        expect(spoken().join()).toMatch(/☗7六歩 を .+ に替えました/);
        expect(notify).not.toHaveBeenCalled();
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

        // 足し直したら、出ている「元に戻す」は要らない。
        settleNotice.mockClear();
        await press("7六歩 替える");
        expect(settleNotice).toHaveBeenCalledOnce();
    });

    it.each([
        ["手前の評価値も変わったら", "3四歩 足す", "8c8d:40", "☖3四歩 を +50 で定跡に足しました"],
        ["値を替えて手前も変わったら", "8四歩 替える", "8c8d:60", "☖8四歩 を +60 に替えました"],
        ["先の手から値が決まったら", "3四歩 足す", "3c3d:0", "☖3四歩 を 0 で定跡に足しました"],
    ])("%s、「%s」を押した知らせに書く", async (_, name, added, told) => {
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
        const reading = testReading(sfen, 12, "3c3d:50 8c8d:60");
        const actions = { notify: vi.fn() };
        render(<Page book={book} view={view} reading={reading} actions={actions} />);
        fireEvent.click(await screen.findByRole("button", { name }));
        await waitFor(() => expect(actions.notify).toHaveBeenCalledExactlyOnceWith({ message }));
    });

    it("押し下げてから離すまでに読みが進んでも、押したときに出ていた値を入れる", async () => {
        const { read, add } = setUp(IN_BOOK);
        const at = (depth: number, value: number) =>
            read(testReading(HIRATE, depth, `7g7f:${value} 2g2f:60`));
        const button = () => screen.getByRole("button", { name: /^7六歩 .*替える/ });
        const values = () => add.mock.calls.map(([[step]]) => [step.value, step.depth]);
        let hit: Element | null = null;
        vi.spyOn(document, "elementFromPoint").mockImplementation(() => hit);
        const mouse = { pointerType: "mouse" };

        await at(9, 129);
        fireEvent.pointerDown(button(), mouse);
        await at(10, 175);
        await act(async () => void fireEvent.click(button(), { detail: 1 }));
        expect(values()).toEqual([[129, 9]]);
        await act(
            async () => void fireEvent.click(screen.getByRole("button", { name: /取り消す/ })),
        );

        // ボタンの外で離すか、送り始めて取り消されたら、次に押したときには前の値を使わない。
        const touch = { pointerType: "touch" };
        const releases = [
            () => fireEvent.pointerLeave(button(), mouse),
            () => fireEvent.pointerUp(button(), touch),
            () => fireEvent.pointerCancel(button(), touch),
        ];
        for (const [i, release] of releases.entries()) {
            await at(11 + i * 2, 100 + i);
            fireEvent.pointerDown(button(), mouse);
            release();
            await at(12 + i * 2, 200 + i);
            await act(async () => void fireEvent.click(button(), { detail: 1 }));
            expect(values().at(-1)).toEqual([200 + i, 12 + i * 2]);
            const undo = screen.getByRole("button", { name: /取り消す/ });
            await act(async () => void fireEvent.click(undo));
        }

        // 指を離してから click が届くまでに外れても、押したときの値のまま。
        await at(20, 70);
        fireEvent.pointerDown(button(), touch);
        hit = button();
        fireEvent.pointerUp(button(), touch);
        fireEvent.pointerLeave(button(), touch);
        await at(21, 90);
        await act(async () => void fireEvent.click(button(), { detail: 1 }));
        expect(values().at(-1)).toEqual([70, 20]);
    });

    it("指で押している間に読みが定跡と同じ値になっても、押したことを無くさない", async () => {
        const { read, add } = setUp(IN_BOOK);
        const at = (depth: number, value: number) =>
            read(testReading(HIRATE, depth, `7g7f:${value} 2g2f:60`));
        const button = () => screen.queryByRole("button", { name: "7六歩 替える" });
        const pressed = () => button() as HTMLElement;
        vi.spyOn(document, "elementFromPoint").mockImplementation(button);
        const touch = { pointerType: "touch" };

        await at(9, 57);
        fireEvent.pointerOver(pressed(), touch);
        fireEvent.pointerDown(pressed(), touch);
        await at(10, 40);
        const target = pressed();
        fireEvent.pointerUp(target, touch);
        fireEvent.pointerOut(target, touch);
        await at(11, 40);
        await act(async () => void fireEvent.click(target, { detail: 1 }));
        expect(add.mock.calls.map(([[step]]) => [step.value, step.depth])).toEqual([[57, 9]]);
        // 替えることが無くなったら、ボタンも消える。
        await waitFor(() => expect(button()).toBeNull());
    });

    /** 行の、今の読みの値。 */
    const readAt = (name: string) =>
        screen
            .getByRole("button", { name: new RegExp(`^${name}, `) })
            .getAttribute("aria-label")
            ?.match(/今の読み ([+-]\d+)/)?.[1];

    /** 最善の印の付いた行の手。 */
    const filled = () =>
        [...document.querySelectorAll("[data-book-candidate]")]
            .filter((row) => row.querySelector("[class~='fill-wafuu-shu']"))
            .map((row) => row.textContent?.slice(0, 3));

    it("「ほか n」にマウスが載っている間は、値だけを替えて、行を足さない", async () => {
        const { read } = setUp(IN_BOOK);
        await read(testReading(HIRATE, 9, "2g2f:50 7g7f:40"));
        const before = rows();
        const more = screen.getByRole("button", { name: /^1手目 ほか/ });
        fireEvent.pointerOver(more, { pointerType: "mouse" });
        await read(testReading(HIRATE, 10, "4g4f:80 2g2f:55 7g7f:40"));
        expect([rows(), readAt("2六歩")]).toEqual([before, "+55"]);
        fireEvent.pointerOver(document.querySelectorAll("[data-book-candidate]")[0]);
        expect(rows()).toEqual([...before.slice(0, -1), "4六歩", "1手目"]);
    });

    it("行のボタンにマウスが載っている間は、その行の値を止め、見えている値を入れる", async () => {
        const { read, add } = setUp(IN_BOOK);
        await read(testReading(HIRATE, 9, "2g2f:50 7g7f:60"));
        const button = screen.getByRole("button", { name: "2六歩 替える" });
        fireEvent.pointerOver(button, { pointerType: "mouse" });
        await read(testReading(HIRATE, 10, "2g2f:55 7g7f:65"));
        expect([readAt("2六歩"), readAt("7六歩")]).toEqual(["+50", "+65"]);
        await act(async () => void fireEvent.click(button, { detail: 1 }));
        expect(add.mock.lastCall?.[0]).toMatchObject([{ usi: "2g2f", value: 50, depth: 9 }]);
        fireEvent.pointerOver(document.querySelectorAll("[data-book-candidate]")[0]);
        expect(readAt("2六歩")).toBe("+55");
    });

    it("下に続く似た局面の札にマウスが載っていても、読んだ手の行を足す", async () => {
        const similar = {
            sfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w -",
            turn: "gote",
            differences: [{ kind: "added", square: "7f", piece: "P" }],
            changes: 1,
            places: 1,
            squares: ["7f"],
            best: { usi: "8c8d", value: 38 },
        } as const;
        const { read } = setUp({}, [similar as unknown as SimilarPosition]);
        await read(testReading(HIRATE, 9, "2g2f:50"));
        const card = await screen.findByRole("button", { name: /か所違いの局面/ });
        fireEvent.pointerOver(screen.getByRole("button", { name: "2六歩 足す" }));
        await read(testReading(HIRATE, 10, "2g2f:50 7g7f:40"));
        expect(rows()).toEqual(["2六歩"]);
        fireEvent.pointerOver(card, { pointerType: "mouse" });
        expect(rows()).toEqual(["2六歩", "7六歩"]);
        await read(testReading(HIRATE, 11, "2g2f:50 7g7f:40 1g1f:30"));
        expect(rows()).toEqual(["2六歩", "7六歩", "1六歩"]);
    });

    it("マウスを載せたまま待っていれば、止めた値も 3 秒ごとに新しくする", async () => {
        const { read, add } = setUp(IN_BOOK);
        await read(testReading(HIRATE, 9, "2g2f:50 7g7f:60"));
        const button = screen.getByRole("button", { name: "2六歩 替える" });
        vi.useFakeTimers();
        try {
            fireEvent.pointerOver(button, { pointerType: "mouse" });
            await read(testReading(HIRATE, 10, "2g2f:55 7g7f:60"));
            const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
            await wait(2900);
            expect(readAt("2六歩")).toBe("+50");
            await wait(200);
            expect(readAt("2六歩")).toBe("+55");
            await read(testReading(HIRATE, 11, "2g2f:70 7g7f:60"));
            expect(readAt("2六歩")).toBe("+55");
            await wait(3000);
            await act(async () => void fireEvent.click(button, { detail: 1 }));
            expect(add.mock.lastCall?.[0]).toMatchObject([{ usi: "2g2f", value: 70, depth: 11 }]);
        } finally {
            vi.useRealTimers();
        }
    });

    it("深さは、並んでいる値のいちばん浅い所から深い所までを書く", async () => {
        const { read } = setUp(IN_BOOK);
        const [deep, late] = testReading(HIRATE, 24, "2g2f:50 7g7f:40").moves;
        await read({
            ...testReading(HIRATE, 24, "2g2f:50"),
            placed: [deep, { ...late, depth: 20 }],
        });
        expect(screen.getByText("深さ 20〜24")).toBeTruthy();
        await read(testReading(HIRATE, 24, "2g2f:50 7g7f:40"));
        expect(screen.getByText("深さ 24")).toBeTruthy();
    });

    it("値を止めている間も、最善の印は、見えている値がいちばん良い手に付ける", async () => {
        const { read } = setUp(IN_BOOK);
        await read(testReading(HIRATE, 9, "2g2f:50 7g7f:40"));
        const button = screen.getByRole("button", { name: "2六歩 替える" });
        fireEvent.pointerOver(button, { pointerType: "mouse" });
        await read(testReading(HIRATE, 10, "2g2f:90 7g7f:70"));
        expect([readAt("2六歩"), readAt("7六歩"), filled()]).toEqual(["+50", "+70", ["7六歩"]]);
        fireEvent.pointerOver(document.querySelectorAll("[data-book-candidate]")[0]);
        expect([readAt("2六歩"), filled()]).toEqual(["+90", ["2六歩"]]);
    });

    it("今の読みで最善の 1 手にだけ印を付け、行の順は変えず、順位の数字も出さない", async () => {
        const { read } = setUp(IN_BOOK);
        await read(testReading(HIRATE, 9, "2g2f:50 7g7f:40"));
        const before = rows();
        expect(filled()).toEqual(["2六歩"]);
        await read(testReading(HIRATE, 10, "7g7f:80 2g2f:50"));
        expect(filled()).toEqual(["7六歩"]);
        expect(rows()).toEqual(before);
    });

    it("止めた後は読んだ値を残し、「読みを隠す」で元の表に戻す", async () => {
        const { read, setPanel } = setUp(IN_BOOK);
        await read(testReading(HIRATE, 16, "7g7f:80 2g2f:50"));
        expect(screen.getByText("深さ 16")).toBeTruthy();
        expect(screen.queryByRole("button", { name: "読みを隠す" })).toBeNull();
        await read(testReading(HIRATE, 16, "7g7f:80 2g2f:50", { running: false }));
        expect(screen.getByText("深さ 16")).toBeTruthy();
        expect(screen.getByRole("button", { name: /^7六歩, .*今の読み \+80, 1位/ })).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "読みを隠す" }));
        expect(setPanel).toHaveBeenCalledExactlyOnceWith("moves");
    });

    it("先の手から値が決まる手では、替えられる局面へ移るボタンを出す", async () => {
        const tree = { "": "2g2f:44 7g7f:40", "2g2f": "8c8d:44", "2g2f 8c8d": "7g7f:44" };
        const { read, add, choose } = setUp(tree);
        await read(testReading(HIRATE, 9, "2g2f:50 7g7f:70"));
        await screen.findByRole("button", { name: "7六歩 替える" });
        const button = screen.getByRole("button", { name: "2六歩 3手目を読む" });
        expect(button.textContent).toBe("3手目を読む");
        fireEvent.click(button);
        await waitFor(() => expect(choose.mock.calls).toEqual([["2g2f", 0, ["8c8d"]]]));
        expect(add).not.toHaveBeenCalled();
    });

    it("最善の続きをたどっている間に別の局面へ移ったら、移った先の手順を替えない", async () => {
        const PATH = ["2g2f", "8c8d", "2f2e", "8d8e", "7g7f", "4a3b"];
        const tree = Object.fromEntries(
            PATH.map((usi, i) => [PATH.slice(0, i).join(" "), `${usi}:44`]),
        );
        const { book: base } = createTestBook(tree);
        const traced = deferred<AheadMove>();
        const continuation = vi.fn((..._: Parameters<typeof base.continuation>) => traced.promise);
        const book: typeof base = { ...base, continuation, similar: async () => undefined };
        const actions = { choose: vi.fn() };
        const reading = testReading(HIRATE, 9, "2g2f:50");
        const { rerender } = render(<Page book={book} reading={reading} actions={actions} />);
        fireEvent.click(
            await screen.findByRole("button", { name: `2六歩 ${t("bookPage.analyze.readAhead")}` }),
        );
        expect(continuation).toHaveBeenCalledOnce();
        const view = startView({ ...VIEW.line, moves: ["7g7f"] }, 1);
        rerender(<Page book={book} view={view} reading={reading} actions={actions} />);
        expect(continuation.mock.calls[0][1]?.aborted).toBe(true);
        const replies = PATH.slice(1);
        await act(async () =>
            traced.resolve({ usi: "2g2f", count: replies.length, replies, end: "stop" }),
        );
        expect(actions.choose).not.toHaveBeenCalled();
    });

    it("足した手が変わったら、着いた先の値を調べ直すまで、前の値を書いたボタンを受け付けない", async () => {
        const moves = ["7g7f", "3c3d"];
        const tree = { "": "2g2f:44", "2g2f 3c3d 7g7f": "8c8d:35" };
        const { book: base, setState } = createTestBook(tree);
        const { book: after } = createTestBook({ ...tree, "2g2f 3c3d 7g7f": "8c8d:55" });
        const add = vi.fn(async (steps: AddedStep[]) => testGroup({ id: "1", steps }));
        const again = deferred();
        const book: typeof base = {
            ...base,
            additions: { ...base.additions, add, settle: async () => undefined },
            async position(...asked) {
                if (base.getState().additions.moves === 0) return base.position(...asked);
                await again.promise;
                return after.position(...asked);
            },
            similar: async () => undefined,
        };
        const view = startView({ start: HIRATE, startPly: 0, moves }, 2);
        const reading = testReading(walkLine(view.line)[2].sfen, 12, "2g2f:50");
        render(<Page book={book} view={view} reading={reading} actions={{ notify: vi.fn() }} />);
        const press = async (name: string) => {
            const button = await screen.findByRole("button", { name });
            await act(async () => void fireEvent.click(button, { detail: 1 }));
            return button;
        };
        await screen.findByRole("button", { name: "2六歩 +35で3手足す" });
        const { additions } = base.getState();
        await act(async () => setState({ additions: { ...additions, moves: 1 } }));
        const old = await press("2六歩 +35で3手足す");
        expect(old.getAttribute("aria-disabled")).toBe("true");
        expect(add).not.toHaveBeenCalled();
        await act(async () => again.resolve());
        await press("2六歩 +55で3手足す");
        expect(add).toHaveBeenCalledOnce();
    });

    it("定跡にない局面では、初めから良い順に並べ、止めるまで並べ替えない", async () => {
        const { read } = setUp({});
        const [best, second, third] = testReading(HIRATE, 5, "4g4f:30 6i7h:20 3g3f:10").moves;
        await read(
            testReading(HIRATE, 5, "4g4f:30 6i7h:20 3g3f:10", { placed: [third, second, best] }),
        );
        await waitFor(() => expect(rows()).toEqual(["4六歩", "7八金", "3六歩"]));
        const turned = "3g3f:40 4g4f:30 6i7h:20";
        await read(testReading(HIRATE, 6, turned));
        expect(rows()).toEqual(["4六歩", "7八金", "3六歩"]);
        await read(testReading(HIRATE, 6, turned, { running: false }));
        expect(rows()).toEqual(["3六歩", "4六歩", "7八金"]);
    });

    it("止めて並べ替えた直後は、行のボタンを押しても足さず、動き終えてから足す", async () => {
        const { read, add } = setUp({});
        await read(testReading(HIRATE, 5, "4g4f:30 6i7h:20 3g3f:10"));
        const button = await screen.findByRole("button", { name: "4六歩 足す" });
        await waitFor(() => expect(button.getAttribute("aria-disabled")).toBeNull());
        vi.useFakeTimers();
        try {
            await read(testReading(HIRATE, 6, "3g3f:40 4g4f:30 6i7h:20", { running: false }));
            const press = () => act(async () => void fireEvent.click(button, { detail: 1 }));
            await press();
            await act(() => vi.advanceTimersByTimeAsync(800));
            // 押し間違えて、続けて押し直した分も受け付けない。
            await press();
            expect(add).not.toHaveBeenCalled();
            await act(() => vi.advanceTimersByTimeAsync(200));
            await press();
            expect(add.mock.lastCall?.[0]).toMatchObject([{ usi: "4g4f", value: 30 }]);
        } finally {
            vi.useRealTimers();
        }
    });

    it("「読みを隠す」にマウスを載せたまま押しても、次の検討で、読めた手の行が並ぶ", async () => {
        const { book: base } = createTestBook({});
        const book: typeof base = { ...base, similar: async () => undefined };
        const read = testReading(HIRATE, 5, "4g4f:30 6i7h:20");
        const { rerender } = render(<Page book={book} reading={{ ...read, running: false }} />);
        fireEvent.pointerOver(await screen.findByRole("button", { name: "読みを隠す" }));
        rerender(<Page book={book} />);
        await waitFor(() => expect(rows()).toEqual([]));
        rerender(<Page book={book} reading={read} />);
        await waitFor(() => expect(rows()).toEqual(["4六歩", "7八金"]));
    });

    it("今の読みで最善の行のボタンだけを目立たせる", async () => {
        const { book: base } = createTestBook({ "": "6i7h:20" });
        const add = vi.fn(async (steps: AddedStep[]) => testGroup({ id: "1", steps }));
        const book: typeof base = {
            ...base,
            additions: { ...base.additions, add, settle: async () => undefined },
            async line(...asked) {
                const found = await base.line(...asked);
                const positions = found.positions.map((position) => ({
                    ...position,
                    moves: position.moves.map((move) => ({ ...move, origin: "added" as const })),
                }));
                return { ...found, positions };
            },
        };
        const at = (value: number) => (
            <Page book={book} reading={testReading(HIRATE, 5, `4g4f:${value} 6i7h:20`)} />
        );
        const { rerender } = render(at(30));
        const button = () => screen.findByRole("button", { name: "4六歩 足す" });
        expect((await button()).className).toContain("font-semibold");
        rerender(at(10));
        expect((await button()).className).not.toContain("font-semibold");
        fireEvent.click(await button(), { detail: 1 });
        await waitFor(() => expect(add.mock.lastCall?.[0]).toMatchObject([{ usi: "4g4f" }]));
    });
});

it("候補手の無い局面で読めなくなっても、知らせは 1 つだけ出す", async () => {
    const { book: base } = createTestBook({ "2g2f": "8c8d:38" });
    const similar = async () => Promise.reject(new Error("gone"));
    const book: typeof base = { ...base, similar };
    const { rerender } = render(<Page book={book} />);
    await screen.findByText("似た局面を探せませんでした");
    rerender(<Page book={book} failure="gone" />);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    screen.getByText(/定跡ファイルを読めなくなりました/);
    // 検討の間は、上に読みの表が残る。
    const reading = testReading(HIRATE, 5, "4g4f:30 6i7h:20");
    rerender(<Page book={book} failure="gone" reading={reading} />);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
});

it("候補手の無い局面で検討中に、似た局面を出し終えてから読めなくなっても、読めた手を残して知らせる", async () => {
    const { book: base } = createTestBook({ "2g2f": "8c8d:38" });
    const book: typeof base = { ...base, similar: async () => undefined };
    const at = { book, reading: testReading(HIRATE, 5, "4g4f:30 6i7h:20") };
    const { rerender } = render(<Page {...at} />);
    await screen.findByText("似た局面は定跡にありません");
    const rows = screen.getByRole("list");
    rerender(<Page {...at} failure="gone" />);
    expect(screen.getByRole("alert").textContent).toContain("定跡ファイルを読めなくなりました");
    expect(screen.getByRole("list")).toBe(rows);
    expect(rows.textContent).toContain("4六歩");
    expect(screen.queryByRole("region", { name: "似た局面" })).toBeNull();
});

it("候補手のある局面で検討中に読めなくなったら、行を残し、表をその分だけ低くして下で知らせる", async () => {
    vi.stubGlobal("ResizeObserver", function ResizeObserver(measure: () => void) {
        return { observe: () => measure(), disconnect: () => undefined };
    });
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(48);
    const { book } = createTestBook({ "": "2g2f:44 7g7f:40 1g1f:14" });
    const at = { book, height: 128, reading: testReading(HIRATE, 5, "2g2f:30 7g7f:20") };
    const { rerender } = render(<Page {...at} />);
    await screen.findByRole("button", { name: /^2六歩/ });
    const tableHeight = () => screen.getByRole("list").parentElement?.style.height;
    expect(tableHeight()).toBe(rem(100));
    rerender(<Page {...at} failure="gone" />);
    const notice = screen.getByRole("alert");
    expect(notice.textContent).toContain("定跡ファイルを読めなくなりました");
    const rows = screen.getByRole("list");
    expect(rows.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(tableHeight()).toBe(rem(52));
    // 1 行も残らない低い窓では、知らせを先に出し、表と続けて送る。上下のキーも、手でなく欄を送る。前に送った位置は残さない。
    const outer = notice.closest('[style*="max-height"]') as HTMLElement;
    outer.scrollTop = 40;
    rerender(<Page {...at} height={90} failure="gone" />);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.getByRole("alert")).toBe(notice);
    expect(screen.getByRole("list")).toBe(rows);
    expect(outer.scrollTop).toBe(0);
    expect(rows.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    const scroller = () => screen.getByRole("alert").closest(".overflow-y-auto[data-kifu-scroll]");
    expect(rows.closest("[data-kifu-scroll]")).toBe(scroller());
    // 見ているだけの間は、表の代わりに知らせる。
    rerender(<Page {...at} reading={undefined} failure="gone" />);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.queryByRole("list")).toBeNull();
    expect(scroller()).not.toBeNull();
});

it("外の欄に送らせる間も、最善の手へ送る札の矢印は、見えないまま通り過ぎた行のある側を向く", async () => {
    const observers = new Map<object, (above: boolean) => void>();
    vi.stubGlobal(
        "IntersectionObserver",
        function IntersectionObserver(
            callback: (entries: { intersectionRatio: number }[]) => void,
            { rootMargin = "" }: IntersectionObserverInit,
        ) {
            // 前と同じ割合なら、ブラウザは知らせない。
            let last: number | null = null;
            const observer = {
                observe: () => {
                    observers.set(observer, (above) => {
                        const intersectionRatio = above && !rootMargin.startsWith("-") ? 1 : 0;
                        if (intersectionRatio !== last) callback([{ intersectionRatio }]);
                        last = intersectionRatio;
                    });
                },
                disconnect: () => observers.delete(observer),
            };
            return observer;
        },
    );
    const { book: base } = createTestBook({ "2g2f": "8c8d:38" });
    const book: typeof base = { ...base, similar: async () => undefined };
    render(<Page book={book} reading={testReading(HIRATE, 5, "4g4f:30 6i7h:20")} />);
    await screen.findByText("似た局面は定跡にありません");
    const pointsUp = (above: boolean) => {
        act(() => {
            for (const move of observers.values()) move(above);
        });
        const icon = document.querySelector("[data-book-to-row] svg:last-child");
        return icon?.classList.contains("rotate-180");
    };
    expect([false, true, false].map(pointsUp)).toEqual([false, true, false]);
    vi.unstubAllGlobals();
});

it("似た局面まで送ったら、表の列の名前を上に残さない", async () => {
    const { book: base } = createTestBook({ "2g2f": "8c8d:38" });
    const book: typeof base = { ...base, similar: async () => undefined };
    render(<Page book={book} reading={testReading(HIRATE, 5, "4g4f:30 6i7h:20")} />);
    const cards = await screen.findByRole("region", { name: "似た局面" });
    const range = document.querySelector(".sticky")?.parentElement;
    expect(range?.querySelector("[data-book-row]")).toBeTruthy();
    expect(range?.contains(cards)).toBe(false);
});

it("開き直している間は、進みを出し、もう一度押しても初めからやり直さない", () => {
    const openBook = vi.fn();
    const at = (opening: BookViewer["opening"]) => {
        const book = { id: SAMPLE_ID };
        const viewer = { book, failure: "gone", opening, actions: { openBook } };
        return (
            <BookViewerContext value={viewer as unknown as BookViewer}>
                <UnreadableBook />
            </BookViewerContext>
        );
    };
    const { rerender } = render(at(null));
    const button = screen.getByRole("button", { name: "もう一度" });
    fireEvent.click(button);
    expect(openBook).toHaveBeenCalledOnce();
    expect(screen.queryByRole("progressbar")).toBeNull();
    rerender(at({ progress: { done: 25, total: 100 } }));
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("25");
    fireEvent.click(button);
    expect(openBook).toHaveBeenCalledOnce();
    rerender(at(null));
    fireEvent.click(button);
    expect(openBook).toHaveBeenCalledTimes(2);
});

it.each([
    ["unsorted", "並べ替えていない大きな定跡は開けません", "別のファイルを選ぶ", { kind: "file" }],
    ["gone", "定跡ファイルを読めなくなりました", "選び直す", { kind: "recent", id: "mine" }],
])("%s で読めなくなったら、理由に合うファイルの選び方を出す", async (code, text, label, source) => {
    const file = new File([], "b.db");
    const handle = { getFile: async () => file };
    vi.stubGlobal("showOpenFilePicker", async () => [handle]);
    const openBook = vi.fn();
    const actions = { openBook };
    const viewer = { book: { id: "mine" }, failure: code, opening: null, actions };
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
