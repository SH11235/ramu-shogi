import { IDBFactory } from "fake-indexeddb";
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, inject, it, vi } from "vitest";
import * as wasm from "../pkg/book_wasm.js";
import { type BookEnv, createBookClient } from "./client";
import { createDevice, createLocks, createWorkers } from "./test-support";
import type {
    AddedStep,
    AheadMove,
    BookClient,
    BookLine,
    BookState,
    CutResult,
    ExportResult,
    OpenBook,
    RecentBook,
    SeenPlace,
    SimilarPosition,
} from "./types";
import type { BookWasm, WasmBook } from "./wasm";

declare module "vitest" {
    interface ProvidedContext {
        wasm: string;
        sample: string;
    }
}

const decoded = (name: "wasm" | "sample") =>
    Uint8Array.from(atob(inject(name)), (char) => char.charCodeAt(0));

wasm.initSync({ module: decoded("wasm") });

const START = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b -";
const P76 = "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w -";
const P96 = "lnsgkgsnl/1r5b1/ppppppppp/9/9/P8/1PPPPPPPP/1B5R1/LNSGKGSNL w -";
const P26 = "lnsgkgsnl/1r5b1/ppppppppp/9/9/7P1/PPPPPPP1P/1B5R1/LNSGKGSNL w -";
const P76_34 = "lnsgkgsnl/1r5b1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL b -";
const P76_34_26 = "lnsgkgsnl/1r5b1/pppppp1pp/6p2/9/2P4P1/PP1PPPP1P/1B5R1/LNSGKGSNL w -";
const P76_34_26_84 = "lnsgkgsnl/1r5b1/p1pppp1pp/1p4p2/9/2P4P1/PP1PPPP1P/1B5R1/LNSGKGSNL b -";

/** ファイルの値は手番側。どの局面の 1 位の値も、1 手前の手の値と合う。 */
const ENTRIES = [
    [START, 1, ["7g7f 3c3d 30 10 1", "2g2f 8c8d 20 8 1"]],
    [P76, 2, ["3c3d 2g2f -30 9 1", "8c8d none -45 9 1"]],
    [P26, 2, ["8c8d none -20 7 1"]],
    [P76_34, 3, ["2g2f none 30 8 1"]],
] as const;

function bookFile({ name = "test.db", sorted = true, comment = "" } = {}) {
    const entries = [...ENTRIES].sort(([a], [b]) => (a > b === sorted ? 1 : -1));
    const text = entries.map(([sfen, ply, moves]) =>
        [`${comment}sfen ${sfen} ${ply}`, ...moves].join("\n"),
    );
    return new File([`#YANEURAOU-DB2016 1.00\n${text.join("\n")}\n`], name);
}

const KINGS = "4k4/9/9/9/9/9/9/9/4K4 b";
/** 玉だけの盤で、先手の持ち駒が違う 1 万通り。`.db` の順に並ぶ。 */
function manyHands() {
    const upTo = (piece: string, count: number) =>
        Array.from({ length: count + 1 }, (_, n) => (n > 1 ? `${n}${piece}` : n ? piece : ""));
    const hands = upTo("G", 4).flatMap((golds) =>
        upTo("S", 4).flatMap((silvers) =>
            upTo("N", 4).flatMap((knights) =>
                upTo("L", 4).flatMap((lances) =>
                    upTo("P", 18).map((pawns) => golds + silvers + knights + lances + pawns),
                ),
            ),
        ),
    );
    return hands.slice(1, 10_001).sort();
}
const handEntry = (hand: string, value = 0) => `sfen ${KINGS} ${hand} 1\n5i5h none ${value} 1 1\n`;

/** 印を作るときに読まない所の値だけが違う、64MB を超える定跡。 */
function bigBookFile({ name = "big.db", value = 30, lastModified = 1 } = {}) {
    const padding = `# ${"x".repeat(125)}\n`.repeat(52);
    const hands = manyHands();
    const parts = hands.flatMap((hand, i) => [handEntry(hand, i === 1234 ? value : 0), padding]);
    const file = new File(["#YANEURAOU-DB2016 1.00\n", ...parts], name, { lastModified });
    return { file, sfen: `${KINGS} ${hands[1234]}` };
}

const step = (sfen: string, ply: number, usi: string, value: number | null): AddedStep => ({
    sfen,
    ply,
    usi,
    value,
    depth: 5,
});
/** 端末の中に何も書けなくする。 */
const fillStorage = () =>
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => {
        throw new DOMException("full", "QuotaExceededError");
    });
const DEEPER = step(P76_34_26, 3, "8c8d", 42);
const line = (...moves: string[]): BookLine => ({ start: START, startPly: 0, moves });

interface BrowserOptions {
    quota?: number;
    opfs?: boolean;
    fetch?: (url: string) => Promise<Response>;
    wasm?: BookWasm<never>;
}

/** 1 つのブラウザ。`tab` ごとに別のタブになり、`restart` で全部のタブを閉じて開き直す。 */
function createBrowser({ fetch, wasm: engine, ...options }: BrowserOptions = {}) {
    const device = createDevice(options);
    let locks = createLocks();
    const workers = createWorkers({
        wasm: engine ?? (wasm as unknown as BookWasm<never>),
        storage: device.storage,
        fetch,
    });
    const { createWorker } = workers;
    const tab = (env: Partial<BookEnv> = {}) =>
        createBookClient({ createWorker, locks, storage: device.storage, ...env });
    /** 端末の中へ書くのを止め、続きを書かせる関数を返す。 */
    function pauseWriting() {
        let resume = () => {};
        device.gate.writing = new Promise<void>((resolve) => {
            resume = resolve;
        });
        return resume;
    }
    return {
        device,
        workers,
        tab,
        pauseWriting,
        restart() {
            locks = createLocks();
        },
    };
}

const until = (book: OpenBook, ready: (state: BookState) => boolean) =>
    vi.waitFor(() => expect(ready(book.getState())).toBe(true), { interval: 2, timeout: 5000 });
const surveyed = (book: OpenBook) => until(book, ({ propagated }) => propagated !== null);
const valuesReady = (book: OpenBook) =>
    until(book, ({ additions }) => additions.values !== "pending");
/** 一覧に見えている、その定跡の記録。 */
const seenIn = async (client: BookClient, { id }: { id: string }) =>
    (await client.recent()).find((row) => row.id === id) as RecentBook;
const lookUp = async (book: OpenBook, sfen: string, usi: string) =>
    (await book.position(sfen)).moves.find((move) => move.usi === usi)?.value;

function crash(): never {
    throw new WebAssembly.RuntimeError("unreachable");
}

/** 一部の口を差し替えた Wasm。 */
const patched = (patch: object) => ({ ...wasm, ...patch }) as unknown as BookWasm<never>;

type Method = (...input: unknown[]) => unknown;
/** 指定した口を、定跡を開くたびに `replace` の返すものに差し替える Wasm。 */
function replacing(method: keyof WasmBook, replace: (original: Method) => Method) {
    const Book = new Proxy(wasm.Book, {
        construct(target, args) {
            const book = Reflect.construct(target, args);
            book[method] = replace(book[method].bind(book));
            return book;
        },
    });
    return patched({ Book });
}

/** 指定した口が、`fails` のときに落ちる Wasm。渡すのは、全部の Worker とその Worker での呼ばれた回数。 */
function sabotage(method: keyof WasmBook, fails: (total: number, own: number) => boolean) {
    let total = 0;
    return replacing(method, (original) => {
        let own = 0;
        return (...input) => (fails(++total, ++own) ? crash() : original(...input));
    });
}

beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.stubGlobal("indexedDB", new IDBFactory());
});

describe("開く", () => {
    it("開いてすぐ引け、裏で局面数と伝播済みかを調べる", async () => {
        const book = await createBrowser().tab().open({ kind: "file", file: bookFile() });
        expect(book.format).toBe("db");
        await expect(book.opening()).resolves.toMatchObject({ start: START, moves: [] });
        const position = await book.position(P76);
        expect(position).toMatchObject({ known: true, turn: "gote" });
        expect(position.moves.map(({ usi, value, loss }) => [usi, value, loss])).toEqual([
            ["3c3d", 30, 0],
            ["8c8d", 45, 15],
        ]);
        await surveyed(book);
        expect(book.getState()).toMatchObject({
            positions: 4,
            indexing: null,
            propagated: true,
            unscored: false,
            writable: true,
            failure: null,
        });
        expect(book.getState()).toBe(book.getState());
    });

    it("値の書かれていない手を 0 と見せず、書き出しで 0 としたことを知らせる", async () => {
        const text = `#YANEURAOU-DB2016 1.00\nsfen ${START} 1\n7g7f none\n2g2f none -20 8 1\n`;
        const book = await createBrowser()
            .tab()
            .open({ kind: "file", file: new File([text], "test.db") });
        const { moves } = await book.position(START);
        expect(moves.map(({ usi, value, loss }) => [usi, value, loss])).toEqual([
            ["2g2f", -20, 0],
            ["7g7f", null, null],
        ]);
        expect(book.getState().unscored).toBeNull();
        await surveyed(book);
        expect(book.getState().unscored).toBe(true);
        await expect(book.startExport().result).resolves.toMatchObject({ unscored: 1 });
    });

    it("評価値の途中で切れた .db は、開くときも足した手として読むときも、切れていると断る", async () => {
        const client = createBrowser().tab();
        const text = await bookFile().text();
        const sign = "none -";
        const cut = text.slice(0, text.lastIndexOf(sign) + sign.length);
        const file = new File([cut], "test.db");
        const refused = { code: "truncated" };
        await expect(client.open({ kind: "file", file })).rejects.toMatchObject(refused);
        const book = await client.open({ kind: "file", file: bookFile() });
        await expect(book.additions.importFile(file)).rejects.toMatchObject(refused);
    });

    it("手順・先・1 手前・似た局面・同じ盤を引く", async () => {
        const book = await createBrowser().tab().open({ kind: "file", file: bookFile() });
        const { positions, end } = await book.line(line("7g7f"), { extend: 10 });
        expect(positions.map(({ move }) => move)).toEqual([null, "7g7f", "3c3d", "2g2f"]);
        expect(end).toBe("stop");
        const ahead: unknown[] = [];
        const request = { moves: ["7g7f", "9g9f"], line: line() };
        await book.ahead(request, (move) => ahead.push(move));
        expect(ahead).toMatchObject([
            { usi: "7g7f", replies: ["3c3d", "2g2f"] },
            { usi: "9g9f", count: 0 },
        ]);
        const opened = await book.continuation({ line: line(), move: "7g7f" });
        expect(opened).toEqual({
            usi: "7g7f",
            count: 2,
            replies: ["3c3d", "2g2f"],
            end: "stop",
        });
        const illegal = book.continuation({ line: line(), move: "7g7e" });
        await expect(illegal).rejects.toMatchObject({ code: "badRequest" });
        await expect(book.parents(P76)).resolves.toMatchObject([
            { move: "7g7f", position: { sfen: START } },
        ]);
        const found: SimilarPosition[] = [];
        await book.similar({ sfen: P76_34_26 }, (position) => found.push(position));
        // 盤を反転しても同じ形なので、探した局面と手番の合う向きで見つかる。
        expect(found[0]).toMatchObject({ sfen: P76_34.replace(" b ", " w "), changes: 1 });
        await expect(book.withBoard(P76.split(" ")[0] ?? "")).resolves.toEqual([P76]);
        await expect(book.route(P76_34)).resolves.toEqual({
            line: line("7g7f", "3c3d"),
            mirrored: false,
        });
        const pawn = "9/9/9/9/9/2P6/9/9/9";
        const placed = await book.placed(pawn);
        expect(placed.matched).toBe(2);
        expect(placed.positions[0]).toMatchObject({ sfen: P76, line: line("7g7f"), changes: 0 });
        await expect(book.placed("9/9/9/9/PP7/9/9/9/9")).resolves.toMatchObject({ matched: 0 });
    });

    it("同じ中身なら前の印と索引を使い、違えば別の定跡にする", async () => {
        const { tab } = createBrowser();
        const client = tab();
        const first = await client.open({ kind: "file", file: bookFile() });
        await surveyed(first);
        first.close();
        const again = await client.open({ kind: "file", file: bookFile({ name: "renamed.db" }) });
        expect(again.id).toBe(first.id);
        expect(again.name).toBe("renamed.db");
        expect(again.getState()).toMatchObject({ positions: 4, indexing: null });
        const other = await client.open({ kind: "file", file: bookFile({ comment: "# x\n" }) });
        expect(other.id).not.toBe(first.id);
        await expect(client.recent()).resolves.toHaveLength(2);
    });

    it("定跡でないものを断り、一覧に残さない", async () => {
        const client = createBrowser().tab();
        const file = new File(["hello"], "a.db");
        await expect(client.open({ kind: "file", file })).rejects.toMatchObject({
            code: "notBook",
        });
        await expect(client.recent()).resolves.toEqual([]);
    });

    it("並びの崩れた小さい .db は、並べ直して開く", async () => {
        const client = createBrowser().tab();
        const book = await client.open({ kind: "file", file: bookFile({ sorted: false }) });
        await surveyed(book);
        expect(book.getState()).toMatchObject({ positions: 4, failure: null });
        await expect(lookUp(book, START, "7g7f")).resolves.toBe(30);
    });

    it("後から並びの崩れが見つかったら、並べ直して、引いてあったものを引き直させる", async () => {
        // 開いたときに確かめる抜き取りから外れた所で、並びを崩す。
        const padding = `# ${"x".repeat(97)}\n`;
        const [start, p76, p26, p76_34] = ENTRIES.map(
            ([sfen, ply, moves]) => `${[`sfen ${sfen} ${ply}`, ...moves].join("\n")}\n`,
        );
        const file = new File(
            [
                "#YANEURAOU-DB2016 1.00\n",
                ...[p76_34, padding.repeat(1000), start, padding.repeat(1300), p76],
                ...[padding.repeat(40_000), p26],
            ],
            "test.db",
        );
        const book = await createBrowser().tab().open({ kind: "file", file });
        const { additions } = book.getState();
        await expect(book.position(START)).resolves.toMatchObject({ known: false });
        await surveyed(book);
        await expect(book.position(START)).resolves.toMatchObject({ known: true });
        expect(book.getState().additions).not.toBe(additions);
        expect(book.getState().additions).toEqual(additions);
    });

    it("開くのをやめたら、動いていた Worker を残さない", async () => {
        const { tab, workers } = createBrowser();
        const controller = new AbortController();
        const opening = tab().open(
            { kind: "file", file: bookFile() },
            { signal: controller.signal },
        );
        await vi.waitFor(() => expect(workers.alive()).toBe(1), { interval: 1 });
        controller.abort();
        await expect(opening).rejects.toMatchObject({ name: "AbortError" });
        expect(workers.alive()).toBe(0);
    });

    it("読めなくなったら、要求と状態の両方で分かる", async () => {
        const { tab, workers } = createBrowser();
        const file = bookFile();
        const book = await tab().open({ kind: "file", file });
        await surveyed(book);
        workers.gone.add(file);
        await expect(book.additions.importFile(file)).resolves.toBeGreaterThan(0);
        // 持ち越した塊では足りない所を読ませる。
        await expect(book.cut(CUT)).rejects.toMatchObject({ code: "gone" });
        expect(book.getState().failure).toBe("gone");
    });

    it("Wasm が落ちても、1 度なら起こし直して答える", async () => {
        const once = await createBrowser({ wasm: sabotage("position", (total) => total <= 1) })
            .tab()
            .open({ kind: "file", file: bookFile() });
        await expect(lookUp(once, START, "7g7f")).resolves.toBe(30);
        const twice = await createBrowser({ wasm: sabotage("position", (total) => total <= 2) })
            .tab()
            .open({ kind: "file", file: bookFile() });
        await expect(twice.position(START)).rejects.toMatchObject({ code: "crashed" });
        await expect(lookUp(twice, START, "7g7f")).resolves.toBe(30);
    });

    it("索引作りが途中で落ちたら 1 度だけやり直し、落ち続けるなら諦める", async () => {
        // 索引を 1 歩では作り終えられない大きさにする。
        const file = bookFile({ comment: `# ${"x".repeat(98)}\n`.repeat(15_000) });
        const isLater = (own: number) => own === 2;
        let crashes = 0;
        const once = await createBrowser({
            wasm: sabotage("index_step", (_, own) => isLater(own) && ++crashes <= 1),
        })
            .tab()
            .open({ kind: "file", file });
        await surveyed(once);
        expect(crashes).toBeGreaterThan(0);
        expect(once.getState()).toMatchObject({ positions: 4, failure: null });
        vi.stubGlobal("indexedDB", new IDBFactory());
        const always = await createBrowser({
            wasm: sabotage("index_step", (_, own) => isLater(own)),
        })
            .tab()
            .open({ kind: "file", file });
        await until(always, ({ failure }) => failure === "crashed");
        expect(always.getState().indexing).toBeNull();
        await expect(lookUp(always, START, "7g7f")).resolves.toBe(30);
    });

    it("並べ直している間にやめたら、中止として終わる", async () => {
        const controller = new AbortController();
        const sort_db = (bytes: Uint8Array) => {
            controller.abort();
            return wasm.sort_db(bytes);
        };
        const opening = createBrowser({ wasm: patched({ sort_db }) })
            .tab()
            .open(
                { kind: "file", file: bookFile({ sorted: false }) },
                { signal: controller.signal },
            );
        await expect(opening).rejects.toMatchObject({ name: "AbortError" });
    });
});

describe("伝播済みかの判定", () => {
    /** 判定をどれも「伝播済みでない」に替える。数えるのは、済んだ判定。 */
    function doubting() {
        const checked = vi.fn();
        const engine = replacing("check_step", (original) => () => {
            const found = JSON.parse(String(original()));
            if (found) checked();
            return JSON.stringify(found && { ...found, propagated: false });
        });
        return { checked, engine };
    }

    it("1 度決まれば、どの Worker も同じ結果を使い、調べ直さない", async () => {
        const { checked, engine } = doubting();
        const book = await createBrowser({ wasm: engine })
            .tab()
            .open({ kind: "file", file: bookFile() });
        await surveyed(book);
        expect(book.getState().propagated).toBe(false);
        await book.additions.add([DEEPER], null);
        await valuesReady(book);
        expect(book.getState().additions.values).toBe("skipped");
        for (let i = 0; i < 2; i++) {
            await expect(book.estimateExport()).resolves.toMatchObject({ method: "full" });
        }
        await expect(book.startExport().result).resolves.toMatchObject({ method: "full" });
        expect(checked).toHaveBeenCalledTimes(1);
    });

    it.each([
        ["partial", "ready", -30],
        // 7g7f の値が、行き先の 1 位と合わない。
        ["full", "skipped", -5],
    ] as const)(
        "済む前に頼んだ仕事も、判定に合う方式で進める (%s)",
        async (method, values, value) => {
            const text = await bookFile().text();
            const file = new File([text.replace("2g2f -30", `2g2f ${value}`)], "a.db");
            let isLong = true;
            const engine = replacing(
                "check_step",
                (original) => () => (isLong ? "null" : original()),
            );
            const book = await createBrowser({ wasm: engine }).tab().open({ kind: "file", file });
            await book.additions.add([DEEPER], null);
            const estimate = book.estimateExport();
            const { result } = book.startExport();
            await expect(lookUp(book, START, "7g7f")).resolves.toBe(30);
            expect(book.getState().propagated).toBeNull();
            isLong = false;
            await expect(estimate).resolves.toMatchObject({ method });
            await expect(result).resolves.toMatchObject({ method });
            await valuesReady(book);
            expect(book.getState().additions.values).toBe(values);
        },
    );

    it("読む先を端末の写しに替えたら、前の結果を捨てる", async () => {
        const { checked, engine } = doubting();
        const book = await createBrowser({ wasm: engine })
            .tab()
            .open({ kind: "file", file: bookFile() });
        await surveyed(book);
        await book.store(() => undefined);
        await book.estimateExport();
        expect(checked).toHaveBeenCalledTimes(2);
        await book.startExport().result;
        expect(checked).toHaveBeenCalledTimes(2);
    });
});

const CUT = { line: line("7g7f"), ply: 1, margins: { sente: null, gote: 0 }, maxPlies: null };

describe("足した手", () => {
    async function open(browser = createBrowser()) {
        const client = browser.tab();
        const book = await client.open({ kind: "file", file: bookFile() });
        return { ...browser, client, book };
    }

    it("足すと、伝え直した値が前の局面に出て、取り消すと戻る", async () => {
        const { book } = await open();
        const group = await book.additions.add([DEEPER], line("7g7f", "3c3d", "2g2f"));
        await valuesReady(book);
        expect(book.getState().additions).toMatchObject({
            moves: 1,
            values: "ready",
            saved: true,
            groups: [
                {
                    id: group.id,
                    used: [true],
                    status: [{ connected: true, value: 42, known: false, before: null }],
                },
            ],
        });
        await expect(lookUp(book, START, "7g7f")).resolves.toBe(42);
        const other = await book.additions.add([step(P26, 1, "3c3d", 10)], null);
        // 数え直している間も、前に決まった値を残す。
        const { values, groups } = book.getState().additions;
        expect([values, groups[0].status?.[0].value]).toEqual(["pending", 42]);
        const removed = await book.additions.remove([group.id, other.id]);
        expect(removed.map(({ id }) => id)).toEqual([group.id, other.id]);
        expect(book.getState().additions).toMatchObject({ moves: 0, values: "same" });
        await expect(lookUp(book, START, "7g7f")).resolves.toBe(30);
        await book.additions.restore(removed);
        await valuesReady(book);
        await expect(lookUp(book, START, "7g7f")).resolves.toBe(42);
        await expect(book.additions.clear()).resolves.toMatchObject([
            { id: group.id },
            { id: other.id },
        ]);
    });

    it("数え直せなくなったら、前に伝え直した値を残さない", async () => {
        const { book } = await open(
            createBrowser({ wasm: sabotage("preview", (total) => total > 1) }),
        );
        await book.additions.add([DEEPER], null);
        await valuesReady(book);
        await expect(lookUp(book, START, "7g7f")).resolves.toBe(42);
        await book.additions.add([step(P26, 1, "3c3d", 10)], null);
        await valuesReady(book);
        expect(book.getState().additions.values).toBe("skipped");
        await expect(lookUp(book, START, "7g7f")).resolves.toBe(30);
    });

    it("途中の手は次の手につながるものだけを受け取り、値を行き先から決める", async () => {
        const { book } = await open();
        const middle = step(P76_34_26, 3, "8c8d", null);
        const last = step(P76_34_26_84, 4, "2f2e", 35);
        for (const steps of [
            [],
            [middle],
            [middle, step(START, 0, "2g2f", 1)],
            [step(START, 0, "7g7e", 1)],
            [step("broken", 0, "7g7f", 1)],
            [{ ...DEEPER, value: 1.5 }],
        ]) {
            await expect(book.additions.add(steps, null)).rejects.toMatchObject({
                code: "badRequest",
            });
        }
        expect(book.getState().additions.moves).toBe(0);
        await book.additions.add([middle, last], null);
        await valuesReady(book);
        expect(book.getState().additions.moves).toBe(2);
        await expect(lookUp(book, P76_34_26, "8c8d")).resolves.toBe(35);
        await expect(lookUp(book, START, "7g7f")).resolves.toBe(35);
    });

    it("重ねられない手を断った後も、伝え直した値が残る", async () => {
        const { book } = await open();
        await book.additions.add([DEEPER], null);
        await valuesReady(book);
        const tooLarge = step(P26, 1, "3c3d", 2 ** 40);
        await expect(book.additions.add([tooLarge], null)).rejects.toMatchObject({
            code: "badRequest",
        });
        expect(book.getState().additions).toMatchObject({ moves: 1, values: "ready" });
        await expect(lookUp(book, START, "7g7f")).resolves.toBe(42);
    });

    it("端末に残り、開き直すと戻る", async () => {
        const { client, book } = await open();
        await book.additions.add([DEEPER], null);
        book.close();
        const again = await client.open({ kind: "recent", id: book.id, file: bookFile() });
        expect(again.id).toBe(book.id);
        expect(again.getState()).toMatchObject({ writable: true, additions: { moves: 1 } });
        await expect(client.recent()).resolves.toMatchObject([{ addedMoves: 1 }]);
    });

    it("読みの深さを覚えていない版で足した手も、読み直して使える", async () => {
        const { client, book } = await open();
        const { put } = IDBObjectStore.prototype;
        const old = vi.spyOn(IDBObjectStore.prototype, "put");
        old.mockImplementation(function (this: IDBObjectStore, value, key) {
            const row = structuredClone(value);
            for (const one of row.groups?.[0]?.steps ?? []) Reflect.deleteProperty(one, "depth");
            return put.call(this, row, key);
        });
        await book.additions.add([DEEPER], null);
        book.close();
        old.mockRestore();
        const again = await client.open({ kind: "recent", id: book.id, file: bookFile() });
        await valuesReady(again);
        expect(again.getState().additions.groups[0].steps).toEqual([{ ...DEEPER, depth: 0 }]);
        await expect(lookUp(again, START, "7g7f")).resolves.toBe(42);
        await expect((await again.additions.toFile()).text()).resolves.toContain("8c8d none");
    });

    it("端末に保存できなければ、手を残したまま知らせ、次に足せたときに保存する", async () => {
        const { client, book } = await open();
        const put = fillStorage();
        // 保存が終わる前に、開く前の画面へ戻る。
        const adding = book.additions.add([DEEPER], null);
        book.setShown(false);
        await adding;
        expect(book.getState().additions).toMatchObject({ moves: 1, saved: false });
        book.setShown(true);
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(book.getState()).toMatchObject({ writable: true, additions: { moves: 1 } });
        put.mockRestore();
        await book.additions.add([step(P26, 1, "3c3d", 10)], null);
        expect(book.getState().additions).toMatchObject({ moves: 2, saved: true });
        await expect(client.recent()).resolves.toMatchObject([{ addedMoves: 2 }]);
    });

    it("開いている間に一覧から消しても、足した手は定跡ごと残る", async () => {
        const { client, book } = await open();
        await client.forget(book.id, await seenIn(client, book));
        await expect(client.recent()).resolves.toEqual([]);
        await book.additions.add([DEEPER], null);
        expect(book.getState().additions).toMatchObject({ moves: 1, saved: true });
        await expect(client.recent()).resolves.toMatchObject([
            { id: book.id, name: "test.db", addedMoves: 1 },
        ]);
    });

    it("1 万手を超えて足せない", async () => {
        const { book } = await open();
        const entries = manyHands().map((hand) => handEntry(hand));
        const file = new File(["#YANEURAOU-DB2016 1.00\n", ...entries], "many.db");
        await expect(book.additions.importFile(file)).resolves.toBe(10_000);
        await expect(book.additions.add([DEEPER], null)).rejects.toMatchObject({
            code: "tooLarge",
        });
        expect(book.getState().additions.moves).toBe(10_000);
        await expect(book.additions.clear()).resolves.toHaveLength(1);
    }, 20_000);

    it("後から開いたタブは見るだけで、先のタブが閉じたら足せるようになる", async () => {
        const browser = createBrowser();
        const { book } = await open(browser);
        const second = await browser.tab().open({ kind: "file", file: bookFile() });
        expect(second.id).toBe(book.id);
        expect(second.getState().writable).toBe(false);
        const refused = { code: "readOnly" };
        await expect(second.additions.add([DEEPER], null)).rejects.toMatchObject(refused);
        await expect(second.additions.clear()).rejects.toMatchObject(refused);
        await book.additions.add([DEEPER], null);
        book.close();
        await until(second, ({ writable }) => writable);
        expect(second.getState().additions.moves).toBe(1);
        await second.additions.clear();
        expect(second.getState().additions.moves).toBe(0);
    });

    it("一覧に戻ったタブは、足す権利をほかのタブに譲り、開き直すと足した分を読み直す", async () => {
        const browser = createBrowser();
        const { book } = await open(browser);
        const second = await browser.tab().open({ kind: "file", file: bookFile() });
        expect(second.getState().writable).toBe(false);
        book.setShown(false);
        await until(second, ({ writable }) => writable);
        expect(book.getState().writable).toBe(false);
        await second.additions.add([DEEPER], null);
        book.setShown(true);
        await until(book, ({ additions }) => additions.moves === 1);
        expect(book.getState().writable).toBe(false);
        second.setShown(false);
        await until(book, ({ writable }) => writable);
    });

    it("ファイルに保存して読み込める", async () => {
        const { client, book } = await open();
        const middle = step(P76_34_26, 3, "8c8d", null);
        await book.additions.add([middle, step(P76_34_26_84, 4, "2f2e", 55)], null);
        const file = await book.additions.toFile();
        expect(file.name).toBe("test-added.db");
        const [added] = book.getState().additions.groups;
        expect(added?.filed).toBe(false);
        expect(book.getState().additions.unfiledSince).toBe(added?.addedAt);
        await book.additions.keptFile(file);
        expect(book.getState().additions).toMatchObject({
            unfiledSince: null,
            groups: [{ filed: true }],
        });
        const other = await client.open({ kind: "file", file: bookFile({ comment: "# x\n" }) });
        await expect(other.additions.importFile(file)).resolves.toBe(2);
        const [group] = other.getState().additions.groups;
        expect(group?.line).toBeNull();
        expect(group?.steps.map(({ usi, value }) => [usi, value])).toEqual([
            ["8c8d", 55],
            ["2f2e", 55],
        ]);
        await expect(other.additions.importFile(new File(["x"], "x.db"))).rejects.toMatchObject({
            code: "notBook",
        });
        expect(other.getState().additions.moves).toBe(2);
    });

    it("値の決まらない手は、ファイルに保存して読み込んでも値の無いまま", async () => {
        const text = [
            `#YANEURAOU-DB2016 1.00\nsfen ${START} 1\n7g7f none -50 9 1\n2g2f none -80 9 1`,
            `sfen ${P76} 2\n3c3d none 90 9 1\n`,
        ];
        const file = new File([text.join("\n")], "test.db");
        const book = await createBrowser().tab().open({ kind: "file", file });
        const middle = step(START, 0, "9g9f", null);
        await book.additions.add([middle, step(P96, 1, "8c8d", -300)], null);
        await valuesReady(book);
        const shown = async () => {
            const { moves } = await book.position(START);
            return moves.map(({ usi, value }) => [usi, value]);
        };
        const before = await shown();
        expect(before.at(-1)).toEqual(["9g9f", null]);
        const saved = await book.additions.toFile();
        await book.additions.clear();
        await book.additions.importFile(saved);
        await valuesReady(book);
        await expect(shown()).resolves.toEqual(before);
        expect(book.getState().additions.groups[0]?.steps).toMatchObject([
            middle,
            { usi: "8c8d", value: -300 },
        ]);
    });

    it("値の無い手で終わるファイルも、値なしの手として読み込み、深さと回数を失わない", async () => {
        const { book } = await open();
        const row = "9g9f none none 12 7";
        const file = new File([`#YANEURAOU-DB2016 1.00\nsfen ${START} 1\n${row}\n`], "x.db");
        await expect(book.additions.importFile(file)).resolves.toBe(1);
        await valuesReady(book);
        const { moves } = await book.position(START);
        expect(moves.at(-1)).toMatchObject({ usi: "9g9f", value: null, loss: null, depth: 12 });
        await expect((await book.additions.toFile()).text()).resolves.toContain(`\n${row}\n`);
    });

    const written = (name: string, ...entries: string[]) =>
        new File([`#YANEURAOU-DB2016 1.00\n${entries.join("\n")}\n`], name);
    const shownIn = async (book: OpenBook, ...sfens: string[]) => {
        const positions = await Promise.all(sfens.map((sfen) => book.position(sfen)));
        return positions.map(({ moves }) => moves.map(({ usi, value }) => `${usi} ${value}`));
    };

    it("値の無い手を、同じ手に値のある版へ引き継いでも、その値を消さない", async () => {
        const client = createBrowser().tab();
        const file = written(
            "v1.db",
            `sfen ${START} 1\n7g7f none 50 9 1`,
            `sfen ${P76} 2\n8c8d none -50 9 1`,
        );
        const old = await client.open({ kind: "file", file });
        const unscored = written("x.db", `sfen ${P76} 2\n3c3d none none 0 1`);
        await expect(old.additions.importFile(unscored)).resolves.toBe(1);
        const newer = written(
            "v2.db",
            `sfen ${START} 1\n7g7f none 20 9 1`,
            `sfen ${P76} 2\n3c3d none -20 30 1\n8c8d none -50 9 1`,
        );
        const book = await client.open({ kind: "file", file: newer });
        const before = [["7g7f 20"], ["3c3d 20", "8c8d 50"]];
        await expect(book.additions.inherit(old.id)).resolves.toBe(0);
        await valuesReady(book);
        await expect(shownIn(book, START, P76)).resolves.toEqual(before);
        const unused = {
            moves: 0,
            changedPositions: 0,
            unfiledSince: null,
            groups: [{ used: [false], status: [{ connected: true, value: 20 }] }],
        };
        expect(book.getState().additions).toMatchObject(unused);
        const { file: exported } = await book.startExport().result;
        await expect(exported.text()).resolves.toContain("\n3c3d none -20 30 1\n");
        // 取り消して戻しても、開き直しても変わらない。
        await book.additions.restore(await book.additions.clear());
        await expect(shownIn(book, START, P76)).resolves.toEqual(before);
        book.close();
        const again = await client.open({ kind: "file", file: newer });
        await valuesReady(again);
        expect(again.getState().additions).toMatchObject(unused);
        await expect(shownIn(again, START, P76)).resolves.toEqual(before);
    });

    it("値の無い線は、元の定跡から出る手が続かなければ足さず、何度読み戻しても変わらない", async () => {
        const inside = [
            `sfen ${START} 1\n7g7f 3c3d none 0 1`,
            `sfen ${P76} 2\n3c3d 2g2f none 0 1`,
            `sfen ${P76_34} 3\n2g2f none none 0 1`,
        ];
        // 値の伝わっていない定跡では、途中の手の値は決まらないまま。
        const unsolved = (await bookFile().text()).replace("2g2f -30", "2g2f -5");
        const book = await createBrowser()
            .tab()
            .open({ kind: "file", file: new File([unsolved], "test.db") });
        await expect(book.additions.importFile(written("x.db", ...inside))).resolves.toBe(0);
        expect(book.getState().additions.groups).toEqual([]);
        // 定跡から出る手まで続く線は、何度往復しても同じ。
        const leaving = `sfen ${P76_34_26} 4\n8c8d none none 0 1`;
        let file = written("x.db", ...inside, leaving);
        for (let i = 0; i < 3; i += 1) {
            await expect(book.additions.importFile(file)).resolves.toBe(4);
            await valuesReady(book);
            expect(book.getState().additions.values).toBe("skipped");
            file = await book.additions.toFile();
            await book.additions.clear();
        }
    });

    it("ファイルを作っている間に足した手は、保存していない手として残る", async () => {
        const { client, book } = await open();
        await book.additions.add([DEEPER], null);
        const saving = book.additions.toFile();
        const later = await book.additions.add([step(P26, 1, "3c3d", 10)], null);
        const file = await saving;
        await book.additions.keptFile(file);
        expect(book.getState().additions).toMatchObject({
            unfiledSince: later.addedAt,
            groups: [{ filed: true }, { id: later.id, filed: false }],
        });
        const other = await client.open({ kind: "file", file: bookFile({ comment: "# x\n" }) });
        await expect(other.additions.importFile(file)).resolves.toBe(1);
    });

    const filed = (book: OpenBook) =>
        book.getState().additions.groups.map((group) => [group.id, group.filed]);
    async function saveToFile(book: OpenBook) {
        await book.additions.keptFile(await book.additions.toFile());
    }

    it("ファイルに入れた手だけに印を付け、取り消して戻しても、引き継いでも、印は変わらない", async () => {
        const { client, book } = await open();
        const first = await book.additions.add([DEEPER], null);
        const second = await book.additions.add([step(P26, 1, "3c3d", 10)], null);
        await book.additions.remove([first.id]);
        await saveToFile(book);
        await book.additions.restore([first]);
        const marks = [
            [first.id, false],
            [second.id, true],
        ];
        expect(filed(book)).toEqual(marks);
        expect(book.getState().additions).toMatchObject({
            unfiledSince: first.addedAt,
            unkept: false,
        });
        await book.additions.restore(await book.additions.remove([second.id]));
        expect(filed(book)).toEqual(marks);
        const other = await client.open({ kind: "file", file: bookFile({ comment: "# x\n" }) });
        await other.additions.inherit(book.id);
        expect(filed(other)).toEqual(marks);
        await saveToFile(book);
        expect(book.getState().additions.unfiledSince).toBeNull();
    });

    it("後の同じ手に替えられていた手は、使われるようになったら、ファイルに入れていない手とみなす", async () => {
        const { book } = await open();
        const first = await book.additions.add([DEEPER], null);
        const second = await book.additions.add([{ ...DEEPER, value: 91 }], null);
        await saveToFile(book);
        expect(book.getState().additions).toMatchObject({
            moves: 1,
            unfiledSince: null,
            groups: [{ used: [false], filed: false }, { used: [true] }],
        });
        await book.additions.remove([second.id]);
        expect(book.getState().additions.unfiledSince).toBe(first.addedAt);
        // 1 度ファイルに入れた手は、また替えられてから戻っても、入れたまま。
        await saveToFile(book);
        await book.additions.restore([second]);
        await book.additions.remove([second.id]);
        expect(book.getState().additions).toMatchObject({
            unfiledSince: null,
            groups: [{ used: [true], filed: true }],
        });
    });

    it("使われている手を、反転した局面の同じ手も合わせて見分ける", async () => {
        const { client, book } = await open();
        const middle = step(P76_34_26, 3, "8c8d", null);
        const last = step(P76_34_26_84, 4, "2f2e", 35);
        await book.additions.add([middle, last], null);
        await book.additions.add([{ ...last, value: 60 }], null);
        const turned = START.replace(" b ", " w ");
        await book.additions.add([step(START, 0, "1g1f", 5)], null);
        await book.additions.add([step(turned, 1, "9c9d", -6)], null);
        expect(book.getState().additions).toMatchObject({
            moves: 3,
            // 途中の手だけが使われているまとまりも、残る。
            groups: [
                { used: [true, false] },
                { used: [true] },
                { used: [false] },
                { used: [true] },
            ],
        });
        await valuesReady(book);
        expect(book.getState().additions.groups.map(({ status }) => status?.[0]?.value)).toEqual([
            60, 60, 6, -6,
        ]);
        await expect(client.recent()).resolves.toMatchObject([{ addedMoves: 3 }]);
    });

    it("取り消した手を戻しても、ほかの手の重なる順は変わらない", async () => {
        const { client, book } = await open();
        await book.additions.add([DEEPER], null);
        await new Promise((resolve) => setTimeout(resolve, 2));
        const other = await client.open({ kind: "file", file: bookFile({ comment: "# x\n" }) });
        await other.additions.add([{ ...DEEPER, value: 91 }], null);
        await other.additions.inherit(book.id);
        await expect(lookUp(other, P76_34_26, "8c8d")).resolves.toBe(42);
        const unrelated = await other.additions.add([step(P26, 1, "3c3d", 10)], null);
        await other.additions.remove([unrelated.id]);
        await other.additions.restore([unrelated]);
        await expect(lookUp(other, P76_34_26, "8c8d")).resolves.toBe(42);
        // 開き直した後に足しても、最後に重なる。
        other.close();
        const again = await client.open({ kind: "file", file: bookFile({ comment: "# x\n" }) });
        const latest = await again.additions.add([{ ...DEEPER, value: 70 }], null);
        await again.additions.restore(await again.additions.remove([latest.id]));
        await expect(lookUp(again, P76_34_26, "8c8d")).resolves.toBe(70);
    });

    it("離れると失う変更を知らせる", async () => {
        const { client, book } = await open();
        const unkept = () => book.getState().additions.unkept;
        await book.additions.add([DEEPER], null);
        expect(unkept()).toBe(false);
        const put = fillStorage();
        // 端末の記録に残っているので、開き直すと戻る。
        const removed = await book.additions.clear();
        expect(book.getState().additions).toMatchObject({ moves: 0, saved: false });
        expect(unkept()).toBe(true);
        await book.additions.restore(removed);
        expect(unkept()).toBe(false);
        await book.additions.add([step(P26, 1, "3c3d", 10)], null);
        expect(unkept()).toBe(true);
        await saveToFile(book);
        expect(unkept()).toBe(false);
        await book.additions.clear();
        expect(unkept()).toBe(true);
        put.mockRestore();
        await book.additions.restore(removed);
        await book.additions.clear();
        expect(unkept()).toBe(false);
        await expect(client.recent()).resolves.toMatchObject([{ addedMoves: 0 }]);
    });

    it("端末の記録を読めないときに足した手も、離れると失う", async () => {
        vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(() => {
            throw new DOMException("broken", "UnknownError");
        });
        const { book } = await open();
        expect(book.getState().additions).toMatchObject({ saved: false, unkept: false });
        await book.additions.add([DEEPER], null);
        expect(book.getState().additions).toMatchObject({ moves: 1, saved: false, unkept: true });
    });
});

describe("前に開いた定跡", () => {
    it("最後に見ていた手順を残し、一覧から消せる", async () => {
        const client = createBrowser().tab();
        const book = await client.open({ kind: "file", file: bookFile() });
        for (let ply = 0; ply <= 2; ply += 1) {
            book.remember({ line: line("7g7f", "3c3d"), ply });
        }
        book.close();
        await expect(client.recent()).resolves.toMatchObject([
            { id: book.id, name: "test.db", last: { ply: 2 }, access: "choose" },
        ]);
        const seen = await seenIn(client, book);
        await expect(client.forget(book.id, seen)).resolves.toBeNull();
        await expect(client.recent()).resolves.toEqual([]);
        const opened = client.open({ kind: "recent", id: book.id });
        await expect(opened).rejects.toMatchObject({ code: "gone" });
    });

    it("印のある所は、次を見始めても新しい順に残し、同じ手順は 1 つにまとめる", async () => {
        const client = createBrowser().tab();
        const book = await client.open({ kind: "file", file: bookFile() });
        const see = async (moves: string[], id?: string) => {
            book.remember({ line: line(...moves), ply: 1, ...(id && { id }) });
            // 書き終わる前に次が来たものは、書かずに飛ばす。
            await vi.waitFor(async () => {
                const [{ last }] = await client.recent();
                expect(last).toMatchObject({ line: { moves } });
                expect(last?.id).toBe(id);
            });
        };
        const earlier = async () => (await client.recent())[0].earlier.map(({ id }) => id);
        await see(["7g7f"], "a");
        await see(["7g7f", "3c3d"]);
        expect(await earlier()).toEqual(["a"]);
        await see(["2g2f"], "b");
        await see(["2g2f", "8c8d"], "b");
        expect(await earlier()).toEqual(["a"]);
        // 同じ棋譜を渡し直すと、印だけが替わる。
        await see(["7g7f"], "c");
        expect(await earlier()).toEqual(["b"]);
        await see(["7g7f"]);
        expect(await earlier()).toEqual(["c", "b"]);
        const again = await client.open({ kind: "recent", id: book.id, file: bookFile() });
        expect(await earlier()).toEqual(["c", "b"]);
        again.close();
        for (let i = 0; i < 25; i += 1) await see([`${i}`], `n${i}`);
        await see([]);
        const kept = await earlier();
        expect([kept.length, kept[0], kept.at(-1)]).toEqual([20, "n24", "n5"]);
        book.close();
    });

    it("見ていた所だけを消すと、次に新しい所が最後になり、その後に見始めた所は消さない", async () => {
        const client = createBrowser().tab();
        const book = await client.open({ kind: "file", file: bookFile() });
        const see = async (id: string, moves: string[]) => {
            book.remember({ line: line(...moves), ply: 1, id });
            await vi.waitFor(async () => {
                const [{ last }] = await client.recent();
                expect(last).toMatchObject({ id, line: { moves } });
            });
        };
        const seen = async () => {
            const [{ last, earlier }] = await client.recent();
            return [last?.id, ...earlier.map(({ id }) => id)];
        };
        await see("a", ["7g7f"]);
        await see("b", ["2g2f"]);
        await see("c", ["5g5f"]);
        const [{ last, earlier }] = await client.recent();
        await client.forgetPlaces(book.id, [earlier[0]]);
        expect(await seen()).toEqual(["c", "a"]);
        await new Promise((resolve) => setTimeout(resolve, 2));
        await see("c", ["5g5f", "3c3d"]);
        await client.forgetPlaces(book.id, [last as SeenPlace]);
        expect(await seen()).toEqual(["c", "a"]);
        await client.forgetPlaces(book.id, [(await client.recent())[0].last as SeenPlace]);
        expect(await seen()).toEqual(["a"]);
        book.close();
    });

    it("消すと決めたときから中身が変わっていれば、消さずに今の記録を返す", async () => {
        const { tab, device } = createBrowser();
        const client = tab();
        const other = await tab().open({ kind: "file", file: bookFile() });
        const empty = await seenIn(client, other);
        const { id: first } = await other.additions.add([DEEPER], null);
        const added = await client.forget(other.id, empty);
        expect(added).toMatchObject({ id: other.id, addedMoves: 1, stored: false });
        // 足した手の数は同じでも、値を替えた後のものは見えていなかった。
        await other.additions.remove([first]);
        await other.additions.add([{ ...DEEPER, value: 91 }], null);
        const revised = await client.forget(other.id, added as RecentBook);
        expect(revised).toMatchObject({ addedMoves: 1, stored: false });
        await other.store();
        const stored = await client.forget(other.id, revised as RecentBook);
        expect(stored).toMatchObject({ addedMoves: 1, stored: true });
        other.close();
        expect(device.files.size).toBe(1);
        await expect(client.forget(other.id, stored as RecentBook)).resolves.toBeNull();
        await expect(client.recent()).resolves.toEqual([]);
        await vi.waitFor(() => expect(device.files.size).toBe(0));
    });

    it("消すと決めた後に、同じ棋譜を見直したか別の棋譜を見始めていれば、消さずに今の記録を返す", async () => {
        const { tab } = createBrowser();
        const client = tab();
        const other = await tab().open({ kind: "file", file: bookFile() });
        const see = async (id: string, moves: string[]) => {
            // 見た時刻の違いは 1 ミリ秒から分かる。
            await new Promise((resolve) => setTimeout(resolve, 2));
            other.remember({ line: line(...moves), ply: 1, id });
            await vi.waitFor(async () => {
                const [{ last }] = await client.recent();
                expect(last).toMatchObject({ id, line: { moves } });
            });
        };
        await see("a", ["7g7f"]);
        const [first] = await client.recent();
        await see("a", ["7g7f", "3c3d"]);
        const again = await client.forget(other.id, first);
        expect(again?.last).toMatchObject({ id: "a", line: { moves: ["7g7f", "3c3d"] } });
        await see("b", ["2g2f"]);
        const more = await client.forget(other.id, again as RecentBook);
        expect(more?.earlier).toMatchObject([{ id: "a" }]);
        other.close();
        await expect(client.forget(other.id, more as RecentBook)).resolves.toBeNull();
    });

    it("ブラウザから消すと決めた写しが替わっていれば、消さずに今の記録を返す", async () => {
        const { tab, device } = createBrowser();
        const client = tab();
        const book = await client.open({ kind: "file", file: bookFile() });
        await book.store();
        const seen = await seenIn(client, book);
        await expect(client.removeStored(book.id, seen)).resolves.toBeNull();
        await expect(client.removeStored(book.id, seen)).resolves.toBeNull();
        await book.store();
        await book.additions.add([DEEPER], null);
        const now = await client.removeStored(book.id, seen);
        expect(now).toMatchObject({ id: book.id, stored: true });
        await book.additions.clear();
        // 足した手は消えないので、変わっていても構わない。
        await expect(client.removeStored(book.id, now as RecentBook)).resolves.toBeNull();
        await expect(seenIn(client, book)).resolves.toMatchObject({ stored: false });
        book.close();
        await vi.waitFor(() => expect(device.files.size).toBe(0));
    });

    it("選び直したファイルの中身が違えば、別の定跡として開き、足した手を引き継げる", async () => {
        const client = createBrowser().tab();
        const book = await client.open({ kind: "file", file: bookFile() });
        await book.additions.add([DEEPER], null);
        book.close();
        const file = bookFile({ comment: "# x\n" });
        const other = await client.open({ kind: "recent", id: book.id, file });
        expect(other.id).not.toBe(book.id);
        await expect(other.additions.inherit(book.id)).resolves.toBe(1);
        await expect(other.additions.inherit(book.id)).resolves.toBe(0);
        expect(other.getState().additions.moves).toBe(1);
    });

    it("引き継いだ手を端末に保存できなければ、写さずに断る", async () => {
        const client = createBrowser().tab();
        const book = await client.open({ kind: "file", file: bookFile() });
        await book.additions.add([DEEPER], null);
        const other = await client.open({ kind: "file", file: bookFile({ comment: "# x\n" }) });
        const put = fillStorage();
        await expect(other.additions.inherit(book.id)).rejects.toMatchObject({ code: "notSaved" });
        expect(other.getState().additions).toMatchObject({ moves: 0, saved: true });
        await expect(lookUp(other, START, "7g7f")).resolves.toBe(30);
        await expect(other.position(P76_34_26)).resolves.toMatchObject({ known: false });
        put.mockRestore();
        await expect(other.additions.inherit(book.id)).resolves.toBe(1);
    });

    it("大きなファイルが書き換わっていたら、前の写しと索引を使わず、足した手は引き継ぐ", async () => {
        const { tab, device } = createBrowser();
        const client = tab();
        const first = await client.open({ kind: "file", file: bigBookFile().file });
        await surveyed(first);
        await first.additions.add([step(P26, 1, "8c8d", 5)], null);
        await first.store();
        first.close();

        const { file, sfen } = bigBookFile({ value: 96, lastModified: 2 });
        const again = await client.open({ kind: "file", file });
        expect(again.id).toBe(first.id);
        expect(again.getState()).toMatchObject({ positions: null, additions: { moves: 1 } });
        await expect(lookUp(again, sfen, "5i5h")).resolves.toBe(96);
        again.close();
        await vi.waitFor(() => expect(device.files.size).toBe(0));
        await expect(client.recent()).resolves.toMatchObject([{ id: first.id, stored: false }]);

        const exported = bigBookFile({ name: "big-merged.db", value: 42, lastModified: 3 });
        const other = await client.open({ kind: "file", file: exported.file });
        expect(other.id).not.toBe(first.id);
        expect(other.getState().additions.moves).toBe(0);
    }, 30_000);

    it("2 つのタブで同時に初めて開いても、1 つの定跡になる", async () => {
        const { tab } = createBrowser();
        const books = await Promise.all(
            [tab(), tab()].map((client) => client.open({ kind: "file", file: bookFile() })),
        );
        expect(new Set(books.map(({ id }) => id)).size).toBe(1);
        expect(books.map((book) => book.getState().writable).sort()).toEqual([false, true]);
    });

    it("ハンドルの許可が切れていれば聞き、断られたら読めない", async () => {
        // 偽のハンドルは関数を持つので、そのままでは保存できない。
        vi.stubGlobal("structuredClone", <T>(value: T) => value);
        const client = createBrowser().tab();
        let permission: PermissionState = "granted";
        const file = bookFile();
        const handle = {
            getFile: async () => file,
            queryPermission: async () => permission,
            requestPermission: async () => (permission === "prompt" ? "granted" : permission),
        } as unknown as FileSystemFileHandle;
        const book = await client.open({ kind: "file", file, handle });
        expect(book.reopenable).toBe(true);
        book.close();
        const access = async () => (await client.recent())[0]?.access;
        await expect(access()).resolves.toBe("ready");
        permission = "prompt";
        await expect(access()).resolves.toBe("ask");
        const again = await client.open({ kind: "recent", id: book.id });
        expect(again.id).toBe(book.id);
        again.close();
        permission = "denied";
        await expect(access()).resolves.toBe("choose");
        await expect(client.open({ kind: "recent", id: book.id })).rejects.toMatchObject({
            code: "permission",
        });
    });

    it("選び直したファイルのハンドルを覚え、ハンドルの無い選び直しでは古いハンドルを残さない", async () => {
        vi.stubGlobal("structuredClone", <T>(value: T) => value);
        const client = createBrowser().tab();
        const file = bookFile();
        const book = await client.open({ kind: "file", file });
        book.close();
        const access = async () => (await client.recent())[0]?.access;
        await expect(access()).resolves.toBe("choose");
        const handle = {
            getFile: async () => file,
            queryPermission: async () => "granted",
        } as unknown as FileSystemFileHandle;
        (await client.open({ kind: "recent", id: book.id, file, handle })).close();
        await expect(access()).resolves.toBe("ready");
        (await client.open({ kind: "recent", id: book.id, file })).close();
        await expect(access()).resolves.toBe("choose");
    });

    it("端末に写すと、元のファイルが無くても開け、写しだけを消せる", async () => {
        const { tab, workers, device, restart } = createBrowser();
        const client = tab();
        const file = bookFile();
        const book = await client.open({ kind: "file", file });
        await surveyed(book);
        expect(book.reopenable).toBe(false);
        const progress: number[] = [];
        await book.store(({ done }) => progress.push(done));
        expect(progress.at(-1)).toBe(file.size);
        expect(book.reopenable).toBe(true);
        workers.gone.add(file);
        await expect(book.cut(CUT)).resolves.toMatchObject({ positions: 3 });
        book.close();
        restart();
        const later = tab();
        await expect(later.recent()).resolves.toMatchObject([{ stored: true, access: "ready" }]);
        const again = await later.open({ kind: "recent", id: book.id });
        expect(again.name).toBe("test.db");
        again.close();
        await later.removeStored(book.id, await seenIn(later, book));
        expect(device.files.size).toBe(0);
        await expect(later.recent()).resolves.toMatchObject([{ stored: false, access: "choose" }]);
    });

    it("写しを消しても、読んでいるタブが閉じるまでは残す", async () => {
        const { tab, device } = createBrowser();
        const file = bookFile();
        const storing = await tab().open({ kind: "file", file });
        await storing.store();
        const client = tab();
        const reading = await client.open({ kind: "recent", id: storing.id });
        await client.removeStored(storing.id, await seenIn(client, storing));
        await expect(client.recent()).resolves.toMatchObject([{ stored: false }]);
        storing.close();
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(device.files.size).toBe(1);
        reading.close();
        await vi.waitFor(() => expect(device.files.size).toBe(0));
    });

    it("重ねて写しても、ファイルは 1 つで、許可の返事を待たない", async () => {
        const { tab, device } = createBrowser();
        device.storage.persist = () => new Promise(() => {});
        const book = await tab().open({ kind: "file", file: bookFile() });
        const other = await tab().open({ kind: "file", file: bookFile() });
        await Promise.all([book.store(), book.store()]);
        await other.store();
        expect(device.files.size).toBe(1);
        expect(other.reopenable).toBe(true);
    });

    it("前のファイルの中身が別の定跡に替わっていても、その定跡の写しを消さない", async () => {
        vi.stubGlobal("structuredClone", <T>(value: T) => value);
        const { tab, device } = createBrowser();
        const client = tab();
        const kept = await client.open({ kind: "file", file: bookFile() });
        await kept.store();
        kept.close();
        let file = bookFile({ comment: "# x\n" });
        const handle = {
            getFile: async () => file,
            queryPermission: async () => "granted",
        } as unknown as FileSystemFileHandle;
        const replaced = await client.open({ kind: "file", file, handle });
        replaced.close();
        file = bookFile();
        const again = await client.open({ kind: "recent", id: replaced.id });
        expect(again.id).toBe(kept.id);
        again.close();
        await expect(client.recent()).resolves.toMatchObject([
            { id: kept.id, stored: true },
            { id: replaced.id, access: "choose" },
        ]);
        expect(device.files.size).toBe(1);
    });

    it("開いている途中に写し終えたものと、見ていた手順を、古い記録で上書きしない", async () => {
        const { tab, workers, device, pauseWriting } = createBrowser();
        const storing = await tab().open({ kind: "file", file: bookFile() });
        const resume = pauseWriting();
        const stored = storing.store();
        const client = tab({
            // 起こすのは、前の記録を読んだ後。
            createWorker() {
                storing.remember({ line: line("7g7f", "3c3d"), ply: 2 });
                resume();
                const worker = workers.createWorker();
                const { postMessage } = worker;
                worker.postMessage = (message: unknown) =>
                    void stored.then(() => postMessage.call(worker, message));
                return worker;
            },
        });
        const book = await client.open({ kind: "file", file: bookFile({ name: "renamed.db" }) });
        await expect(client.recent()).resolves.toMatchObject([
            { id: storing.id, name: "renamed.db", stored: true, last: { ply: 2 } },
        ]);
        expect(book.reopenable).toBe(true);
        expect(device.files.size).toBe(1);
    });

    it("前のハンドルで開いている途中に写し終えたものを消さない", async () => {
        vi.stubGlobal("structuredClone", <T>(value: T) => value);
        const { tab, device, pauseWriting } = createBrowser();
        const client = tab();
        const file = bookFile();
        let reading: () => Promise<unknown> = async () => undefined;
        const handle = {
            async getFile() {
                await reading();
                return file;
            },
        } as unknown as FileSystemFileHandle;
        const storing = await client.open({ kind: "file", file, handle });
        const resume = pauseWriting();
        const stored = storing.store();
        reading = () => {
            resume();
            return stored;
        };
        const book = await client.open({ kind: "recent", id: storing.id });
        await expect(seenIn(client, book)).resolves.toMatchObject({ stored: true });
        storing.close();
        book.close();
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(device.files.size).toBe(1);
    });

    it("残した写しが無くなっていれば、前のハンドルで開き、写しの記録を外す", async () => {
        vi.stubGlobal("structuredClone", <T>(value: T) => value);
        const { tab, device } = createBrowser();
        const client = tab();
        const file = bookFile();
        const handle = { getFile: async () => file } as unknown as FileSystemFileHandle;
        const book = await client.open({ kind: "file", file, handle });
        await book.store();
        book.close();
        device.files.clear();
        const again = await client.open({ kind: "recent", id: book.id });
        expect(again.id).toBe(book.id);
        await expect(client.recent()).resolves.toMatchObject([{ stored: false }]);
    });

    it("写している途中で閉じても続け、閉じた定跡の後始末と、開き直した定跡を待たせない", async () => {
        const { tab, device, pauseWriting } = createBrowser();
        const client = tab();
        const file = bookFile();
        const closing = await client.open({ kind: "file", file });
        const resume = pauseWriting();
        const progress: number[] = [];
        const stored = closing.store(({ done }) => progress.push(done));
        await vi.waitFor(() => expect(device.files.size).toBe(1));
        closing.close();
        await expect(client.recent()).resolves.toMatchObject([{ stored: false }]);
        const again = await client.open({ kind: "file", file: bookFile() });
        expect(again.getState().writable).toBe(true);
        const other = await client.open({ kind: "file", file: bookFile({ comment: "# x\n" }) });
        expect(other.id).not.toBe(closing.id);
        // 残し直しても、もう 1 つは写さない。
        const repeated = again.store();
        resume();
        await stored;
        await repeated;
        expect(progress.at(-1)).toBe(file.size);
        expect(device.files.size).toBe(1);
        await expect(seenIn(client, closing)).resolves.toMatchObject({ stored: true });
        again.close();
        await client.removeStored(closing.id, await seenIn(client, closing));
        await vi.waitFor(() => expect(device.files.size).toBe(0));
    });

    it("閉じた後でも、渡した signal で写すのを止め、書きかけを消す", async () => {
        const { tab, device, pauseWriting } = createBrowser();
        const client = tab();
        const book = await client.open({ kind: "file", file: bookFile() });
        pauseWriting();
        const controller = new AbortController();
        const stored = book.store(undefined, controller.signal);
        await vi.waitFor(() => expect(device.files.size).toBe(1));
        book.close();
        controller.abort();
        await expect(stored).rejects.toMatchObject({ name: "AbortError" });
        await vi.waitFor(() => expect(device.files.size).toBe(0));
        await expect(book.store()).rejects.toMatchObject({ name: "AbortError" });
        await expect(client.recent()).resolves.toMatchObject([{ stored: false }]);
    });

    it("別の版に替わった定跡には、前の版の写しを付けない", async () => {
        const { tab, device, pauseWriting } = createBrowser();
        const old = bigBookFile();
        const before = await tab().open({ kind: "file", file: old.file });
        const resume = pauseWriting();
        const stored = before.store();
        await vi.waitFor(() => expect(device.files.size).toBe(1));
        const client = tab();
        const file = bigBookFile({ value: 96, lastModified: 2 }).file;
        const after = await client.open({ kind: "file", file });
        expect(after.id).toBe(before.id);
        resume();
        const replaced = { code: "replaced" };
        await expect(stored).rejects.toMatchObject(replaced);
        await vi.waitFor(() => expect(device.files.size).toBe(0));
        await expect(before.store()).rejects.toMatchObject(replaced);
        await expect(client.recent()).resolves.toMatchObject([{ stored: false }]);

        // 後から開いた版の写しへも、読む先を替えない。
        await after.store();
        await expect(before.store()).rejects.toMatchObject(replaced);
        expect(before.reopenable).toBe(false);
        await expect(lookUp(before, old.sfen, "5i5h")).resolves.toBe(30);
        after.close();
        const again = await client.open({ kind: "recent", id: after.id });
        await expect(lookUp(again, old.sfen, "5i5h")).resolves.toBe(96);
    }, 60_000);

    it("別の版に替わった定跡の局面数を、前の版の数で上書きしない", async () => {
        const { tab } = createBrowser();
        const before = await tab().open({ kind: "file", file: bigBookFile().file });
        const client = tab();
        const { file } = bigBookFile({ value: 96, lastModified: 2 });
        const after = await client.open({ kind: "file", file });
        after.close();
        await surveyed(before);
        await expect(client.recent()).resolves.toMatchObject([{ positions: null }]);
    }, 60_000);

    it("空きが無い・端末の中を使えないときは写さない", async () => {
        for (const [options, code] of [
            [{ quota: 10 }, "tooLittleStorage"],
            [{ opfs: false }, "noOpfs"],
        ] as const) {
            vi.stubGlobal("indexedDB", new IDBFactory());
            const { tab, device } = createBrowser(options);
            const book = await tab().open({ kind: "file", file: bookFile() });
            await expect(book.store()).rejects.toMatchObject({ code });
            expect(device.files.size).toBe(0);
        }
    });
});

describe("見本の定跡", () => {
    const url = "https://example.com/books/sample.db";

    it.each([true, false])("1 度だけ取得する (端末の中を使えるか: %s)", async (opfs) => {
        const fetch = vi.fn(async () => new Response(await bookFile().arrayBuffer()));
        const { tab } = createBrowser({ fetch, opfs });
        const client = tab();
        const onProgress = vi.fn();
        const book = await client.open({ kind: "sample", url }, { onProgress });
        expect(book).toMatchObject({ id: "sample", name: "sample.db", reopenable: true });
        expect(onProgress).toHaveBeenCalled();
        book.close();
        const again = await client.open({ kind: "recent", id: "sample" });
        await expect(lookUp(again, START, "7g7f")).resolves.toBe(30);
        expect(fetch).toHaveBeenCalledTimes(1);
        await expect(client.recent()).resolves.toMatchObject([
            { id: "sample", stored: opfs, access: "ready" },
        ]);
    });

    it("端末の空きが足りなければ、書きかけを残さずメモリの中で開く", async () => {
        const fetch = async () => new Response(await bookFile().arrayBuffer());
        const { tab, device } = createBrowser({ fetch, quota: 100 });
        const book = await tab().open({ kind: "sample", url });
        await expect(lookUp(book, START, "7g7f")).resolves.toBe(30);
        await vi.waitFor(() => expect(device.files.size).toBe(0));
    });

    it("取得できなければ、書きかけを残さない", async () => {
        const { tab, device } = createBrowser();
        await expect(tab().open({ kind: "sample", url })).rejects.toMatchObject({
            code: "network",
        });
        await vi.waitFor(() => expect(device.files.size).toBe(0));
    });

    it("角換わりの 12 手目から ☗7八金 の続きをたどると、20 手目で ☗1六歩 の続きと同じ局面になる", async () => {
        const { tab } = createBrowser({
            fetch: async () => new Response(decoded("sample")),
            // 端末の中の代わりは、大きなファイルを書くのが遅い。
            opfs: false,
        });
        const book = await tab().open({ kind: "sample", url });
        const moves = "2g2f 8c8d 7g7f 8d8e 8h7g 3c3d 7i8h 2b7g+ 8h7g 3a2b 2f2e 4a3b".split(" ");
        const [edge, gold] = ["1g1f", "6i7h"];
        const found: AheadMove[] = [];
        // 上に並ぶ ☗1六歩 を頼まなくても、合流が分かる。
        const request = { line: line(...moves), moves: [gold, edge] };
        await book.ahead(request, (move) => found.push(move));
        expect(found.map(({ usi, merge }) => [usi, merge])).toEqual([
            [gold, { usi: edge, ply: 20, count: 7 }],
            [edge, undefined],
        ]);
        const reached = async (move: string) => {
            const { replies } = await book.continuation({ line: line(...moves), move });
            const { positions } = await book.line(line(...moves, move, ...replies));
            return positions.map(({ sfen }) => sfen);
        };
        const [edges, golds] = [await reached(edge), await reached(gold)];
        const at = golds.findIndex((sfen, ply) => ply > moves.length && edges.includes(sfen));
        expect(at).toBe(20);
        expect(golds.slice(at)).toEqual(edges.slice(at));
    });
});

describe("切り出しと書き出し", () => {
    it("切り出したファイルを、そのまま開ける", async () => {
        const client = createBrowser().tab();
        const book = await client.open({ kind: "file", file: bookFile() });
        const { file, positions } = await book.cut(CUT);
        expect(positions).toBe(3);
        expect(file.name).toBe("test-cut.db");
        const cut = await client.open({ kind: "file", file });
        await expect(cut.position(P26)).resolves.toMatchObject({ known: false });
        await expect(cut.position(P76_34)).resolves.toMatchObject({ known: true });
        // 先をたどらなかった手も、元と同じ値で残る。
        const { moves } = await cut.position(START);
        expect(moves).toEqual((await book.position(START)).moves);
        expect(moves).toHaveLength(2);
    });

    it("起点が定跡に無ければ、そこまでの手順があっても 1 局面も切り出さない", async () => {
        const book = await createBrowser().tab().open({ kind: "file", file: bookFile() });
        const outside = { ...CUT, line: line("7g7f", "9c9d"), ply: 2 };
        await expect(book.cut(outside)).resolves.toMatchObject({ positions: 0 });
    });

    it("足した直後でも、伝え直した値で切り出す", async () => {
        // 1 度落とすと、伝え直しが切り出しの準備より後に終わる。
        const engine = sabotage("preview", (total) => total === 1);
        const client = createBrowser({ wasm: engine }).tab();
        const book = await client.open({ kind: "file", file: bookFile() });
        let cutting: Promise<CutResult> | undefined;
        book.subscribe(() => {
            if (book.getState().additions.values !== "pending") return;
            cutting ??= book.cut({ ...CUT, line: line(), ply: 0 });
        });
        await book.additions.add([DEEPER], null);
        const { file } = (await cutting) as CutResult;
        const cut = await client.open({ kind: "file", file });
        await expect(lookUp(cut, START, "7g7f")).resolves.toBe(42);
    });

    it("切り出しの計算は、終わるたびに Worker を休ませ、落ちてもやり直さない", async () => {
        const { tab, workers } = createBrowser();
        const book = await tab().open({ kind: "file", file: bookFile() });
        await surveyed(book);
        const resting = workers.alive();
        await book.cut(CUT);
        expect(workers.alive()).toBe(resting);
        await book.estimateExport();
        expect(workers.alive()).toBe(resting);

        const cut = vi.fn(crash);
        const broken = await createBrowser({ wasm: patched({ cut }) })
            .tab()
            .open({ kind: "file", file: bookFile() });
        await expect(broken.cut(CUT)).rejects.toMatchObject({ code: "crashed" });
        expect(cut).toHaveBeenCalledTimes(1);
    });

    it("足した手を合わせて書き出し、端末に残して開ける", async () => {
        const { tab, device, restart } = createBrowser();
        const client = tab();
        const book = await client.open({ kind: "file", file: bookFile() });
        await book.additions.add([DEEPER], null);
        const estimate = await book.estimateExport();
        expect(estimate).toMatchObject({ blocked: null });
        expect(estimate.seconds).toBeGreaterThan(0);
        const job = book.startExport();
        const phases = new Set<string>();
        job.onProgress(({ phase }) => phases.add(phase));
        const result = await job.result;
        expect(result.positions).toBe(5);
        expect(phases.size).toBeGreaterThan(0);
        const added = await book.additions.add([step(P26, 1, "3c3d", 10)], null);
        const kept = await client.keep(result, "新しい定跡.db");
        const next = await client.open({ kind: "recent", id: kept.id });
        await expect(lookUp(next, START, "7g7f")).resolves.toBe(42);
        const { moves } = await next.position(P76_34_26);
        expect(moves).toMatchObject([{ usi: "8c8d", value: 42, depth: DEEPER.depth }]);
        await expect(next.additions.inherit(book.id, result.stamp)).resolves.toBe(1);
        expect(next.getState().additions.groups).toMatchObject([{ id: added.id }]);
        expect(book.getState().additions.moves).toBe(2);

        await book.startExport().result;
        expect(device.files.size).toBe(2);
        restart();
        const later = tab();
        const reopened = await later.open({ kind: "recent", id: kept.id });
        await vi.waitFor(() => expect(device.files.size).toBe(1));
        const stored = await later.storedFile(kept.id);
        await expect(stored.text()).resolves.toBe(await result.file.text());
        await expect(later.storedFile(book.id)).rejects.toMatchObject({ code: "gone" });
        await later.forget(kept.id, await seenIn(later, kept));
        reopened.close();
        await vi.waitFor(() => expect(device.files.size).toBe(0));
        await expect(later.recent()).resolves.toMatchObject([{ id: book.id }]);
    });

    it("使わない結果はブラウザから消し、残したものは消さない", async () => {
        const { tab, device } = createBrowser();
        const client = tab();
        const book = await client.open({ kind: "file", file: bookFile() });
        await book.additions.add([DEEPER], null);
        const dropped = await book.startExport().result;
        const wanted = await book.startExport().result;
        expect(device.files.size).toBe(2);
        client.discardExport(dropped);
        await vi.waitFor(() => expect(device.files.size).toBe(1));
        await expect(client.keep(dropped, "消した.db")).rejects.toMatchObject({ code: "gone" });
        // 残している途中で捨てられても、残せたなら残す。
        const keeping = client.keep(wanted, "残した.db");
        client.discardExport(wanted);
        const kept = await keeping;
        client.discardExport(wanted);
        await expect(client.storedFile(kept.id)).resolves.toMatchObject({ size: wanted.file.size });
        await expect(client.recent()).resolves.toHaveLength(2);
    });

    it("残せなかった結果は、もう一度残せて、残している途中で捨てられていたら消す", async () => {
        const { tab, device } = createBrowser();
        const client = tab();
        const book = await client.open({ kind: "file", file: bookFile() });
        const result = await book.startExport().result;
        fillStorage();
        const refused = { code: "notSaved" };
        await expect(client.keep(result, "a.db")).rejects.toMatchObject(refused);
        expect(device.files.size).toBe(1);
        const keeping = client.keep(result, "a.db");
        client.discardExport(result);
        await expect(keeping).rejects.toMatchObject(refused);
        await vi.waitFor(() => expect(device.files.size).toBe(0));
    });

    it("できたファイルの行き先が決まる前にタブが捨てられたら、終わっていないと分かる", async () => {
        const { tab, restart } = createBrowser();
        const book = await tab().open({ kind: "file", file: bookFile() });
        await book.startExport().result;
        const unfinished = async () => (await seenIn(tab(), book)).unfinishedExport;
        // 結果を持つタブが生きている間は、ほかのタブで知らせない。
        await expect(unfinished()).resolves.toBe(false);
        restart();
        await expect(unfinished()).resolves.toBe(true);
    });

    it.each([
        ["保存した", (client, result) => client.settleExport(result)],
        ["ブラウザに残した", (client, result) => client.keep(result, "a.db")],
        ["捨てた", (client, result) => client.discardExport(result)],
    ] satisfies [string, (client: BookClient, result: ExportResult) => unknown][])(
        "行き先が決まった書き出しは、終わったものとする (%s)",
        async (_, decide) => {
            const { tab, restart } = createBrowser();
            const client = tab();
            const book = await client.open({ kind: "file", file: bookFile() });
            const result = await book.startExport().result;
            await decide(client, result);
            restart();
            await vi.waitFor(async () =>
                expect(await seenIn(tab(), book)).toMatchObject({ unfinishedExport: false }),
            );
            // 前の書き出しの印を外すときに、次の書き出しの印まで外さない。
            await book.startExport().result;
            await decide(client, result);
            await new Promise((resolve) => setTimeout(resolve, 20));
            restart();
            await expect(seenIn(tab(), book)).resolves.toMatchObject({ unfinishedExport: true });
        },
    );

    it("保存し終えた結果も、続けてブラウザに残せる", async () => {
        const { tab, restart } = createBrowser();
        const client = tab();
        const book = await client.open({ kind: "file", file: bookFile() });
        const result = await book.startExport().result;
        client.settleExport(result);
        client.settleExport(result);
        const kept = await client.keep(result, "残した.db");
        restart();
        const later = tab();
        await expect(seenIn(later, book)).resolves.toMatchObject({ unfinishedExport: false });
        await expect(later.storedFile(kept.id)).resolves.toMatchObject({ size: result.file.size });
    });

    it("見るだけのタブでも、見積もるときに別のタブで足した手を読み直し、書き出しに入れる", async () => {
        const { tab } = createBrowser();
        const first = await tab().open({ kind: "file", file: bookFile() });
        const client = tab();
        const second = await client.open({ kind: "file", file: bookFile() });
        const group = await first.additions.add([DEEPER], null);
        expect(second.getState().additions.moves).toBe(0);
        await second.estimateExport();
        expect(second.getState()).toMatchObject({
            writable: false,
            additions: { moves: 1, groups: [{ id: group.id }] },
        });
        await valuesReady(second);
        const { additions } = second.getState();
        await second.estimateExport();
        // 変わっていなければ、引いてあったものを引き直させない。
        expect(second.getState().additions).toBe(additions);
        const { file, stamp } = await second.startExport().result;
        const merged = await client.open({ kind: "file", file });
        await expect(lookUp(merged, START, "7g7f")).resolves.toBe(42);
        await expect(merged.additions.inherit(first.id, stamp)).resolves.toBe(0);
    });

    it("中止すると書きかけと途中の印を消し、途中で閉じると印が残る", async () => {
        const { tab, device, restart } = createBrowser();
        const client = tab();
        const book = await client.open({ kind: "file", file: bookFile() });
        const { estimate } = device.storage;
        // 書き始める直前で止まったままにする。
        device.storage.estimate = () => new Promise(() => {});
        const unfinished = async (from = client) => (await from.recent())[0]?.unfinishedExport;

        const job = book.startExport();
        job.cancel();
        await expect(job.result).rejects.toMatchObject({ name: "AbortError" });
        await vi.waitFor(() => expect(device.files.size).toBe(0));
        await expect(unfinished()).resolves.toBe(false);

        const { result } = book.startExport();
        await expect(unfinished(tab())).resolves.toBe(false);
        restart();
        await vi.waitFor(async () => expect(await unfinished(tab())).toBe(true));
        await tab().dismissUnfinishedExport(book.id);
        await expect(unfinished(tab())).resolves.toBe(false);
        book.close();
        await expect(result).rejects.toMatchObject({ name: "AbortError" });
        device.storage.estimate = estimate;
    });

    it("重なった書き出しの片方が終わっても、続いている方の途中の印が残る", async () => {
        for (const finish of ["first", "second"] as const) {
            vi.stubGlobal("indexedDB", new IDBFactory());
            const { tab, device, restart } = createBrowser();
            const client = tab();
            const book = await client.open({ kind: "file", file: bookFile() });
            const { estimate } = device.storage;
            let exports = 0;
            device.storage.estimate = () =>
                finish === "first" && ++exports === 1 ? estimate() : new Promise(() => {});
            const first = book.startExport();
            const second = book.startExport();
            if (finish === "first") await first.result;
            else second.cancel();
            await Promise.race([first.result, second.result]).catch(() => undefined);
            await new Promise((resolve) => setTimeout(resolve, 20));
            restart();
            await expect(tab().recent()).resolves.toMatchObject([{ unfinishedExport: true }]);
            book.close();
        }
    });

    it("端末の中を使えないブラウザでは書き出せない", async () => {
        const book = await createBrowser({ opfs: false })
            .tab()
            .open({ kind: "file", file: bookFile() });
        await expect(book.estimateExport()).resolves.toMatchObject({ blocked: "noOpfs" });
        await expect(book.startExport().result).rejects.toMatchObject({ code: "noOpfs" });
    });

    it("Wasm の扱えるメモリを超える定跡は、始める前に書き出せないと分かる", async () => {
        const estimate_export = () =>
            JSON.stringify({ method: "full", positions: 1, memoryBytes: 5 * 2 ** 30, bytes: 1 });
        const book = await createBrowser({ wasm: patched({ estimate_export }) })
            .tab()
            .open({ kind: "file", file: bookFile() });
        await expect(book.estimateExport()).resolves.toMatchObject({ blocked: "tooLarge" });
    });
});
