import type { GameRecordDetail } from "@shogi/api-contract";
import { describe, expect, test, vi } from "vitest";
import { resolvePublicReview } from "./PublicGamePage";

function makeGame(overrides: Partial<GameRecordDetail> = {}): GameRecordDetail {
    return {
        id: "test-id",
        roomId: null,
        source: "online_room",
        visibility: "public",
        publicId: null,
        status: "finished",
        result: null,
        participants: [],
        createdAt: "2026-01-01T00:00:00Z",
        finishedAt: null,
        initialSfen: "startpos",
        metadata: null,
        moves: [],
        kifuText: "",
        startedAt: null,
        ...overrides,
    };
}

describe("公開棋譜の開始局面と指し手", () => {
    test("既存 moves があればそのまま返す", () => {
        const moves = ["7g7f", "3c3d"];
        expect(resolvePublicReview(makeGame({ moves })).moves).toBe(moves);
    });

    test("source が csa_relay 以外なら moves (空配列) を返す", () => {
        expect(resolvePublicReview(makeGame({ source: "online_room", moves: [] })).moves).toEqual(
            [],
        );
    });

    test("csa_relay でも kifuText が空なら moves を返す", () => {
        const game = makeGame({ source: "csa_relay", kifuText: "" });
        expect(resolvePublicReview(game).moves).toEqual([]);
    });

    test("csa_relay + 通常手で USI moves に変換", () => {
        const csa = `V2.2\nN+Sente\nN-Gote\nPI\n+\n+7776FU\n-3334FU`;
        const { moves } = resolvePublicReview(makeGame({ source: "csa_relay", kifuText: csa }));
        expect(moves).toEqual(["7g7f", "3c3d"]);
    });

    test("csa_relay + 駒打ちを USI drop 形式に変換", () => {
        const csa = `V2.2\nPI\n+\n+0055FU`;
        const { moves } = resolvePublicReview(makeGame({ source: "csa_relay", kifuText: csa }));
        expect(moves).toContain("P*5e");
    });

    test("不正な kifuText でも例外が漏れずフォールバックで [] を返す", () => {
        const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
        const { moves } = resolvePublicReview(
            makeGame({ source: "csa_relay", kifuText: "garbage" }),
        );
        expect(moves).toEqual([]);
        errorSpy.mockRestore();
    });

    test("元のCSAから角落ちの後手番と初手の消費時間を復元する", () => {
        const review = resolvePublicReview(
            makeGame({
                source: "csa_relay",
                kifuText: "V2.2\nPI22KA\n-\n-3334FU\nT9\n%CHUDAN",
            }),
        );
        expect(review.sfen.split(" ").slice(0, 2)).toEqual([
            "lnsgkgsnl/1r7/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL",
            "w",
        ]);
        expect(review.moves).toEqual(["3c3d"]);
        expect(review).toMatchObject({ moveData: [{ elapsedMs: 9000 }] });
    });
});
