import { ShogiMatchProvider } from "@shogi/ui/components/shogi-match/ShogiMatchContext";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

const game = {
    source: "online_room",
    status: "finished",
    moves: ["7g7f"],
    initialSfen: "startpos",
    participants: [
        { seat: "b", displayNameSnapshot: "先手太郎" },
        { seat: "w", displayNameSnapshot: "後手花子" },
    ],
    startedAt: "2025-02-03T04:05:06Z",
    finishedAt: "2025-02-03T05:06:07Z",
    result: { winner: "b", reason: "resign" },
};
const loadGame = vi.fn((): typeof game & { kifuText?: string } => game);
const isMobile = vi.fn(() => true);

vi.mock("@tanstack/react-router", () => ({
    getRouteApi: () => ({ useLoaderData: loadGame }),
    useLocation: () => "public-game-entry",
}));
vi.mock("@shogi/ui/components/shogi-match/contexts/NavigationContext", () => ({
    useNavigation: () => ({ handleCopyKif: () => "先手：先手太郎" }),
}));
vi.mock("@shogi/ui", () => ({
    useIsMobile: () => isMobile(),
    ShogiMatch: ({
        mobileHeaderContent,
        mobileReviewActions,
        reviewLeftContent,
    }: {
        mobileHeaderContent?: ReactNode;
        mobileReviewActions?: ReactNode;
        reviewLeftContent?: ReactNode;
    }) =>
        isMobile() ? (
            <>
                {mobileHeaderContent}
                {mobileReviewActions}
            </>
        ) : (
            reviewLeftContent
        ),
}));
vi.mock("../../components/HeaderNav", () => ({ HeaderNav: () => null }));
vi.mock("../../components/PageHeader", () => ({ PageHeader: () => null }));
vi.mock("../../components/OpenStudyButton", () => ({
    OpenStudyButton: () => <button type="button">研究ノートで開く</button>,
}));
vi.mock("../../platform/wasm-engine-client", () => ({
    createWebEngineOptions: () => [
        { id: "wasm", label: "内蔵", createClient: vi.fn(), kind: "internal", maxThreads: 8 },
    ],
}));

const { default: PublicGamePage } = await import("./PublicGamePage");

it("スマホの棋譜に対局者名を表示し、対局情報で勝者と日時を確認できる", async () => {
    const withReview = (ready: boolean) => (
        <ShogiMatchProvider config={{ reviewReady: ready }}>
            <PublicGamePage />
        </ShogiMatchProvider>
    );
    const page = render(withReview(false));
    expect(screen.getByText("先手太郎 vs 後手花子")).toBeTruthy();
    expect(screen.getByRole("button", { name: "研究ノートで開く" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "対局情報" }));
    const sheet = within(await screen.findByRole("dialog", { name: "対局情報" }));
    expect(sheet.getByText("先手太郎 勝ち (投了)")).toBeTruthy();
    expect(sheet.getByText(/開始:.*2025/)).toBeTruthy();
    expect(sheet.getByText(/終了:.*2025/)).toBeTruthy();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    try {
        const copy = sheet.getByRole("button", { name: "KIF形式でコピー" }) as HTMLButtonElement;
        expect(copy.disabled).toBe(true);
        fireEvent.click(copy);
        expect(writeText).not.toHaveBeenCalled();
        page.rerender(withReview(true));
        fireEvent.click(sheet.getByRole("button", { name: "KIF形式でコピー" }));
        expect(await sheet.findByText("コピーしました")).toBeTruthy();
        expect(writeText).toHaveBeenCalledWith("先手：先手太郎");
    } finally {
        writeText.mockRestore();
    }
    expect(sheet.queryByRole("button", { name: "研究ノートで開く" })).toBeNull();
});

it.each([
    ["garbage", false],
    ["V2.2\nPI22KA\n-\n%TIME_UP", true],
] as const)(
    "0手のCSAをコピーできるのは開始局面が確定した場合だけ (%s)",
    async (kifuText, available) => {
        loadGame.mockReturnValue({ ...game, source: "csa_relay", moves: [], kifuText });
        try {
            render(<PublicGamePage />);
            fireEvent.click(screen.getByRole("button", { name: "対局情報" }));
            const sheet = within(await screen.findByRole("dialog", { name: "対局情報" }));
            expect(Boolean(sheet.queryByRole("button", { name: "KIF形式でコピー" }))).toBe(
                available,
            );
        } finally {
            loadGame.mockReturnValue(game);
        }
    },
);

it.each([
    [[], "V2.2\nPI22KA\n-\n%TIME_UP", true],
    [[], "garbage", false],
    [["7g7f"], "", false],
] as const)(
    "PCの対局情報には有効な0手棋譜のコピーだけを表示する (%j, %s)",
    (moves, kifuText, available) => {
        isMobile.mockReturnValue(false);
        loadGame.mockReturnValue({ ...game, source: "csa_relay", moves: [...moves], kifuText });
        try {
            render(<PublicGamePage />);
            expect(Boolean(screen.queryByRole("button", { name: "KIF形式でコピー" }))).toBe(
                available,
            );
        } finally {
            isMobile.mockReturnValue(true);
            loadGame.mockReturnValue(game);
        }
    },
);
