import type { GameRecordDetail } from "@shogi/api-contract";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const useLoaderData = vi.fn();
const exportGameRecordKif = vi.fn();

vi.mock("@tanstack/react-router", () => ({
    getRouteApi: () => ({ useLoaderData }),
    Link: ({ children }: { children: ReactNode }) => <a href="/public/games/example">{children}</a>,
}));
vi.mock(import("@shogi/ui/components/online-game-state"), async (load) => ({
    ...(await load()),
    exportGameRecordKif,
}));
vi.mock("../../lib/studyEntry", () => ({
    canOpenGameRecordAsStudy: () => false,
    openStudyFromGameRecord: vi.fn(),
}));
vi.mock("../../components/HeaderNav", () => ({ HeaderNav: () => null }));
vi.mock("../../components/PageHeader", () => ({ PageHeader: () => null }));
vi.mock("../../components/OpenStudyButton", () => ({ OpenStudyButton: () => null }));
vi.mock("../../components/PageContainer", () => ({
    PageContainer: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));

const { default: GameDetailPage } = await import("./GameDetailPage");

const HANDICAP_SFEN = "lnsgkgsnl/1r7/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1";

function game(overrides: Partial<GameRecordDetail> = {}): GameRecordDetail {
    return {
        id: "game-1",
        roomId: "room-1",
        publicId: null,
        source: "online_room",
        visibility: "private",
        status: "finished",
        result: { winner: "w", reason: "resign" },
        finishedAt: null,
        createdAt: "2026-07-21T00:00:00.000Z",
        participants: [
            { seat: "w", userId: null, displayNameSnapshot: "上手" },
            { seat: "b", userId: null, displayNameSnapshot: "下手" },
        ],
        initialSfen: HANDICAP_SFEN,
        metadata: null,
        moves: ["3c3d", "7g7f"],
        kifuText: "# KIF形式\n1 3c3d\n2 7g7f",
        startedAt: null,
        ...overrides,
    };
}

const kifText = () => screen.getByText(/KIF/, { selector: "pre" }).textContent;

describe("GameDetailPage の公開設定", () => {
    afterEach(() => vi.restoreAllMocks());

    it("通信切断後も限定公開のまま表示し、非公開への変更を再試行できる", async () => {
        const record = game({ source: "import", visibility: "unlisted", publicId: "shared" });
        useLoaderData.mockReturnValue(record);
        const request = vi
            .spyOn(globalThis, "fetch")
            .mockRejectedValueOnce(new TypeError("Failed to fetch"))
            .mockResolvedValueOnce(
                Response.json({ game: { visibility: "private", publicId: null } }),
            );

        render(<GameDetailPage />);
        const makePrivate = screen.getByRole("button", { name: /^非公開/ });
        fireEvent.click(makePrivate);
        expect((await screen.findByRole("alert")).textContent).toContain("もう一度");
        expect(makePrivate).toHaveProperty("disabled", false);
        const copyLink = { name: "共有リンクをコピー" };
        expect(screen.getByRole("button", copyLink)).toBeTruthy();

        fireEvent.click(makePrivate);
        expect((await screen.findByRole("status")).textContent).toContain("公開設定を更新");
        expect(screen.queryByRole("button", copyLink)).toBeNull();
        expect(screen.queryByRole("alert")).toBeNull();
        expect(request).toHaveBeenCalledTimes(2);
    });
});

describe("GameDetailPage の棋譜の本文", () => {
    it("公開設定に重ねて開いている間は、下に隠れた公開設定を操作させない", () => {
        useLoaderData.mockReturnValue(game({ source: "import" }));
        render(<GameDetailPage />);
        const setting = screen.getByRole("button", { name: "限定公開" });
        expect(setting.closest("[inert]")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "棋譜を表示" }));
        expect(setting.closest("[inert]")).not.toBeNull();
        const close = screen.getByRole("button", { name: "閉じる" });
        expect(close.closest("[inert]")).toBeNull();
        fireEvent.click(close);
        expect(setting.closest("[inert]")).toBeNull();
    });
});

describe("GameDetailPage のコピー操作", () => {
    afterEach(() => vi.restoreAllMocks());

    it("共有リンクと KIF を別々にコピーし、直近の結果を知らせる", async () => {
        const record = game({ source: "import", visibility: "unlisted", publicId: "shared" });
        useLoaderData.mockReturnValue(record);
        const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
        render(<GameDetailPage />);

        fireEvent.click(screen.getByRole("button", { name: "共有リンクをコピー" }));
        expect((await screen.findByRole("status")).textContent).toContain("共有リンク");
        expect(writeText).toHaveBeenLastCalledWith(`${window.location.origin}/public/games/shared`);

        const copyKif = screen.getByRole("button", { name: "KIF形式でコピー" });
        writeText.mockRejectedValueOnce(new Error("Clipboard unavailable"));
        fireEvent.click(copyKif);
        expect((await screen.findByRole("alert")).textContent).toContain("棋譜のコピーに失敗");
        expect(writeText).toHaveBeenLastCalledWith(record.kifuText);
        expect(screen.queryByRole("status")).toBeNull();

        fireEvent.click(copyKif);
        expect((await screen.findByRole("status")).textContent).toContain("棋譜をコピー");
        expect(screen.queryByRole("alert")).toBeNull();
    });
});

describe("GameDetailPage の KIF テキスト", () => {
    beforeEach(() => {
        useLoaderData.mockReset();
        exportGameRecordKif.mockReset();
    });

    it("対局ルームの棋譜は開始局面と指し手から作った KIF を出す", async () => {
        exportGameRecordKif.mockResolvedValue("#KIF version=2.0\n手合割：角落ち");
        useLoaderData.mockReturnValue(
            game({ startedAt: "2026-04-01T16:02:03Z", finishedAt: "2026-04-01T16:12:03Z" }),
        );

        render(<GameDetailPage />);

        await waitFor(() => expect(kifText()).toContain("手合割：角落ち"));
        expect(exportGameRecordKif).toHaveBeenCalledWith(
            {
                initialSfen: HANDICAP_SFEN,
                startedAt: "2026-04-01T16:02:03Z",
                finishedAt: "2026-04-01T16:12:03Z",
                moves: ["3c3d", "7g7f"],
                result: { winner: "w", reason: "resign" },
            },
            { b: "下手", w: "上手" },
        );
    });

    it("保存時の metadata にある各手の消費時間を KIF の作成に渡す", async () => {
        exportGameRecordKif.mockResolvedValue("#KIF version=2.0");
        useLoaderData.mockReturnValue(
            game({ metadata: { roomSettings: {}, moveElapsedMs: [1_000, 2_000] } }),
        );

        render(<GameDetailPage />);

        await waitFor(() =>
            expect(exportGameRecordKif).toHaveBeenCalledWith(
                expect.objectContaining({ moveElapsedMs: [1_000, 2_000] }),
                { b: "下手", w: "上手" },
            ),
        );
    });

    it("KIF を作り終えるまでは、読み込めない kifuText をコピーさせない", async () => {
        let finish: (kif: string) => void = () => {};
        exportGameRecordKif.mockReturnValue(
            new Promise<string>((resolve) => {
                finish = resolve;
            }),
        );
        const writeText = vi.fn().mockResolvedValue(undefined);
        Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
        useLoaderData.mockReturnValue(game());

        render(<GameDetailPage />);
        const copy = screen.getByRole("button", { name: "KIF形式でコピー" });

        expect(copy).toHaveProperty("disabled", true);
        expect(screen.queryByText(game().kifuText)).toBeNull();
        finish("#KIF version=2.0\n手合割：角落ち");
        await waitFor(() => expect(copy).toHaveProperty("disabled", false));
        fireEvent.click(copy);
        expect(writeText).toHaveBeenCalledWith("#KIF version=2.0\n手合割：角落ち");
    });

    it("KIF を作れなければ保存された kifuText を出す", async () => {
        exportGameRecordKif.mockResolvedValue(null);
        useLoaderData.mockReturnValue(game());

        render(<GameDetailPage />);

        await waitFor(() => expect(kifText()).toBe(game().kifuText));
    });

    it("対局ルーム以外の棋譜は保存された kifuText をそのまま出す", () => {
        const imported = game({ source: "import", kifuText: "#KIF version=2.0\n手合割：平手" });
        useLoaderData.mockReturnValue(imported);

        render(<GameDetailPage />);

        expect(kifText()).toBe(imported.kifuText);
        expect(exportGameRecordKif).not.toHaveBeenCalled();
    });
});
