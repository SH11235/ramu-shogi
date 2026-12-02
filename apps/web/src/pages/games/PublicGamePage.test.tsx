import type { GameRecordDetail } from "@shogi/api-contract";
import { describe, expect, test, vi } from "vitest";
import { publicGameStudySource, resolvePublicReview } from "./PublicGamePage";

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

describe("公開棋譜を研究ノートに引き継ぐ", () => {
    test("CSA配信の棋譜は元の開始局面・消費時間を含む本文と無勝負の結果を渡す", () => {
        const game = makeGame({
            source: "csa_relay",
            kifuText: "V2.2\nPI22KA\n-\n-3334FU\nT2\n%CHUDAN",
            metadata: { resultKind: "no_contest" },
            result: { winner: null, reason: "中断" },
        });
        expect(publicGameStudySource(game, ["3c3d"])).toMatchObject({
            kind: "csa",
            csa: game.kifuText,
            meta: { result: "無勝負", termination: "中断" },
        });
        expect(
            publicGameStudySource(
                {
                    ...game,
                    metadata: null,
                    result: { winner: null, reason: "no_contest" },
                },
                ["3c3d"],
            ),
        ).toMatchObject({ meta: { result: "無勝負" } });
    });

    test("対局者を座席に合わせて保存し、対局日時・結果・各手の消費時間を渡す", () => {
        const game = makeGame({
            moves: ["7g7f", "3c3d", "2g2f"],
            participants: [
                { seat: "w", userId: null, displayNameSnapshot: "後手の棋士" },
                { seat: "b", userId: null, displayNameSnapshot: "先手の棋士" },
            ],
            startedAt: "2026-01-01T15:00:00Z",
            result: { winner: "b", reason: "resign" },
            metadata: { moveElapsedMs: [1000, 2000, 1000] },
        });

        expect(publicGameStudySource(game, game.moves)).toEqual({
            kind: "moves",
            title: "先手の棋士 対 後手の棋士",
            meta: {
                blackName: "先手の棋士",
                whiteName: "後手の棋士",
                playedAt: game.startedAt,
                result: "WIN_BLACK",
                termination: "投了",
                kifEndingNodeId: expect.any(String),
                kifEndingText: "   4 投了\nまで3手で先手の勝ち",
            },
            startSfen: game.initialSfen,
            moves: game.moves,
            annotations: [{ elapsedMs: 1000 }, { elapsedMs: 2000 }, { elapsedMs: 1000 }],
            sourceKind: "online_room",
        });
        expect(
            publicGameStudySource({ ...game, metadata: { moveElapsedMs: [1000] } }, game.moves),
        ).toMatchObject({ kind: "moves", annotations: undefined });
    });
});

describe("公開棋譜の開始局面と指し手", () => {
    test("保存された各手の消費時間を公開棋譜の盤とKIFへ渡す", () => {
        const game = makeGame({
            source: "online_room",
            moves: ["7g7f", "3c3d", "2g2f", "8c8d"],
            metadata: { moveElapsedMs: [1030, 203, 210, 1737] },
        });

        expect(resolvePublicReview(game).moveData).toEqual([
            { elapsedMs: 1030 },
            { elapsedMs: 203 },
            { elapsedMs: 210 },
            { elapsedMs: 1737 },
        ]);
        expect(resolvePublicReview({ ...game, metadata: {} }).moveData).toBeUndefined();
    });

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

    test("0手の公開CSAは明示された局面を使い、未知の本文を平手の終局にしない", () => {
        const withText = (kifuText: string) =>
            resolvePublicReview(
                makeGame({
                    source: "csa_relay",
                    kifuText,
                    result: { winner: "b", reason: "timeout" },
                }),
            );
        expect(withText("")).toMatchObject({ moves: [], invalidCsa: true });
        expect(withText("garbage")).toMatchObject({ moves: [], invalidCsa: true });
        expect(withText("V2.2\nPI22KA\n-\n%TIME_UP")).not.toHaveProperty("invalidCsa");
        expect(withText("V2.2\nPI22KA\n-\n%TIME_UP").sfen.split(" ")[1]).toBe("w");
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
