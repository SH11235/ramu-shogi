import type { BookClient, BookErrorCode, RecentBook } from "@shogi/book-client";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OpenFailure } from "../BookPage";
import { sampleLine } from "../sample";

const pickBookFile = vi.hoisted(() => vi.fn());
vi.mock("./pickFile", () => ({ pickBookFile }));
vi.mock("../viewer/useOverlay", () => ({ useCloseOnBack: () => undefined }));
vi.mock("../../../components/PageHeader", () => ({ PageHeader: () => null }));
vi.mock("../../../components/HeaderNav", () => ({ HeaderNav: () => null }));

const { OpenScreen } = await import("./OpenScreen");
// 渡されたときに取り込まれる。待つ時間に数えない。
await import("../give/read");

const mine: RecentBook = {
    id: "a1",
    name: "my-book.ybb",
    bytes: 4 * 2 ** 30,
    positions: 12_345_678,
    openedAt: 1,
    last: { line: sampleLine("yagura"), ply: 4 },
    stored: false,
    addedMoves: 0,
    access: "ready",
    unfinishedExport: false,
};

function createClient(...books: RecentBook[]) {
    let rows = books;
    const store = vi.fn(async () => {
        rows = rows.map((row) => ({ ...row, stored: true }));
    });
    const close = vi.fn();
    const client = {
        recent: async () => rows,
        forget: vi.fn(async (id: string) => {
            rows = rows.filter((row) => row.id !== id);
        }),
        removeStored: vi.fn(async () => {
            rows = rows.map((row) => ({ ...row, stored: false }));
        }),
        open: vi.fn(async () => ({ id: "a1", store, close })),
    };
    return { ...client, store, close };
}

async function show(client: object, props: Partial<Parameters<typeof OpenScreen>[0]> = {}) {
    const onOpen = vi.fn();
    render(
        <OpenScreen
            client={client as BookClient}
            opening={null}
            failure={null}
            missing={false}
            onOpen={onOpen}
            {...props}
        />,
    );
    await screen.findByRole("heading", { name: "見本の定跡" });
    return onOpen;
}

async function menu(item: string) {
    fireEvent.click(screen.getByRole("button", { name: "my-book.ybb の操作" }));
    fireEvent.click(await screen.findByRole("button", { name: item }));
}

const failed = (source: OpenFailure["source"], code: BookErrorCode): OpenFailure => ({
    source,
    code,
});

beforeEach(() => pickBookFile.mockReset());

describe("前に開いた定跡", () => {
    it("最後に見ていた手を出し、押すと続きから、最初からは初めの局面を開く", async () => {
        const onOpen = await show(createClient(mine));
        const row = screen.getByRole("button", { name: /^my-book.ybb.*局面/ });
        expect(row.textContent).toContain("1,235万局面4手目 ☖3四歩");
        fireEvent.click(row);
        expect(onOpen).toHaveBeenLastCalledWith({ kind: "recent", id: "a1" }, { fromStart: false });
        await menu("最初から");
        expect(onOpen).toHaveBeenLastCalledWith({ kind: "recent", id: "a1" }, { fromStart: true });
    });

    it("1 つも無ければ見出しごと出さない", async () => {
        await show(createClient());
        expect(screen.queryByText("前に開いた定跡")).toBeNull();
    });

    it("選び直しが要る定跡は、選んだファイルを前の定跡として渡す。やめたら何もしない", async () => {
        const onOpen = await show(createClient({ ...mine, access: "choose" }));
        pickBookFile.mockResolvedValueOnce(null);
        fireEvent.click(screen.getByRole("button", { name: "選び直す" }));
        const file = new File([], "my-book.ybb");
        pickBookFile.mockResolvedValueOnce({ file });
        fireEvent.click(screen.getByRole("button", { name: "選び直す" }));
        await waitFor(() => expect(onOpen).toHaveBeenCalled());
        expect(onOpen.mock.calls).toEqual([
            [{ kind: "recent", id: "a1", file }, { fromStart: false }],
        ]);
    });

    it("端末に置くと大きさが出て、端末から消すに替わる", async () => {
        const client = createClient(mine);
        await show(client);
        await menu("端末に置く");
        await screen.findByText("端末に 4.0 GB");
        expect(client.close).toHaveBeenCalled();
        await menu("端末から消す");
        await waitFor(() => expect(screen.queryByText("端末に 4.0 GB")).toBeNull());
        screen.getByRole("button", { name: /^my-book.ybb.*局面/ });
    });

    it("端末に置けなければ、理由とやり直しを行の下に出す", async () => {
        const client = createClient(mine);
        client.store.mockRejectedValueOnce(new Error("disk"));
        await show(client);
        await menu("端末に置く");
        const alert = await screen.findByRole("alert");
        expect(alert.textContent).toContain("端末に置けなかった");
        fireEvent.click(within(alert).getByRole("button", { name: "もう一度" }));
        await screen.findByText("端末に 4.0 GB");
    });

    it("足した手があるときだけ、一覧から消す前に確かめる", async () => {
        const client = createClient({ ...mine, addedMoves: 5 });
        await show(client);
        await menu("一覧から消す");
        const dialog = await screen.findByRole("alertdialog", { name: "足した手 5 も消える" });
        fireEvent.click(within(dialog).getByRole("button", { name: "やめる" }));
        await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
        const trigger = screen.getByRole("button", { name: "my-book.ybb の操作" });
        await waitFor(() => expect(document.activeElement).toBe(trigger));
        expect(client.forget).not.toHaveBeenCalled();

        await menu("一覧から消す");
        fireEvent.click(
            within(await screen.findByRole("alertdialog")).getByRole("button", {
                name: "一覧から消す",
            }),
        );
        await waitFor(() => expect(screen.queryByText("my-book.ybb")).toBeNull());
        expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
    });
});

describe("見本の定跡", () => {
    it("札を押すとその戦型で開く。端末にある間は、取得する大きさを出さない", async () => {
        const onOpen = await show(createClient());
        screen.getByText("取得 約5 MB");
        screen.getByText("12万局面");
        fireEvent.click(screen.getByRole("button", { name: "矢倉" }));
        const [source, options] = onOpen.mock.calls[0];
        expect(source.kind).toBe("sample");
        expect(options).toEqual({ opening: "yagura" });
    });

    it("取得済みなら、前に開いた定跡に見本の名前で並ぶ", async () => {
        await show(createClient({ ...mine, id: "sample", name: "sample.ybb.gz", stored: true }));
        expect(screen.queryByText(/取得/)).toBeNull();
        screen.getByRole("button", { name: /^見本の定跡.*局面/ });
    });

    it("押した札の下に進みを出す", async () => {
        await show(createClient(), {
            opening: {
                source: { kind: "sample", url: "/s" },
                opening: "yagura",
                progress: { done: 1, total: 4 },
            },
        });
        const card = screen.getByRole("button", { name: "矢倉" }).closest("li") as HTMLElement;
        expect(within(card).getByRole("progressbar").getAttribute("aria-valuenow")).toBe("25");
        expect(screen.getAllByRole("progressbar")).toHaveLength(1);
    });
});

describe("開く前に渡す", () => {
    const paste = (text: string) =>
        fireEvent.paste(document.body, { clipboardData: { getData: () => text, files: [] } });

    it("棋譜は、選び直さずに開ける最後の定跡で開き、無ければ見本で開く", async () => {
        const choose: RecentBook = { ...mine, id: "b2", access: "choose" };
        const given = expect.objectContaining({
            line: expect.objectContaining({ moves: ["7g7f", "3c3d"] }),
        });
        const onOpen = await show(createClient(choose, mine));
        paste("position startpos moves 7g7f 3c3d");
        await waitFor(() => expect(onOpen).toHaveBeenCalled());
        expect(onOpen).toHaveBeenCalledWith({ kind: "recent", id: "a1" }, { given });
        cleanup();

        const onOpenSample = await show(createClient(choose));
        paste("position startpos moves 7g7f 3c3d");
        await waitFor(() => expect(onOpenSample).toHaveBeenCalled());
        expect(onOpenSample.mock.calls[0][0].kind).toBe("sample");
    });

    it("落とした定跡はそのまま開き、読めない字は断る", async () => {
        const onOpen = await show(createClient(mine));
        paste("今日の天気");
        expect((await screen.findByRole("alert")).textContent).toBe("棋譜か局面として読めなかった");
        const file = new File(["#YANEURAOU-DB2016 1.00\n"], "new.db");
        fireEvent.drop(document.body, {
            dataTransfer: { types: ["Files"], items: [{ kind: "file", getAsFile: () => file }] },
        });
        await waitFor(() => expect(onOpen).toHaveBeenCalled());
        expect(onOpen.mock.calls[0][0]).toEqual({ kind: "file", file });
        expect(screen.queryByRole("alert")).toBeNull();
    });
});

describe("開く失敗", () => {
    const file = { kind: "file", file: new File([], "a.db") } as const;

    it.each([
        ["notBook", "定跡ファイルとして読めない"],
        ["truncated", "ファイルが途中で切れている"],
        ["unsorted", "局面の並びが崩れていて引けない"],
        ["tooLittleMemory", "この端末ではメモリが足りない"],
        ["crashed", "定跡を開けなかった"],
    ] as const)("%s は、理由と別のファイルを選ぶ操作を出す", async (code, text) => {
        const onOpen = await show(createClient(), { failure: failed(file, code) });
        const alert = screen.getByRole("alert");
        expect(alert.textContent).toContain(text);
        const next = { file: new File([], "b.db") };
        pickBookFile.mockResolvedValueOnce(next);
        fireEvent.click(within(alert).getByRole("button", { name: "別のファイルを選ぶ" }));
        await waitFor(() =>
            expect(onOpen).toHaveBeenCalledWith({ kind: "file", ...next }, undefined),
        );
    });

    it.each(["permission", "gone"] as const)("前の定跡の %s は、その行で選び直す", async (code) => {
        await show(createClient(mine, { ...mine, id: "b2", name: "other.db" }), {
            failure: failed({ kind: "recent", id: "a1" }, code),
        });
        const alert = screen.getByRole("alert");
        expect(alert.textContent).toContain("前に開いたファイルを読めない選び直す");
        expect(alert.closest("li")?.textContent).toContain("my-book.ybb");
    });

    it("見本を取得できなければ、同じ札をもう一度開く", async () => {
        const source = { kind: "sample", url: "/s" } as const;
        const onOpen = await show(createClient(), {
            failure: { ...failed(source, "network"), opening: "gangi" },
        });
        expect(screen.getByRole("alert").textContent).toContain("取得できなかった");
        fireEvent.click(screen.getByRole("button", { name: "もう一度" }));
        expect(onOpen).toHaveBeenCalledWith(source, { opening: "gangi" });
    });

    it("URL の定跡がこの端末に無ければ、そう書く", async () => {
        await show(createClient(), { missing: true });
        expect(screen.getByRole("alert").textContent).toContain("この端末に無い定跡");
    });
});
