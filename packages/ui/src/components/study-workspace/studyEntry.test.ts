import {
    STUDY_HIRATE_SFEN,
    STUDY_LIMITS,
    type StudyDocument,
    sha256Hex,
    utf8Encode,
} from "@shogi/app-core";
import { describe, expect, it, vi } from "vitest";
import {
    createStudyFromKifuSource,
    isStudyKifuRejection,
    openStudyFromRshogiGame,
    type StudyImportDeps,
    takeStudyImportNotice,
} from "./studyEntry";
import { parseKifuTextForStudy } from "./studyImport";

const setupImport = () => {
    const createStudy = vi.fn(async (_doc: StudyDocument) => {});
    const replayMovesStrict = vi.fn(
        async (_sfen: string, moves: string[]): Promise<{ applied: string[]; error?: string }> => ({
            applied: moves,
        }),
    );
    const deps: StudyImportDeps = {
        replayMovesStrict,
        sync: { createStudy, findLocalByOrigin: async () => null, getSession: () => null },
    };
    return { createStudy, replayMovesStrict, deps };
};

const goldMoves = (count: number): string[] => {
    const cycle = ["７八金(69)", "３二金(41)", "６九金(78)", "４一金(32)"];
    return Array.from({ length: count }, (_, i) => `${i + 3} ${cycle[i % cycle.length]}`);
};

const variationKif = (mainLength: number, variationLength: number): string =>
    [
        "1 ７六歩(77)",
        "2 ３四歩(33)",
        ...goldMoves(mainLength - 2),
        "",
        "変化：1手",
        "1 ２六歩(27)",
        "2 ３四歩(33)",
        ...goldMoves(variationLength - 2),
    ].join("\n");

describe("変化つき KIF から研究ノートを作る", () => {
    it("本譜とすべての変化の指し手・評価値・コメントを保存する", async () => {
        const { createStudy, replayMovesStrict, deps } = setupImport();
        const source = parseKifuTextForStudy(
            [
                "表題：角換わり",
                "1 ７六歩(77)",
                "**評価値=10",
                "*本譜",
                "2 ３四歩(33)",
                "**評価値=-20",
                "",
                "変化：2手",
                "2 ８四歩(83)",
                "**評価値=30",
                "*別の応手",
                "3 ２六歩(27)",
                "**評価値=40",
                "",
                "変化：3手",
                "3 ６六歩(67)",
                "**評価値=-50",
                "*入れ子",
            ].join("\n"),
        );

        await createStudyFromKifuSource(source, deps);

        expect(createStudy).toHaveBeenCalledOnce();
        const [doc] = createStudy.mock.calls[0];
        expect(doc.title).toBe("角換わり");
        const { nodes, rootId } = doc.tree;
        expect(Object.keys(nodes)).toHaveLength(6);
        const children = (id: string) => nodes[id].children;
        const [first] = children(rootId);
        const [main, alternate] = children(first);
        const [continuation, nested] = children(alternate);
        expect(
            [first, main, alternate, continuation, nested].map((id) => nodes[id].usiMove),
        ).toEqual(["7g7f", "3c3d", "8c8d", "2g2f", "6g6f"]);
        expect(
            [first, main, alternate, continuation, nested].map((id) => nodes[id].source?.score),
        ).toEqual([10, -20, 30, 40, -50].map((value) => ({ kind: "cp", value })));
        expect([nodes[first].comment, nodes[alternate].comment, nodes[nested].comment]).toEqual([
            "本譜",
            "別の応手",
            "入れ子",
        ]);
        expect(replayMovesStrict.mock.calls.map(([, moves]) => moves)).toEqual([
            ["7g7f", "3c3d"],
            ["7g7f", "8c8d", "2g2f"],
            ["7g7f", "8c8d", "6g6f"],
        ]);
    });

    it("開始局面を含めて 2,000 局面を保存できる", async () => {
        const { createStudy, deps } = setupImport();
        const source = parseKifuTextForStudy(variationKif(1000, STUDY_LIMITS.nodesPerStudy - 1001));
        await createStudyFromKifuSource(source, deps);
        expect(Object.keys(createStudy.mock.calls[0][0].tree.nodes)).toHaveLength(
            STUDY_LIMITS.nodesPerStudy,
        );
    });

    it("変化を含む局面数が上限を超えると保存しない", async () => {
        const { createStudy, replayMovesStrict, deps } = setupImport();
        const source = parseKifuTextForStudy(variationKif(1001, 1000));
        await expect(createStudyFromKifuSource(source, deps)).rejects.toThrow(
            "この棋譜は局面が多すぎます（研究ノートにできるのは 2,000 局面までです）。",
        );
        expect(replayMovesStrict).not.toHaveBeenCalled();
        expect(createStudy).not.toHaveBeenCalled();
    });

    it("変化の手順長は開始局面から数え、上限を超えると保存しない", async () => {
        const { createStudy, deps } = setupImport();
        const source = parseKifuTextForStudy(
            [
                "1 ７六歩(77)",
                "2 ３四歩(33)",
                "",
                "変化：2手",
                "2 ８四歩(83)",
                ...goldMoves(STUDY_LIMITS.lineLength - 1),
            ].join("\n"),
        );
        await expect(createStudyFromKifuSource(source, deps)).rejects.toThrow(
            "この棋譜は長すぎます（研究ノートにできるのは 1,024 手までです）。",
        );
        expect(createStudy).not.toHaveBeenCalled();
    });
});

it("定跡 JSON を研究ノートとして保存し、指せない手の件数を一度知らせる", async () => {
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
        errors: [{}],
    });
    const digest = sha256Hex(utf8Encode(text));
    const signed = text.replace(zero, digest);
    expect(parseKifuTextForStudy(signed)).toMatchObject({ kind: "book", title: "定跡 book-v1" });
    const { deps, createStudy } = setupImport();
    const result = await createStudyFromKifuSource(
        parseKifuTextForStudy(utf8Encode(signed).buffer, "序盤.txt"),
        deps,
    );
    const doc = createStudy.mock.calls[0][0];
    expect(doc).toMatchObject({
        title: "序盤",
        origin: { kind: "paste", ref: null },
        meta: { bookSlice: digest, bookSliceMaster: "book-v1" },
    });
    expect(Object.values(doc.tree.nodes).find((n) => n.usiMove === "2g2f")?.source?.kind).toBe(
        "book",
    );
    expect(takeStudyImportNotice(result.studyId)).toBe(
        "定跡の切り出しを作るときに除いた指せない手が 1 件あります",
    );
    expect(takeStudyImportNotice(result.studyId)).toBeNull();
});

it("rshogi の棋譜を読めなければ、読めない理由を表示言語の文で断る", async () => {
    const { createStudy, deps } = setupImport();
    const game = {
        meta: { gameId: "broken", senteName: "alice", goteName: "bob" },
        csa: "PI\n+\n+7776FU\n-3334FU\n+7771FU",
    };

    await expect(openStudyFromRshogiGame(game, deps)).rejects.toThrow(
        "CSA の解析に失敗しました: 5 行目の指し手を適用できません: +7771FU（移動元に駒がありません）",
    );
    expect(createStudy).not.toHaveBeenCalled();
});

describe("指せない手を含む棋譜", () => {
    const rejectSecondMove = (deps: StudyImportDeps) => {
        deps.replayMovesStrict = vi.fn(async (_sfen: string, moves: string[]) => ({
            applied: moves.slice(0, 1),
            error: "illegal",
        }));
    };

    it("何手目かと、その手を棋譜の表記で示す", async () => {
        const { createStudy, deps } = setupImport();
        rejectSecondMove(deps);
        const source = parseKifuTextForStudy("1 ７六歩(77)\n2 ９九玉(11)");

        await expect(createStudyFromKifuSource(source, deps)).rejects.toThrow(
            "2 手目（☖9九香不成(11)）は指せない手です。棋譜を確かめてください。",
        );
        expect(createStudy).not.toHaveBeenCalled();
    });

    it("移動元に駒が無い手も、内部の記法を出さずに示す", async () => {
        const { deps } = setupImport();
        rejectSecondMove(deps);
        const source = parseKifuTextForStudy("startpos moves 7g7f 5e5d");

        await expect(createStudyFromKifuSource(source, deps)).rejects.toThrow(
            "2 手目（☖5四(55)）は指せない手です。棋譜を確かめてください。",
        );
    });
});

it.each([
    ["5e5d", "定跡に指せない手があります: ☗5四(55)"],
    ["7g7f?", "定跡の手の形式が正しくありません"],
])("定跡 JSON の手 %s は、棋譜の表記か形式の誤りとして示す", (move, message) => {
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
            [key]: { moves: { [move]: { origin: "tree", line_rank: 0, value_black: null } } },
        },
        errors: [],
    });
    const signed = text.replace(zero, sha256Hex(utf8Encode(text)));
    expect(() => parseKifuTextForStudy(signed)).toThrow(message);
});

describe("棋譜の中身を理由に断った失敗の見分け", () => {
    it("指せない手で断った失敗には印が付き、保存の失敗には付かない", async () => {
        const illegal = setupImport();
        illegal.replayMovesStrict.mockResolvedValue({ applied: [], error: "illegal" });
        const rejected = await createStudyFromKifuSource(
            parseKifuTextForStudy("1 ７六歩(77)"),
            illegal.deps,
        ).catch((error: unknown) => error);
        expect(isStudyKifuRejection(rejected)).toBe(true);

        const saving = setupImport();
        saving.createStudy.mockRejectedValue(new Error("QuotaExceededError"));
        const saveFailure = await createStudyFromKifuSource(
            parseKifuTextForStudy("1 ７六歩(77)"),
            saving.deps,
        ).catch((error: unknown) => error);
        expect(saveFailure).toBeInstanceOf(Error);
        expect(isStudyKifuRejection(saveFailure)).toBe(false);
    });

    it("手順を確かめる処理が動かなかった失敗には印を付けない", async () => {
        const { replayMovesStrict, deps } = setupImport();
        replayMovesStrict.mockRejectedValue(new Error("wasm unavailable"));
        const failure = await createStudyFromKifuSource(
            parseKifuTextForStudy("1 ７六歩(77)"),
            deps,
        ).catch((error: unknown) => error);
        expect(failure).toBeInstanceOf(Error);
        expect(isStudyKifuRejection(failure)).toBe(false);
    });

    it("連続対局の JSONL で、手順を確かめる処理が文字列で失敗しても印を付けない", async () => {
        const { replayMovesStrict, deps } = setupImport();
        replayMovesStrict.mockRejectedValue("wasm unavailable");
        const failure = await createStudyFromKifuSource(
            parseKifuTextForStudy(
                JSON.stringify({
                    type: "move",
                    game_id: 1,
                    ply: 1,
                    sfen_before: STUDY_HIRATE_SFEN,
                    move_usi: "7g7f",
                }),
                "selfplay.jsonl",
            ),
            deps,
        ).catch((error: unknown) => error);
        expect(failure).toBeInstanceOf(Error);
        expect(isStudyKifuRejection(failure)).toBe(false);
    });
});

it("連続対局の取り込みの保存に失敗し、作ったノートも消せないときは、失敗の理由を表示言語で示す", async () => {
    const START = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
    const line = (gameId: number) =>
        JSON.stringify({
            type: "move",
            game_id: gameId,
            ply: 1,
            sfen_before: START,
            move_usi: "7g7f",
        });
    const source = parseKifuTextForStudy([line(1), line(2)].join("\n"));
    const { createStudy, deps } = setupImport();
    createStudy.mockResolvedValueOnce(undefined).mockRejectedValueOnce(
        Object.assign(new Error("IndexedDB quota exceeded"), {
            studyIssue: { code: "storageQuotaExceeded" },
        }),
    );
    const sync = { ...deps.sync, deleteStudy: vi.fn(async () => Promise.reject(new Error("x"))) };
    await expect(createStudyFromKifuSource(source, { ...deps, sync })).rejects.toThrow(
        "ブラウザの保存容量が足りません",
    );
});
