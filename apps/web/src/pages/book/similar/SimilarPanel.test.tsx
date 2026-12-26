import type { BookLine, SimilarPosition } from "@shogi/book-client";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { type ComponentProps, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { createTestBook, HIRATE } from "../book-test-support";
import { bookLayout } from "../layout";
import { useBookLine } from "../useBookLine";
import { type BookView, openLine, startView } from "../view";
import { type BookViewer, BookViewerContext, useBookViewer } from "../viewer/context";
import { SimilarAskProvider, useSimilarAsk } from "./ask";
import { SimilarBar } from "./SimilarBar";
import { SimilarPanel, useShowsSimilar } from "./SimilarPanel";

const { useCloseOnBack } = vi.hoisted(() => ({
    useCloseOnBack: vi.fn<(open: boolean, close: () => void) => void>(),
}));
vi.mock("../viewer/useOverlay", () => ({ useCloseOnBack }));
/** 端末の「戻る」。開いている欄が無ければ何もしない。 */
const goBack = () =>
    act(async () => {
        const [open, close] = useCloseOnBack.mock.lastCall ?? [];
        if (open) close?.();
    });

const { book } = createTestBook({
    "": "2g2f:44 7g7f:40",
    "2g2f": "8c8d:38",
    "2g2f 8c8d": "2f2e:40",
});
const TREE_LINE: BookLine = { start: HIRATE, startPly: 0, moves: ["2g2f", "8c8d"] };

const found: SimilarPosition = {
    sfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w -",
    turn: "gote",
    differences: [{ kind: "moved", from: "2f", to: "2g", piece: "P", foundPiece: "P" }],
    changes: 1,
    places: 2,
    squares: ["2f", "2g"],
    best: { usi: "8c8d", value: 38, playable: true },
};

function Candidates() {
    const { current } = useBookViewer();
    const { ask } = useSimilarAsk();
    if (useShowsSimilar(current)) return <SimilarPanel at={current} />;
    return (
        <button type="button" onClick={ask}>
            候補手 {current.moves.length}
        </button>
    );
}

type Similar = (...args: Parameters<typeof book.similar>) => Promise<void>;

function show(start: BookView, similar: Similar = async (_, onFound) => onFound(found)) {
    const actions = {
        goTo: vi.fn(),
        openSimilar: vi.fn(),
        setPanel: vi.fn(),
    };
    const search = vi.fn(similar);
    const setBoardMarks = vi.fn();
    const client = { ...book, similar: search };
    let setView: (view: BookView) => void = () => undefined;
    function Viewer(props: Omit<ComponentProps<typeof BookViewerContext>, "value">) {
        const [view, set] = useState(start);
        setView = set;
        const state = book.getState();
        const viewer = {
            ...useBookLine(book, view, state.additions),
            book: client,
            state,
            view,
            layout: bookLayout(1280, 800),
            actions,
            setBoardMarks,
        } as unknown as BookViewer;
        return <BookViewerContext value={viewer} {...props} />;
    }
    render(
        <Viewer>
            <SimilarAskProvider>
                <SimilarBar />
                <Candidates />
            </SimilarAskProvider>
        </Viewer>,
    );
    return {
        actions,
        search,
        setBoardMarks,
        setView: (view: BookView) => act(async () => setView(view)),
    };
}

const card = () => screen.findByRole("button", { name: /最善/ });
/** 定跡に無い手を 1 手指した局面。 */
const variants = ["8P/PPPPPPPP1", "P8/1PPPPPPPP", "4P4/PPPP1PPPP", "6P2/PPPPPP1PP"].map((rows) => ({
    ...found,
    sfen: `lnsgkgsnl/1r5b1/ppppppppp/9/9/${rows}/1B5R1/LNSGKGSNL w -`,
}));

describe("定跡に無い局面", () => {
    const outside: BookLine = { ...TREE_LINE, moves: [...TREE_LINE.moves, "9g9f"] };

    it("外れ方と、頼まれなくても探した札を出し、最後の候補手へ戻れる", async () => {
        const { actions, search } = show(startView(outside, 3));
        await screen.findByRole("heading", { name: "☖4手目" });
        expect(screen.getByText("3手目☗9六歩は候補手に無い")).toBeTruthy();
        fireEvent.click(await card());
        expect(actions.openSimilar).toHaveBeenCalledWith([found], 0);
        expect(search).toHaveBeenCalledTimes(1);
        fireEvent.click(screen.getByRole("button", { name: "3手目の候補手へ" }));
        expect(actions.goTo).toHaveBeenCalledWith(2);
    });

    it("外れてから 10 手を過ぎたら、押すまで探さない", async () => {
        const shuffle = ["9c9d", "4i4h", "4a4b", "4h4i", "4b4a"];
        const long = {
            ...outside,
            moves: [...outside.moves, ...shuffle, ...shuffle.slice(1), "4i4h"],
        };
        const { search } = show(startView(long, 13));
        const button = await screen.findByRole("button", { name: "似た局面を探す" });
        expect(search).not.toHaveBeenCalled();
        await act(async () => void fireEvent.click(button));
        expect(search).toHaveBeenCalledTimes(1);
    });

    it("探せなければ、もう一度を出す", async () => {
        const { search } = show(startView(outside, 3), async () => {
            throw new Error("stopped");
        });
        const failed = await screen.findByText("似た局面を探せなかった");
        await act(async () => {
            fireEvent.click(within(failed.parentElement as HTMLElement).getByRole("button"));
        });
        expect(search).toHaveBeenCalledTimes(2);
    });

    it("近い局面が無ければ、そう書く", async () => {
        show(startView(outside, 3), async () => undefined);
        expect(await screen.findByText("近い局面は定跡に無い")).toBeTruthy();
    });
});

describe("定跡にある局面", () => {
    it("手順の上の局面と、候補手を 1 手指した局面は札にせず、次に近い 3 つを出す", async () => {
        const start = { ...found, sfen: HIRATE };
        const { actions, search } = show(startView(TREE_LINE, 0), async (_, onFound, options) => {
            for (const position of [start, found, ...variants]) {
                options?.signal?.throwIfAborted();
                onFound(position);
            }
        });
        fireEvent.click(await screen.findByRole("button", { name: "候補手 2" }));
        const [nearest] = await screen.findAllByRole("button", { name: /最善/ });
        fireEvent.click(nearest);
        expect(actions.openSimilar).toHaveBeenCalledWith(variants.slice(0, 3), 0);
        expect(search.mock.lastCall?.[2]?.signal?.aborted).toBe(true);
        expect(screen.queryByRole("status")).toBeNull();
    });

    it("開いている間の「戻る」は、欄だけを閉じる", async () => {
        show(startView(TREE_LINE, 0));
        fireEvent.click(await screen.findByRole("button", { name: "候補手 2" }));
        await screen.findByRole("heading", { name: "似た局面" });
        await goBack();
        expect(screen.getByRole("button", { name: "候補手 2" })).toBeTruthy();
        await goBack();
        expect(screen.getByRole("button", { name: "候補手 2" })).toBeTruthy();
    });

    it("開くと見出しへフォーカスを移す", async () => {
        show(startView(TREE_LINE, 0));
        fireEvent.click(await screen.findByRole("button", { name: "候補手 2" }));
        const heading = await screen.findByRole("heading", { name: "似た局面" });
        expect(document.activeElement).toBe(heading);
    });

    it("頼むと候補手と替わり、閉じるか別の局面へ移ると候補手に戻る", async () => {
        const { search, setView } = show(startView(TREE_LINE, 0), async (_, onFound) =>
            onFound(variants[0]),
        );
        fireEvent.click(await screen.findByRole("button", { name: "候補手 2" }));
        await screen.findByRole("heading", { name: "似た局面" });
        await card();
        fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
        fireEvent.click(screen.getByRole("button", { name: "候補手 2" }));
        await card();
        await setView(startView(TREE_LINE, 1));
        expect(await screen.findByRole("button", { name: "候補手 1" })).toBeTruthy();
        expect(search).toHaveBeenCalledTimes(2);
    });
});

describe("似た局面へ移った後", () => {
    it("ほかの札へ移れ、手を進めると、行も違う升の印も消える", async () => {
        const other = {
            ...found,
            sfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/7P1/PPPPPPP1P/1B5R1/LNSGKGSNL w -",
        };
        const line: BookLine = { start: found.sfen, startPly: 1, moves: ["8c8d"] };
        const view: BookView = {
            ...openLine(startView(TREE_LINE, 1), line, "similar").view,
            similar: { line: TREE_LINE, from: "book", ply: 1, found: [found, other], index: 0 },
        };
        const { actions, setBoardMarks, setView } = show({ ...view, ply: 1 });
        await screen.findByRole("button", { name: /候補手/ }).catch(() => undefined);
        expect(setBoardMarks).toHaveBeenLastCalledWith({ squares: ["2f", "2g"], arrows: "none" });
        fireEvent.click(screen.getByRole("button", { name: "似た局面 1" }));
        expect(actions.openSimilar).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "似た局面 2" }));
        expect(actions.openSimilar).toHaveBeenCalledWith([found, other], 1);
        await setView({ ...view, ply: 2 });
        expect(setBoardMarks).toHaveBeenLastCalledWith(null);
        expect(screen.queryByRole("button", { name: /^似た局面/ })).toBeNull();
    });
});
