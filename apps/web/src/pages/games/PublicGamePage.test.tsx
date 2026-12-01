import type { GameRecordDetail } from "@shogi/api-contract";
import { describe, expect, test, vi } from "vitest";
import { publicGameStudySource, resolveMoves } from "./PublicGamePage";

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

describe("resolveMoves", () => {
    test("既存 moves があればそのまま返す", () => {
        const moves = ["7g7f", "3c3d"];
        expect(resolveMoves(makeGame({ moves }))).toBe(moves);
    });

    test("source が csa_relay 以外なら moves (空配列) を返す", () => {
        expect(resolveMoves(makeGame({ source: "online_room", moves: [] }))).toEqual([]);
    });

    test("csa_relay でも kifuText が空なら moves を返す", () => {
        const game = makeGame({ source: "csa_relay", kifuText: "" });
        expect(resolveMoves(game)).toEqual([]);
    });

    test("csa_relay + 通常手で USI moves に変換", () => {
        const csa = `V2.2\nN+Sente\nN-Gote\nPI\n+\n+7776FU\n-3334FU`;
        const moves = resolveMoves(makeGame({ source: "csa_relay", kifuText: csa }));
        expect(moves).toEqual(["7g7f", "3c3d"]);
    });

    test("csa_relay + 駒打ちを USI drop 形式に変換", () => {
        const csa = `V2.2\nPI\n+\n+0055FU`;
        const moves = resolveMoves(makeGame({ source: "csa_relay", kifuText: csa }));
        expect(moves).toContain("P*5e");
    });

    test("不正な kifuText でも例外が漏れずフォールバックで [] を返す", () => {
        const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
        // `parseCsaMoves` の throw 経路は app-core 側 test でカバー済。ここでは
        // `resolveMoves` が parse 失敗・無効入力で空配列フォールバックする挙動のみ確認する。
        const moves = resolveMoves(makeGame({ source: "csa_relay", kifuText: "garbage" }));
        expect(moves).toEqual([]);
        errorSpy.mockRestore();
    });
});
