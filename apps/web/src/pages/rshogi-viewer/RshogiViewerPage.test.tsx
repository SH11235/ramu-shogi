import { act, cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

let gameId = "game-1";
let onGameLoaded: ((game: { meta: { senteName: string; goteName: string } }) => void) | undefined;
let unavailableAction: ReactNode;
let entryKey = "entry-1";
let viewer: { initialPly?: number; onPlyChange?: (ply: number) => void } = {};
vi.mock("@shogi/ui", () => ({
    RshogiCsaViewer: (props: {
        onGameLoaded: typeof onGameLoaded;
        unavailableAction: ReactNode;
        initialPly?: number;
        onPlyChange?: (ply: number) => void;
    }) => {
        viewer = props;
        onGameLoaded = props.onGameLoaded;
        unavailableAction = props.unavailableAction;
        return null;
    },
}));
vi.mock("@tanstack/react-router", () => ({
    getRouteApi: () => ({ useParams: () => ({ gameId }) }),
    useLocation: ({ select }: { select: (location: unknown) => unknown }) =>
        select({ pathname: "/", state: { __TSR_key: entryKey } }),
    useMatch: ({ select }: { select: (match: unknown) => unknown }) => select({ pathname: "/" }),
    Link: ({ children, to }: { children: ReactNode; to?: string }) => (
        <a href={to ?? "/"}>{children}</a>
    ),
}));
vi.mock("../../components/NavDrawer", () => ({ NavDrawer: () => null }));
vi.mock("../../components/HeaderNav", () => ({ HeaderNav: () => null }));
vi.mock("../../components/OpenStudyButton", () => ({ OpenStudyButton: () => null }));
vi.mock("../../hooks/usePlayFromPosition", () => ({ usePlayFromPosition: () => vi.fn() }));
vi.mock("../../lib/studyEntry", () => ({ openStudyFromRshogiGame: vi.fn() }));
vi.mock("../../platform/wasm-engine-client", () => ({
    createWebEngineOptions: () => [
        { id: "wasm", label: "内蔵", createClient: vi.fn(), kind: "internal", maxThreads: 8 },
    ],
}));

const { default: RshogiViewerPage } = await import("./RshogiViewerPage");

afterEach(() => {
    cleanup();
    gameId = "game-1";
    entryKey = "entry-1";
    window.sessionStorage.clear();
    onGameLoaded = undefined;
    document.title = "ラム将棋";
});

describe("棋譜の title", () => {
    it("読み込み前、読み込み後、別の棋譜への移動で表示を切り替える", () => {
        document.title = "ラム将棋";
        const view = render(<RshogiViewerPage />);
        expect(document.title).toBe("棋譜 | ラム将棋");
        act(() => onGameLoaded?.({ meta: { senteName: "先手太郎", goteName: "後手花子" } }));
        expect(document.title).toBe("先手太郎 対 後手花子 | ラム将棋");
        expect(screen.getByText("先手太郎 対 後手花子")).toBeTruthy();
        gameId = "game-2";
        view.rerender(<RshogiViewerPage />);
        expect(document.title).toBe("棋譜 | ラム将棋");
        act(() => onGameLoaded?.({ meta: { senteName: "次の先手", goteName: "次の後手" } }));
        expect(document.title).toBe("次の先手 対 次の後手 | ラム将棋");
        view.unmount();
        expect(document.title).toBe("ラム将棋");
    });
});

describe("見ていた手に戻る", () => {
    const leaveAt = (ply: number) => {
        const view = render(<RshogiViewerPage />);
        act(() => viewer.onPlyChange?.(ply));
        view.unmount();
    };

    it("離れて同じ履歴の位置へ戻る・読み直すと、見ていた手で開く", () => {
        leaveAt(57);
        render(<RshogiViewerPage />);
        expect(viewer.initialPly).toBe(57);
    });

    it("一覧から開き直したときと、別の棋譜では、初めから開く", () => {
        leaveAt(57);
        entryKey = "entry-2";
        const view = render(<RshogiViewerPage />);
        expect(viewer.initialPly).toBeUndefined();
        entryKey = "entry-1";
        gameId = "game-2";
        view.rerender(<RshogiViewerPage />);
        expect(viewer.initialPly).toBeUndefined();
    });
});

describe("棋譜を開けないとき", () => {
    it("観戦の一覧へのリンクを渡す", () => {
        render(<RshogiViewerPage />);
        render(<div>{unavailableAction}</div>);
        expect(screen.getByRole("link", { name: "観戦の一覧へ" }).getAttribute("href")).toBe(
            "/rshogi-viewer",
        );
    });
});
