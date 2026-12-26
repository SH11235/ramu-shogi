import type { KifuTree } from "@shogi/app-core";
import type { PlayRecord } from "@shogi/ui/record/play";
import { act, cleanup, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { usePlaySaves } from "./hooks/usePlaySaves";
import { savePlayHandoff } from "./lib/playHandoff";

interface CapturedShogiMatchProps {
    initialReview?: { sfen: string; moves: string[] };
    reviewMode?: boolean;
    viewerMode?: boolean;
    onPlayPhaseChange?: (phase: string) => void;
    onOpenInBook?: (handoff: { ply: number }) => void;
    onOpenAsStudy?: (tree: KifuTree, info: { players?: PlayRecord["players"] }) => void;
    playSaves?: ReturnType<typeof usePlaySaves>["saves"];
}

const capturedProps: CapturedShogiMatchProps[] = [];
let shouldBlock: (() => Promise<boolean>) | undefined;

vi.mock("@shogi/ui", () => ({
    ShogiMatch: (props: CapturedShogiMatchProps) => {
        capturedProps.push(props);
        return <div data-testid="shogi-match" />;
    },
    EngineControlPanel: () => null,
    useDevMode: () => false,
}));
const { navigate, history } = vi.hoisted(() => ({
    navigate: vi.fn(),
    history: { location: { state: {} as object }, flush: vi.fn() },
}));
vi.mock("@tanstack/react-router", () => ({
    useNavigate: () => navigate,
    useRouter: () => ({ history }),
    useBlocker: (opts: { shouldBlockFn: () => Promise<boolean> }) => {
        shouldBlock = opts.shouldBlockFn;
    },
    Link: ({ children }: { children: React.ReactNode }) => <a href="/">{children}</a>,
}));
vi.mock("./components/HeaderNav", () => ({ HeaderNav: () => null }));
vi.mock("./components/NavDrawer", () => ({ NavDrawer: () => null }));
vi.mock("./hooks/useAccountNnue", () => ({
    useAccountNnue: () => undefined,
}));
vi.mock("./platform/wasm-engine-client", () => ({
    createWebWasmEngineClient: () => ({}),
    createWebEngineOptions: () => [
        { id: "wasm", label: "内蔵", createClient: () => ({}), kind: "internal", maxThreads: 8 },
    ],
}));

vi.mock("./lib/studyEntry", () => ({
    createStudyFromKifuTree: vi.fn(),
    openStudyAtLastMove: vi.fn(),
    openStudyFromLocalGame: vi.fn(),
}));

const { createStudyFromKifuTree, openStudyAtLastMove, openStudyFromLocalGame } = await import(
    "./lib/studyEntry"
);
const { default: App } = await import("./App");
const { AppDialogHost } = await import("./components/AppDialogs");

const KEY = "ramu_review_kifu";
const MIDGAME_SFEN = "ln1gk1snl/1r4g2/p1ppppspp/6p2/1p5P1/2P6/PPSPPPP1P/2G4R1/LN2KGSNL w Bb 1";

describe("/play (App): 引き継がれた局面", () => {
    beforeEach(() => {
        window.sessionStorage.clear();
        capturedProps.length = 0;
    });
    afterEach(cleanup);

    it("対局画面のタイトルを指定する", () => {
        render(<App />);
        expect(document.title).toBe("AI対局 | ラム将棋");
    });

    it("引き継がれた局面があれば、その開始局面と手順を読み込んで開く", async () => {
        savePlayHandoff({ sfen: "startpos", moves: ["7g7f", "3c3d"] });

        render(<App />);
        await screen.findByTestId("shogi-match");

        expect(capturedProps.at(-1)?.initialReview).toEqual({
            sfen: "startpos",
            moves: ["7g7f", "3c3d"],
        });
    });

    it("通常の対局画面として開く（見るだけの画面にも、設定を隠す検討画面にもしない）", async () => {
        savePlayHandoff({ sfen: "startpos", moves: ["7g7f"] });

        render(<App />);
        await screen.findByTestId("shogi-match");

        expect(capturedProps.at(-1)?.viewerMode).toBeUndefined();
        expect(capturedProps.at(-1)?.reviewMode).toBeUndefined();
    });

    it("平手以外・後手番開始の局面も、SFEN のまま読み込む", async () => {
        savePlayHandoff({ sfen: MIDGAME_SFEN, moves: ["B*5e"] });

        render(<App />);
        await screen.findByTestId("shogi-match");

        expect(capturedProps.at(-1)?.initialReview).toEqual({
            sfen: MIDGAME_SFEN,
            moves: ["B*5e"],
        });
    });

    it("読み込んだら消す（/play を開き直したときに前の局面を出さない）", async () => {
        savePlayHandoff({ sfen: "startpos", moves: ["7g7f"] });

        const first = render(<App />);
        await screen.findByTestId("shogi-match");
        expect(window.sessionStorage.getItem(KEY)).toBeNull();
        first.unmount();
        capturedProps.length = 0;

        render(<App />);
        await screen.findByTestId("shogi-match");
        expect(capturedProps.at(-1)?.initialReview).toBeUndefined();
    });

    it("StrictMode の二重実行でも、引き継がれた局面を取りこぼさない", async () => {
        savePlayHandoff({ sfen: "startpos", moves: ["7g7f"] });

        render(
            <StrictMode>
                <App />
            </StrictMode>,
        );
        await screen.findByTestId("shogi-match");

        expect(capturedProps.at(-1)?.initialReview).toEqual({ sfen: "startpos", moves: ["7g7f"] });
    });

    it("引き継がれた局面が無ければ、何も読み込まずに開く", async () => {
        render(<App />);
        await screen.findByTestId("shogi-match");

        expect(capturedProps.at(-1)?.initialReview).toBeUndefined();
    });
});

describe("/play (App): 対局中にページを離れるときの確認", () => {
    afterEach(cleanup);

    const startMatch = async () => {
        const view = render(<App />);
        render(<AppDialogHost />);
        await screen.findByTestId("shogi-match");
        act(() => capturedProps.at(-1)?.onPlayPhaseChange?.("playing"));
        return view;
    };

    it("確認中にもう一度離れようとしても、確認は 1 つだけ出して同じ答えを返す", async () => {
        await startMatch();
        let first: Promise<boolean> = Promise.resolve(false);
        let second: Promise<boolean> = Promise.resolve(false);
        await act(async () => {
            first = shouldBlock?.() ?? first;
            second = shouldBlock?.() ?? second;
        });
        expect(screen.getAllByRole("alertdialog")).toHaveLength(1);
        act(() => screen.getByRole("button", { name: "対局に戻る" }).click());
        await expect(first).resolves.toBe(true);
        await expect(second).resolves.toBe(true);
        expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("離脱確認中の終局は確認を閉じ、結果画面にとどまる", async () => {
        await startMatch();
        let pending = Promise.resolve(false);
        await act(async () => {
            pending = shouldBlock?.() ?? pending;
        });
        expect(screen.getByRole("alertdialog")).toBeTruthy();
        act(() => capturedProps.at(-1)?.onPlayPhaseChange?.("finished"));
        await expect(pending).resolves.toBe(true);
        expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("ページを離れたら、答えを待っている確認を閉じ、古い移動は止める", async () => {
        const view = await startMatch();
        let pending: Promise<boolean> = Promise.resolve(false);
        await act(async () => {
            pending = shouldBlock?.() ?? pending;
        });
        expect(screen.getByRole("alertdialog")).toBeTruthy();
        act(() => view.unmount());
        await expect(pending).resolves.toBe(true);
        expect(screen.queryByRole("alertdialog")).toBeNull();
    });
});

describe("/play (App): 終局後に定跡で見る", () => {
    const game = { id: "game-a", moves: [], result: { winner: "sente" } } as unknown as PlayRecord;
    const last = () => capturedProps.at(-1);

    beforeEach(() => {
        navigate.mockReset();
        history.location.state = {};
    });
    afterEach(cleanup);

    it("戻ったときに出し直す対局と局面を、いまの履歴に書いてから移る", () => {
        render(<App />);
        history.location.state = { __TSR_index: 4 };
        act(() => last()?.playSaves?.onChange(game));
        act(() => last()?.onOpenInBook?.({ ply: 3 }));
        expect(navigate.mock.calls).toEqual([
            [
                {
                    to: "/play",
                    state: { finishedGame: { record: game, ply: 3 } },
                    replace: true,
                    ignoreBlocker: true,
                },
            ],
            [
                {
                    to: "/book",
                    state: {
                        bookHandoff: { ply: 3 },
                        bookOrigin: { screen: "play", index: 4 },
                    },
                },
            ],
        ]);
    });

    it("戻った後に次の対局へ進んだら、履歴から前の結果を消す", () => {
        history.location.state = { finishedGame: { record: game, ply: 3 } };
        render(<App />);
        expect(last()?.playSaves?.finished?.ply).toBe(3);
        act(() => last()?.onPlayPhaseChange?.("setup"));
        act(() => last()?.onPlayPhaseChange?.("finished"));
        expect(navigate).not.toHaveBeenCalled();
        act(() => last()?.onPlayPhaseChange?.("playing"));
        expect(navigate).toHaveBeenCalledWith(
            expect.objectContaining({ to: "/play", state: { finishedGame: undefined } }),
        );
    });
});

describe("/play (App): 終局後に研究ノートで開く", () => {
    const time = { mainMs: 0, byoyomiMs: 0, incrementMs: 0, enabled: false };
    const nnue = { presetKey: null, nnueId: null };
    const game: PlayRecord = {
        id: "game-a",
        startedAt: 1,
        startSfen: "startpos",
        moves: [{ usi: "7g7f" }],
        startPly: 0,
        sides: { sente: { role: "human" }, gote: { role: "human" } },
        players: { sente: "あなた", gote: "あなた" },
        nnue: { sente: nnue, gote: nnue },
        timeSettings: { sente: time, gote: time },
        searchLimits: { sente: { kind: "clock" }, gote: { kind: "clock" } },
        engineThreads: { sente: 0, gote: 0 },
        clocks: { sente: time, gote: time },
        hintCount: 0,
        result: {
            winner: "sente",
            reason: { kind: "resignation", loser: "gote" },
            totalMoves: 1,
        },
    };
    const tree = {} as KifuTree;
    const last = () => capturedProps.at(-1);
    const openAsStudy = async () => {
        await act(async () => last()?.onOpenAsStudy?.(tree, { players: game.players }));
        await vi.waitFor(() => expect(navigate).toHaveBeenCalled());
    };

    beforeEach(() => {
        localStorage.clear();
        navigate.mockReset();
        history.location.state = {};
        vi.mocked(openStudyFromLocalGame).mockReset().mockResolvedValue({ studyId: "study-saved" });
        vi.mocked(createStudyFromKifuTree)
            .mockReset()
            .mockResolvedValue({ studyId: "study-new" } as never);
        vi.mocked(openStudyAtLastMove).mockReset();
    });
    afterEach(cleanup);

    it("定跡から戻って開くと、その対局から前に作ったノートを開く", async () => {
        const first = render(<App />);
        act(() => last()?.playSaves?.onChange(game));
        first.unmount();
        history.location.state = { finishedGame: { record: game, ply: 1 } };
        render(<App />);
        act(() => void last()?.playSaves?.finished?.onShow());
        await openAsStudy();
        expect(vi.mocked(openStudyFromLocalGame).mock.calls[0][0].record).toEqual(game);
        expect(createStudyFromKifuTree).not.toHaveBeenCalled();
        expect(navigate).toHaveBeenCalledWith({
            to: "/studies/$studyId",
            params: { studyId: "study-saved" },
        });
    });

    it("対局していない局面は、盤の手順からノートを作る", async () => {
        render(<App />);
        await openAsStudy();
        expect(openStudyFromLocalGame).not.toHaveBeenCalled();
        expect(createStudyFromKifuTree).toHaveBeenCalledWith(tree, { players: game.players });
        expect(openStudyAtLastMove).toHaveBeenCalledWith("study-new");
        expect(navigate).toHaveBeenCalledWith({
            to: "/studies/$studyId",
            params: { studyId: "study-new" },
        });
    });
});
