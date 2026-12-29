import { parseStudySfen } from "@shogi/app-core";
import type { OpenBook } from "@shogi/book-client";
import { act, renderHook } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { expect, it, vi } from "vitest";
import { createTestBook, HIRATE } from "../book-test-support";
import { sfenAfter } from "../positions";
import { useBookLine } from "../useBookLine";
import { type BookView, startView } from "../view";
import { type BookViewer, BookViewerContext, useBookViewer } from "../viewer/context";
import { useLandings } from "./useLandings";

/** 平手から 2六歩 3四歩 7六歩 と、手順の違う 7六歩 3四歩 2六歩 が、同じ局面に着く。 */
const { book, setState } = createTestBook({
    "": "2g2f:44",
    "2g2f": "3c3d:38",
    "2g2f 3c3d": "7g7f:40",
    "2g2f 3c3d 7g7f": "8c8d:35",
    "7g7f 3c3d 2h6h": "8c8d:-20",
});

async function setUp(moves: string[], usis: string[] = [], start = HIRATE) {
    const position = vi.fn(book.position);
    const client = { ...book, position } as OpenBook;
    const view: BookView = startView({ start, startPly: 0, moves }, moves.length);
    const Viewer = ({ children }: PropsWithChildren) => {
        const state = book.getState();
        const viewer = { ...useBookLine(client, view, state.additions), book: client, state, view };
        return (
            <BookViewerContext value={viewer as unknown as BookViewer}>
                {children}
            </BookViewerContext>
        );
    };
    const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
    const { result, rerender } = renderHook(() => useLandings(useBookViewer().current, usis), {
        wrapper: Viewer,
    });
    await settle();
    return {
        position,
        landings: () => result.current,
        rerender,
        async again() {
            rerender();
            await settle();
        },
    };
}

it("定跡にない局面では、1 手で定跡に戻る手を、着いた局面の評価値で良い順に出す", async () => {
    const { landings } = await setUp(["7g7f", "3c3d"]);
    expect(landings().returning).toEqual(["2g2f", "2h6h"]);
    expect(["2g2f", "2h6h", "1g1f"].map(landings().of)).toEqual([35, -20, null]);
});

it("候補手のある局面では、訊かれた手だけを調べる", async () => {
    const { landings, position } = await setUp([], ["7g7f", "1g1f"]);
    expect(landings().returning).toBeNull();
    const start = parseStudySfen(HIRATE);
    const asked = position.mock.calls.map(([sfen]) => sfen).filter((sfen) => sfen !== HIRATE);
    expect(asked).toEqual([sfenAfter(start, "7g7f"), sfenAfter(start, "1g1f")]);
});

it("戻る手が無ければ、調べ終えたことが分かる空の並びを返す", async () => {
    const { landings } = await setUp(["1g1f", "1c1d"]);
    expect(landings().returning).toEqual([]);
});

it("詰んでいて指せる手が無ければ、調べ終えたことにする", async () => {
    const { landings } = await setUp([], [], "4k4/4G4/4P4/9/9/9/9/9/4K4 w - 1");
    expect(landings().returning).toEqual([]);
});

it("足した手が変わったら調べ直し、届くまでは前の結果を出しておく", async () => {
    const { landings, position, again, rerender } = await setUp(["7g7f", "3c3d"]);
    const before = position.mock.calls.length;
    await again();
    expect(position).toHaveBeenCalledTimes(before);
    expect(landings().outdated).toBe(false);
    const { additions } = book.getState();
    setState({ additions: { ...additions, moves: 1, values: "pending" } });
    rerender();
    expect([landings().of("2g2f"), landings().outdated]).toEqual([35, true]);
    await again();
    expect(position.mock.calls.length).toBeGreaterThan(before);
    expect(landings().returning).toEqual(["2g2f", "2h6h"]);
    // 値を伝え直している間に調べた値は、まだ替わることがある。
    expect(landings().outdated).toBe(true);
    setState({ additions: { ...additions, moves: 1, values: "ready" } });
    await again();
    expect(landings().outdated).toBe(false);
});

it("調べ直せなかったら、前の結果を捨てる", async () => {
    const { landings, position, again } = await setUp(["7g7f", "3c3d"]);
    position.mockRejectedValue(new Error());
    setState({ additions: { ...book.getState().additions, moves: 2 } });
    await again();
    expect([landings().of("2g2f"), landings().outdated]).toEqual([null, false]);
});
