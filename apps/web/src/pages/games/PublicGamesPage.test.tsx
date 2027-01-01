import type { GameRecordSummary } from "@shogi/api-contract";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";

const useLoaderData = vi.fn();
const invalidate = vi.fn();
vi.mock("@tanstack/react-router", () => ({
    useLocation: (options?: { select: (location: unknown) => unknown }) => {
        const location = {
            pathname: "/public/games",
            state: { __TSR_key: undefined, __TSR_index: 0 },
        };
        return options ? options.select(location) : location;
    },
    getRouteApi: () => ({ useLoaderData }),
    useRouter: () => ({ invalidate }),
    Link: ({ children }: { children: ReactNode }) => <a href="/public/games/test">{children}</a>,
}));
vi.mock("../../components/HeaderNav", () => ({ HeaderNav: () => null }));
vi.mock("../../components/PageHeader", () => ({ PageHeader: () => null }));

const { default: PublicGamesPage } = await import("./PublicGamesPage");

function game(id: string): GameRecordSummary {
    return {
        id,
        publicId: id,
        source: "online_room",
        roomId: null,
        visibility: "public",
        status: "finished",
        result: null,
        createdAt: "2026-07-01T00:00:00Z",
        finishedAt: null,
        participants: [{ seat: "b", userId: null, displayNameSnapshot: id }],
    };
}

afterEach(() => vi.restoreAllMocks());

it.each([
    ["通信が途切れた", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["サーバーがエラーを返した", () => Promise.resolve(new Response(null, { status: 503 }))],
] as const)("%s場合は同じカーソルで再試行して棋譜を追加できる", async (_, firstRequest) => {
    useLoaderData.mockReturnValue({ games: [game("先の棋譜")], nextCursor: "page/2" });
    const fetch = vi
        .spyOn(globalThis, "fetch")
        .mockImplementationOnce(firstRequest)
        .mockResolvedValueOnce(Response.json({ games: [game("次の棋譜")], nextCursor: null }));

    render(<PublicGamesPage />);
    const more = screen.getByRole("button", { name: "もっと見る" });
    fireEvent.click(more);
    await screen.findByRole("alert");
    expect(screen.getByRole("link", { name: /先の棋譜/ })).toBeTruthy();
    fireEvent.click(more);
    await screen.findByRole("link", { name: /次の棋譜/ });
    expect(screen.getAllByRole("link")).toHaveLength(2);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "もっと見る" }).getAttribute("aria-disabled")).toBe(
        "true",
    );
    expect(fetch.mock.calls).toEqual([
        [
            "/api/public/games?cursor=page%2F2",
            { credentials: "same-origin", signal: expect.any(AbortSignal) },
        ],
        [
            "/api/public/games?cursor=page%2F2",
            { credentials: "same-origin", signal: expect.any(AbortSignal) },
        ],
    ]);
});

it("最初の一覧を読めなかったら、画面を残して欄の中の再試行で読み直す", async () => {
    useLoaderData.mockReturnValue({ games: [], nextCursor: null, failed: true });
    invalidate.mockResolvedValue(undefined);
    render(<PublicGamesPage />);
    expect(screen.getByRole("alert").textContent).toContain("公開棋譜");
    fireEvent.click(screen.getByRole("button", { name: "再試行" }));
    expect(invalidate).toHaveBeenCalledTimes(1);
    await screen.findByRole("alert");
});
