import { setNoticeSpace } from "@shogi/ui/components/book/noticeSpace";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NOTHING_READ, type ReaderState } from "../analyze/reader";
import { createTestBook, HIRATE } from "../book-test-support";
import { type BookLayout, bookLayout } from "../layout";
import type { BookPanel } from "../search";
import { SimilarAskProvider } from "../similar/ask";
import { useTreeView } from "../tree/useTreeView";
import { useBookLine } from "../useBookLine";
import { type LineOrigin, startView } from "../view";
import { type BookViewer, BookViewerContext, useBookViewer } from "../viewer/context";
import { MovesArea } from "./MovesArea";
import { useMoveTable } from "./useMoveTable";

vi.mock("@tanstack/react-router", () => ({ useBlocker: () => undefined }));

const UNKNOWN = HIRATE.replace("9/PPPPPPPPP", "P8/1PPPPPPPP");
/** ☗2六歩 と指した局面。 */
const OPENED = HIRATE.replace("PPPPPPPPP/1B5R1", "PPPPPPP1P/1B5R1")
    .replace("/9/PPPPPPP1P", "/7P1/PPPPPPP1P")
    .replace(" b ", " w ");
const { book } = createTestBook({
    "": "2g2f:44 7g7f:40 1g1f:30 9g9f:20 5g5f:10 3g3f:0",
    "2g2f": "8c8d:44",
});
const analysis = { reading: false, toggle: () => undefined } as never;
const reader: ReaderState = { ...NOTHING_READ, ready: true };
const client = { ...book, similar: async () => undefined };

interface Shown {
    layout?: BookLayout;
    panel?: BookPanel;
    moves?: string[];
    actions?: Partial<BookViewer["actions"]>;
    trouble?: ReaderState["trouble"];
    from?: LineOrigin;
    startPly?: number;
}

function Area({ trouble = null }: Pick<Shown, "trouble">) {
    return (
        <MovesArea
            analysis={analysis}
            reader={{ ...reader, trouble }}
            table={useMoveTable(analysis, reader.readings, { fits: 3, near: 8 })}
            exporting={false}
            tree={useTreeView("book", useBookViewer().view)}
        />
    );
}

/** 幅に合わせて選ばなかった方の書き方は、隠して残してある。 */
const headings = () =>
    screen.getAllByRole("heading").map((heading) => {
        const seen = heading.cloneNode(true) as HTMLElement;
        for (const hidden of seen.querySelectorAll(".invisible")) hidden.remove();
        return seen.textContent;
    });

function show(
    start: string,
    {
        layout = bookLayout(1280, 800),
        panel = "moves",
        moves = [],
        actions = {},
        trouble = null,
        from = "book",
        startPly = 0,
    }: Shown = {},
) {
    const view = {
        ...startView({ start, startPly, moves }, startPly + moves.length),
        from,
        panel,
    };
    function Page() {
        const state = book.getState();
        const viewer = {
            ...useBookLine(book, view, state.additions),
            book: client,
            state,
            view,
            layout,
            changed: new Set(),
            actions,
            setPreview: () => undefined,
        } as unknown as BookViewer;
        return (
            <BookViewerContext value={viewer}>
                <SimilarAskProvider>
                    <Area trouble={trouble} />
                </SimilarAskProvider>
            </BookViewerContext>
        );
    }
    render(<Page />);
}

beforeEach(() => localStorage.clear());

it("次の手の欄と棋譜の欄を並べる", async () => {
    show(HIRATE);
    await screen.findByRole("button", { name: "1手目 ☗2六歩 評価値 +44" });
    expect(headings()).toEqual(["1手目の候補 ☗先手", "棋譜"]);
});

it("棋譜の「別の手」を押すと、その手数で指せる手をそばに並べ、選ぶまでは盤も表も動かさない", async () => {
    const actions = { goTo: vi.fn(), choose: vi.fn() };
    show(HIRATE, { moves: ["2g2f"], actions });
    fireEvent.click(await screen.findByRole("button", { name: "1手目 別の手5" }));
    const list = within(screen.getByRole("dialog", { name: "1手目 ☗2六歩 の代わり" }));
    const moves = list.getAllByRole("button");
    expect(moves.map(({ textContent }) => textContent?.replace("ここまで", ""))).toEqual([
        "☗2六歩+44",
        "☗7六歩+40",
        "☗1六歩+30",
        "☗9六歩+20",
        "☗5六歩+10",
        "☗3六歩0",
    ]);
    // 先の無い手は、見えた行から、選ぶ前にそうと分かる。
    const rows = list.getByRole("list");
    for (const size of ["scrollHeight", "clientHeight"]) {
        Object.defineProperty(rows, size, { value: 240 });
    }
    fireEvent.scroll(rows);
    await waitFor(() => expect(moves[1].textContent).toBe("☗7六歩ここまで+40"));
    expect(moves[0].textContent).toBe("☗2六歩+44");
    expect(list.getByRole("button", { current: true })).toBe(moves[0]);
    expect(actions.goTo).not.toHaveBeenCalled();
    fireEvent.click(moves[1]);
    expect(actions.choose).toHaveBeenCalledExactlyOnceWith("7g7f", 0);
    expect(screen.queryByRole("dialog")).toBeNull();
});

it("ツリーにすると、次の手の行を残したまま、棋譜の代わりに、いままでの手を並べる", async () => {
    show(HIRATE);
    await screen.findByRole("button", { name: "1手目 ☗2六歩 評価値 +44" });
    fireEvent.click(screen.getByRole("button", { name: "ツリー" }));
    expect(headings()).toEqual(["1手目の候補 ☗先手"]);
    expect(screen.getByRole("button", { name: "表" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "検討" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^2六歩, 1位, 評価値 \+44/ })).toBeTruthy();
    const past = within(screen.getByRole("region", { name: "いままでの手" }));
    expect(past.getByRole("button", { name: "開始局面", current: "step" })).toBeTruthy();
});

it("検討が止まった理由とやり直すボタンを見出しの下に出し、次の手は残す", async () => {
    show(HIRATE, { panel: "analyze", trouble: "failed" });
    await screen.findByRole("button", { name: "1手目 ☗2六歩 評価値 +44" });
    expect(screen.getByText("検討が止まりました")).toBeTruthy();
    expect(screen.getByRole("button", { name: "もう一度" })).toBeTruthy();
    expect(headings()).toEqual(["1手目の候補 ☗先手", "棋譜"]);
});

it("定跡に無い局面だけの手順では、始まりの局面を棋譜に出す", async () => {
    show(UNKNOWN);
    await screen.findByText("似た局面は定跡にありません");
    expect(screen.getByRole("button", { name: /開始局面/, current: "step" })).toBeTruthy();
});

it("定跡の中で見つけた局面は手数で、手数の分からない盤は「次の手」で見出しを書く", async () => {
    for (const [startPly, title] of [
        [13, "14手目の候補 ☖後手"],
        [1, "次の手 ☖後手"],
    ] as const) {
        show(OPENED, { from: "similar", startPly });
        await screen.findAllByRole("button", { name: /8四歩/ });
        expect(headings()[0]).toBe(title);
        cleanup();
    }
});

it("スマホでは、棋譜・表・ツリーを 1 組で切り替え、棋譜は行を選んでも開いておく", async () => {
    const goTo = vi.fn();
    show(HIRATE, { layout: bookLayout(390, 664), moves: ["2g2f"], actions: { goTo } });
    fireEvent.click(await screen.findByRole("button", { name: "棋譜" }));
    fireEvent.click(await screen.findByRole("button", { name: /^0手目 開始局面/ }));
    expect(goTo).toHaveBeenCalledWith(0);
    fireEvent.click(await screen.findByRole("button", { name: "1手目 別の手5" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "閉じる" }));
    expect(goTo).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "棋譜", pressed: true })).toBeTruthy();
});

describe("スマホでは、押すまで残る知らせが隠す分だけ、送れる所を低くする", () => {
    const layout = bookLayout(390, 844);
    const height = () => {
        const area = document.querySelector<HTMLElement>("section");
        return Number.parseFloat(area?.style.height ?? "") * 16;
    };
    function expectLowered() {
        const before = height();
        act(() => setNoticeSpace(72));
        expect(height()).toBe(before - 72);
        act(() => setNoticeSpace(0));
        expect(height()).toBe(before);
    }

    it("次の手", () => {
        show(HIRATE, { layout });
        expectLowered();
    });

    it("検討", () => {
        show(HIRATE, { layout, panel: "analyze" });
        expectLowered();
    });

    it("ページを縦に送る低い窓では、低くしない", () => {
        const low = bookLayout(412, 430);
        show(HIRATE, { layout: low });
        const before = height();
        act(() => setNoticeSpace(72));
        expect(height()).toBe(before);
        act(() => setNoticeSpace(0));
    });
});
