import { STUDY_HIRATE_SFEN, sha256Hex, utf8Encode } from "@shogi/app-core";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NewStudyFromGamePage from "./NewStudyFromGamePage";

let search: { from?: "games" | "book" } = {};
const navigate = vi.fn();
const fetchRshogiGame = vi.fn();
const openStudyFromRshogiGame = vi.fn();
const openStudyFromGameRecord = vi.fn();
const createStudyFromKifuSource = vi.fn();

vi.mock("@tanstack/react-router", () => ({
    getRouteApi: () => ({ useSearch: () => search }),
    useNavigate: () => navigate,
}));
vi.mock("@shogi/match-client", () => ({
    fetchRshogiGame: (...args: unknown[]) => fetchRshogiGame(...args),
}));
vi.mock("@shogi/ui/components/rshogi-csa-game-browser", () => ({
    RshogiCsaGameBrowser: ({
        onSelectGame,
        onSelectLiveGame,
    }: {
        onSelectGame: (id: string) => void;
        onSelectLiveGame?: unknown;
    }) => (
        <div>
            {onSelectLiveGame !== undefined && <p>進行中の対局</p>}
            <button type="button" onClick={() => onSelectGame("wdoor-1")}>
                RAMU vs Panda
            </button>
        </div>
    ),
}));
vi.mock("../../lib/studyEntry", () => ({
    canOpenGameRecordAsStudy: () => true,
    openStudyFromRshogiGame: (...args: unknown[]) => openStudyFromRshogiGame(...args),
    openStudyFromGameRecord: (...args: unknown[]) => openStudyFromGameRecord(...args),
    createStudyFromKifuSource: (...args: unknown[]) => createStudyFromKifuSource(...args),
}));
const track = vi.fn();
vi.mock("@shogi/ui/providers/UsageContext", () => ({ useUsageTracker: () => track }));
vi.mock("@shogi/ui/components/study-workspace/studyEntry", () => ({
    isStudyKifuRejection: (failure: unknown) =>
        failure instanceof Error && failure.message === "上限を超えています",
}));
vi.mock("../../hooks/useAuthSession", () => ({
    useAuthSession: () => ({ session: null, isLoadingSession: false, sessionError: null }),
}));
vi.mock("../../components/HeaderNav", () => ({ HeaderNav: () => null }));
vi.mock("../../components/PageHeader", () => ({ PageHeader: () => null }));
vi.mock("../../components/AuthRequiredCard", () => ({
    AuthRequiredCard: ({ title, nextPath }: { title: string; nextPath: string }) => (
        <section aria-label="ログインが必要">
            <p>{title}</p>
            <p>{nextPath}</p>
        </section>
    ),
}));

/** 平手の 1 局面に 1 手だけの、署名の合った定跡の JSON。 */
const signedBookSlice = (): string => {
    const zero = "0".repeat(64);
    const key = STUDY_HIRATE_SFEN.split(" ").slice(0, 3).join(" ");
    const text = JSON.stringify({
        content_sha256: zero,
        format: "rshogi-book-slice",
        version: 1,
        header: {
            master: { name: "book-v1" },
            start_sfen: STUDY_HIRATE_SFEN,
            root_moves: [],
            root_key: key,
        },
        positions: {
            [key]: { moves: { "2g2f": { origin: "tree", line_rank: 0, value_black: null } } },
        },
        errors: [],
    });
    return text.replace(zero, sha256Hex(utf8Encode(text)));
};

const jsonResponse = (status: number, body: unknown): Response =>
    ({ status, ok: status >= 200 && status < 300, json: async () => body }) as Response;

describe("NewStudyFromGamePage", () => {
    beforeEach(() => {
        search = {};
        navigate.mockResolvedValue(undefined);
    });
    afterEach(() => {
        cleanup();
        vi.restoreAllMocks();
        navigate.mockReset();
        fetchRshogiGame.mockReset();
        openStudyFromRshogiGame.mockReset();
        openStudyFromGameRecord.mockReset();
        createStudyFromKifuSource.mockReset();
        track.mockReset();
    });

    it("観戦の棋譜は、選ぶと棋譜を読んでそのまま研究ノートで開く（進行中の対局は出さない）", async () => {
        const game = { meta: { gameId: "wdoor-1" }, csa: "V2" };
        fetchRshogiGame.mockResolvedValue(game);
        openStudyFromRshogiGame.mockResolvedValue({ studyId: "study-1" });
        render(<NewStudyFromGamePage />);

        expect(screen.queryByText("進行中の対局")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "RAMU vs Panda" }));

        await waitFor(() =>
            expect(navigate).toHaveBeenCalledWith({
                to: "/studies/$studyId",
                params: { studyId: "study-1" },
            }),
        );
        expect(fetchRshogiGame.mock.calls[0][0]).toBe("wdoor-1");
        expect(openStudyFromRshogiGame).toHaveBeenCalledWith(game);
    });

    it("マイ棋譜は、選ぶと対局の詳細を読んでそのまま研究ノートで開く", async () => {
        search = { from: "games" };
        const detail = { id: "g-1", moves: ["7g7f"], initialSfen: "startpos" };
        vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
            String(input) === "/api/games"
                ? jsonResponse(200, {
                      games: [
                          {
                              id: "g-1",
                              visibility: "private",
                              source: "online_room",
                              participants: [
                                  { seat: "sente", displayNameSnapshot: "あなた" },
                                  { seat: "gote", displayNameSnapshot: "相手" },
                              ],
                              result: null,
                              finishedAt: null,
                              createdAt: "2026-10-01T00:00:00Z",
                          },
                      ],
                      nextCursor: null,
                  })
                : jsonResponse(200, { game: detail }),
        );
        openStudyFromGameRecord.mockResolvedValue({ studyId: "study-2" });
        render(<NewStudyFromGamePage />);

        fireEvent.click(
            await screen.findByRole("button", { name: "あなた 対 相手を研究ノートで開く" }),
        );

        await waitFor(() =>
            expect(navigate).toHaveBeenCalledWith({
                to: "/studies/$studyId",
                params: { studyId: "study-2" },
            }),
        );
        expect(openStudyFromGameRecord).toHaveBeenCalledWith(detail);
    });

    it("マイ棋譜の続きを読めなかったときは、表示済みの対局を残して押し直せるようにする", async () => {
        search = { from: "games" };
        const summary = {
            id: "g-1",
            visibility: "private",
            source: "online_room",
            participants: [
                { seat: "sente", displayNameSnapshot: "あなた" },
                { seat: "gote", displayNameSnapshot: "相手" },
            ],
            result: null,
            finishedAt: null,
            createdAt: "2026-10-01T00:00:00Z",
        };
        vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
            String(input) === "/api/games"
                ? jsonResponse(200, { games: [summary], nextCursor: "c-2" })
                : jsonResponse(500, {}),
        );
        render(<NewStudyFromGamePage />);

        fireEvent.click(await screen.findByRole("button", { name: "もっと見る" }));

        expect((await screen.findByRole("alert")).textContent).toContain(
            "続きを読み込めませんでした",
        );
        expect(
            screen.getByRole("button", { name: "あなた 対 相手を研究ノートで開く" }),
        ).toBeTruthy();
        expect(screen.getByRole("button", { name: "もっと見る" })).toBeTruthy();
    });

    it("マイ棋譜は、ログインしていなければログインを案内し、戻り先をこの画面にする", async () => {
        search = { from: "games" };
        vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(401, {}));
        render(<NewStudyFromGamePage />);

        const card = await screen.findByRole("region", { name: "ログインが必要" });
        expect(card.textContent).toContain("/studies/new?from=games");
    });

    it("タブを切り替えると、URL に選んだ棋譜の種類を残す", () => {
        vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(401, {}));
        render(<NewStudyFromGamePage />);

        fireEvent.click(screen.getByRole("tab", { name: "マイ棋譜" }));
        expect(navigate).toHaveBeenCalledWith({
            to: "/studies/new",
            search: { from: "games" },
            replace: true,
        });
    });

    it("定跡は、選んだ定跡のファイルをそのまま研究ノートで開く", async () => {
        search = { from: "book" };
        createStudyFromKifuSource.mockResolvedValue({ studyId: "study-3" });
        render(<NewStudyFromGamePage />);

        expect(screen.getByRole("tab", { name: "定跡" }).getAttribute("aria-selected")).toBe(
            "true",
        );
        expect(screen.getByRole("heading", { name: "研究ノートで開く定跡を選ぶ" })).toBeTruthy();
        fireEvent.change(screen.getByLabelText("定跡のファイルを選ぶ", { selector: "input" }), {
            target: { files: [new File([signedBookSlice()], "序盤.json")] },
        });

        await waitFor(() =>
            expect(navigate).toHaveBeenCalledWith({
                to: "/studies/$studyId",
                params: { studyId: "study-3" },
            }),
        );
        expect(createStudyFromKifuSource.mock.calls[0][0]).toMatchObject({
            kind: "book",
            title: "序盤",
        });
    });

    it("定跡として読めないファイルは、研究ノートを作らずに理由を出す", async () => {
        search = { from: "book" };
        render(<NewStudyFromGamePage />);

        fireEvent.change(screen.getByLabelText("定跡のファイルを選ぶ", { selector: "input" }), {
            target: { files: [new File(["not a book"], "book.json")] },
        });

        await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
        expect(createStudyFromKifuSource).not.toHaveBeenCalled();
    });

    it("定跡のタブを選ぶと、URL に定跡を残す", () => {
        render(<NewStudyFromGamePage />);

        fireEvent.click(screen.getByRole("tab", { name: "定跡" }));
        expect(navigate).toHaveBeenCalledWith({
            to: "/studies/new",
            search: { from: "book" },
            replace: true,
        });
    });

    it("定跡の中身を断られたら、理由を出して読み込みの失敗に数える", async () => {
        search = { from: "book" };
        createStudyFromKifuSource.mockRejectedValue(new Error("上限を超えています"));
        render(<NewStudyFromGamePage />);

        fireEvent.change(screen.getByLabelText("定跡のファイルを選ぶ", { selector: "input" }), {
            target: { files: [new File([signedBookSlice()], "序盤.json")] },
        });

        expect((await screen.findByRole("alert")).textContent).toContain("上限を超えています");
        expect(track).toHaveBeenCalledWith("failure", { kind: "kifu_load" });
        expect(navigate).not.toHaveBeenCalled();
    });

    it("End で最後のタブ (定跡) へ、その先の右矢印で最初のタブへ移る", () => {
        render(<NewStudyFromGamePage />);

        fireEvent.keyDown(screen.getByRole("tab", { name: "観戦の棋譜" }), { key: "End" });
        expect(navigate).toHaveBeenLastCalledWith({
            to: "/studies/new",
            search: { from: "book" },
            replace: true,
        });
        search = { from: "book" };
        cleanup();
        render(<NewStudyFromGamePage />);
        fireEvent.keyDown(screen.getByRole("tab", { name: "定跡" }), { key: "ArrowRight" });
        expect(navigate).toHaveBeenLastCalledWith({
            to: "/studies/new",
            search: {},
            replace: true,
        });
    });
});
