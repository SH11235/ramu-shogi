import {
    addMove,
    applyMoveWithState,
    createInitialPositionState,
    createKifuTree,
    createStudyDocumentFromMoves,
    type KifuTree,
    type PositionService,
    parseStudySfen,
    STUDY_HIRATE_SFEN,
    setPositionServiceFactory,
} from "@shogi/app-core";
import { createTranslator, loadCatalog, setActiveTranslator } from "@shogi/i18n";
import { installSourceTranslatorForTests } from "@shogi/i18n/testing";
import {
    createMemoryStudyStore,
    createStudySync,
    type StudyApi,
    type StudySync,
} from "@shogi/study-client";
import type { PlayRecord } from "@shogi/ui/record/play";
import { openStudyFromViewerPosition, StudyCreationCancelledError } from "@shogi/ui/study/entry";
import { parseKifuTextForStudy } from "@shogi/ui/study/import";
import { describe, expect, it, vi } from "vitest";
import { readLocalGame, saveLocalGame } from "./localGames";
import {
    canOpenGameRecordAsStudy,
    createStudyFromDocument,
    createStudyFromKifuSource,
    createStudyFromKifuTree,
    findSavedHashImport,
    openOrCreateStudy,
    openStudyAtLastMove,
    openStudyFromGameRecord,
    openStudyFromLocalGame,
    openStudyFromRshogiGame,
    saveHashImport,
} from "./studyEntry";
import { studyHashImportDigest } from "./studyHashImport";
import * as studySync from "./studySync";

const offline = async () => ({ ok: false as const, status: 0, error: {} });

/** サーバーに届かない API（未ログイン・backend なしの想定）。`list` だけ差し替えられる。 */
const createApi = (list: StudyApi["list"] = offline): StudyApi => ({
    list: vi.fn(list),
    create: vi.fn(offline),
    get: vi.fn(offline),
    postOps: vi.fn(offline),
    delete: vi.fn(offline),
    limits: vi.fn(offline),
});

const createSync = (api: StudyApi): StudySync =>
    createStudySync({ store: createMemoryStudyStore(), api });

describe("ハッシュからの研究ノート保存", () => {
    it("書き込み前なら再試行でき、書き込み後なら元のIDと名前を返す", async () => {
        const api = createApi();
        const store = createMemoryStudyStore();
        const sync = createStudySync({ store, api });
        const reopenedSync = createStudySync({ store, api });
        const getSync = vi.spyOn(studySync, "getStudySync").mockReturnValue(sync);
        try {
            const digest = await studyHashImportDigest("#取り込みリンク");
            const doc = createStudyDocumentFromMoves({
                id: "prepared",
                title: "最初に保存した名前",
                origin: { kind: "paste", ref: null },
                startSfen: "startpos",
                moves: ["7g7f"],
            });
            await expect(saveHashImport(digest, null, doc, () => false)).rejects.toMatchObject({
                code: "cancelled",
            });
            getSync.mockReturnValue(reopenedSync);
            expect(await findSavedHashImport(digest, null)).toBeNull();
            const saved = await saveHashImport(digest, null, doc, () => true);
            getSync.mockReturnValue(sync);
            expect(await findSavedHashImport(digest, null)).toEqual(saved);
            expect(
                await saveHashImport(digest, null, { ...doc, title: "別の名前" }, () => true),
            ).toEqual(saved);
            expect(saved.title).toBe(doc.title);
            expect(await store.list()).toHaveLength(1);
        } finally {
            getSync.mockRestore();
            sync.dispose();
            reopenedSync.dispose();
        }
    });
});

const CSA = ["V2.2", "N+RAMU", "N-Panda", "PI", "+", "+7776FU,T4", "'** 45", "-3334FU,T7"].join(
    "\n",
);
const GAME = {
    meta: {
        gameId: "wdoor-20261009000001",
        senteName: "RAMU",
        goteName: "Panda",
        event: "f300",
        source: "wdoor",
    },
    csa: CSA,
};

describe("openOrCreateStudy", () => {
    it.each([
        [Date.UTC(2026, 10, 14, 19, 13, 34), "2026-11-14T19:13:34.000Z"],
        [undefined, undefined],
        [Number.MAX_VALUE, undefined],
    ] as const)(
        "観戦棋譜の有効な終了日時だけを研究ノートに保存する (%s)",
        async (endedAtMs, expected) => {
            const api = createApi();
            const sync = createSync(api);
            const game = {
                ...GAME,
                meta: { ...GAME.meta, startedAtMs: Date.UTC(2026, 10, 14, 19, 8, 26), endedAtMs },
            };
            const { studyId } = await openStudyFromRshogiGame(game, { sync, api });
            const stored = await sync.load(studyId);
            expect(stored?.doc.meta.playedAt).toBe("2026-11-14T19:08:26.000Z");
            expect(stored?.doc.meta.finishedAt).toBe(expected);
        },
    );

    it("観戦から開くときだけ、保存済みの表示位置を変えずに指し手に対応するノードを渡す", async () => {
        const api = createApi();
        const sync = createSync(api);
        const position = { sfen: "startpos", moves: ["7g7f"] };
        const first = await openStudyFromViewerPosition(GAME, position, { sync, api });
        const stored = await sync.load(first.studyId);
        if (!stored) throw new Error("ノートがありません");
        const { tree } = stored.doc;
        expect(first.viewerNodeId).toBe(tree.nodes[tree.rootId].children[0]);
        await sync.setViewState(first.studyId, { currentNodeId: tree.rootId });
        const existing = await openStudyFromViewerPosition(GAME, position, { sync, api });
        expect(existing).toEqual({ ...first, existing: true });
        expect((await sync.getViewState(first.studyId)).currentNodeId).toBe(tree.rootId);
        expect(await openStudyFromRshogiGame(GAME, { sync, api })).not.toHaveProperty(
            "viewerNodeId",
        );
    });
    it("同じ元棋譜のノートが無ければ作り、次からはそれを開く", async () => {
        const api = createApi();
        const sync = createSync(api);

        const first = await openStudyFromRshogiGame(GAME, { sync, api });
        expect(first.existing).toBe(false);
        const stored = await sync.load(first.studyId);
        expect(stored?.doc.origin).toEqual({ kind: "rshogi_csa", ref: "wdoor-20261009000001" });
        expect(stored?.doc.title).toBe("RAMU 対 Panda");
        expect(stored?.doc.meta).toMatchObject({
            blackName: "RAMU",
            whiteName: "Panda",
            venue: "Floodgate",
        });
        // 対局時の評価値は、解析結果ではなく棋譜の来歴（source）として入る。
        const nodes = Object.values(stored?.doc.tree.nodes ?? {});
        expect(nodes.some((node) => node.source?.score?.kind === "cp")).toBe(true);
        expect(stored?.doc.layers).toEqual([]);

        const second = await openStudyFromRshogiGame(GAME, { sync, api });
        expect(second).toEqual({ studyId: first.studyId, existing: true });
        expect((await sync.listLocal()).length).toBe(1);
    });

    it("ログイン中は、クラウドにある同じ棋譜のノートを開く（新しく作らない）", async () => {
        const api = createApi(async () => ({
            ok: true as const,
            status: 200,
            data: {
                studies: [
                    {
                        id: "22222222-2222-4222-8222-222222222222",
                        title: "RAMU 対 Panda",
                        origin: { kind: "rshogi_csa" as const, ref: "wdoor-20261009000001" },
                        meta: {},
                        visibility: "private",
                        revision: 3,
                        nodeCount: 3,
                        layerCount: 1,
                        resultCount: 3,
                        updatedAt: "2026-10-12T00:00:00.000Z",
                    },
                ],
                nextCursor: null,
            },
        }));
        const sync = createSync(api);
        sync.setSession({ userId: "user-1" });

        const opened = await openStudyFromRshogiGame(GAME, { sync, api });

        expect(opened).toEqual({
            studyId: "22222222-2222-4222-8222-222222222222",
            existing: true,
        });
        expect(api.list).toHaveBeenCalledWith({
            originKind: "rshogi_csa",
            originRef: "wdoor-20261009000001",
            limit: 1,
        });
        expect(await sync.listLocal()).toEqual([]);
    });

    it("クラウドへの問い合わせが 401（セッション切れ）なら、ログイン状態の取り直しを頼み、ノートは作る", async () => {
        const api = createApi(async () => ({ ok: false as const, status: 401, error: {} }));
        const sync = createSync(api);
        sync.setSession({ userId: "user-1" });
        const onSync = vi.fn();
        window.addEventListener("ramu-auth-session-sync", onSync);
        try {
            const opened = await openStudyFromRshogiGame(GAME, { sync, api });
            expect(opened.existing).toBe(false);
            expect(onSync).toHaveBeenCalledTimes(1);
        } finally {
            window.removeEventListener("ramu-auth-session-sync", onSync);
        }
    });

    it("未ログインではクラウドに問い合わせない", async () => {
        const api = createApi();
        const sync = createSync(api);
        await openStudyFromRshogiGame(GAME, { sync, api });
        expect(api.list).not.toHaveBeenCalled();
    });

    it("貼り付けた棋譜は、毎回新しいノートになる", async () => {
        const api = createApi();
        const sync = createSync(api);
        const source = { kind: "csa" as const, csa: CSA };

        const first = await createStudyFromKifuSource(source, { sync, api });
        const second = await createStudyFromKifuSource(source, { sync, api });

        expect(second.studyId).not.toBe(first.studyId);
        expect((await sync.load(first.studyId))?.doc.origin).toEqual({ kind: "paste", ref: null });
        expect((await sync.listLocal()).length).toBe(2);
    });

    it("作るときに渡す ID は UUID で、作った文書がそのまま保存される", async () => {
        const api = createApi();
        const sync = createSync(api);
        const build = vi.fn((id: string) =>
            createStudyDocumentFromMoves({
                id,
                title: "手順",
                origin: { kind: "paste", ref: null },
                startSfen: "startpos",
                moves: ["7g7f"],
            }),
        );
        const { studyId } = await openOrCreateStudy({
            origin: { kind: "paste", ref: null },
            build,
            sync,
            api,
        });
        expect(studyId).toMatch(
            /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
        );
        expect(build).toHaveBeenCalledWith(studyId);
    });
});

describe("取り込みをやめたとき", () => {
    it("保存の直前に shouldCreate が false なら、何も作らずにやめる", async () => {
        const api = createApi();
        const sync = createSync(api);
        await expect(
            createStudyFromKifuSource(parseKifuTextForStudy("position startpos moves 7g7f"), {
                sync,
                api,
                replayMovesStrict: async (_sfen: string, moves: string[]) => ({ applied: moves }),
                shouldCreate: () => false,
            }),
        ).rejects.toBeInstanceOf(StudyCreationCancelledError);
        expect(await sync.listLocal()).toEqual([]);
    });
});

describe("研究ノートから写した文書の入口", () => {
    it("新しい ID で、貼り付けた棋譜と同じ扱いのノートとして保存する（同じ文書でも毎回別のノート）", async () => {
        const api = createApi();
        const sync = createSync(api);
        const doc = createStudyDocumentFromMoves({
            id: "44444444-4444-4444-8444-444444444444",
            title: "写したノート",
            origin: { kind: "rshogi_csa", ref: "wdoor-1" },
            startSfen: "startpos",
            moves: ["7g7f"],
        });
        const first = await createStudyFromDocument(doc, { sync, api });
        const second = await createStudyFromDocument(doc, { sync, api });
        expect(first.existing).toBe(false);
        expect(first.studyId).not.toBe(doc.id);
        expect(second.studyId).not.toBe(first.studyId);
        const stored = await sync.load(first.studyId);
        expect(stored?.doc.title).toBe("写したノート");
        expect(stored?.doc.origin).toEqual({ kind: "paste", ref: null });
    });
});

describe("自分の対局からの入口", () => {
    const game = {
        id: "33333333-3333-4333-8333-333333333333",
        initialSfen: "startpos",
        moves: ["7g7f", "3c3d"],
        participants: [
            { seat: "b" as const, displayNameSnapshot: "わたし" },
            { seat: "w" as const, displayNameSnapshot: "あいて" },
        ],
        startedAt: "2026-10-01T10:00:00.000Z",
        result: { winner: "b" as const, reason: "resign" },
        metadata: { roomSettings: { passRights: null } },
    };

    it.each([
        { saved: [0, 2500], expected: [0, 2500] },
        { saved: [500], expected: [] },
        { saved: [1000, -1], expected: [] },
    ])("手順と一致する消費時間だけをノートに保存する $saved", async ({ saved, expected }) => {
        const api = createApi();
        const sync = createSync(api);
        const { studyId } = await openStudyFromGameRecord(
            { ...game, metadata: { moveElapsedMs: saved } },
            { sync, api },
        );
        const note = await sync.load(studyId);
        expect(
            Object.values(note?.doc.tree.nodes ?? {}).flatMap((node) =>
                node.source?.elapsedMs != null ? [node.source.elapsedMs] : [],
            ),
        ).toEqual(expected);
    });

    it("保存棋譜のない千日手を、引き分け・終局理由を含めて取り込む", async () => {
        const api = createApi();
        const sync = createSync(api);
        const { studyId } = await openStudyFromGameRecord(
            { ...game, id: null, result: { winner: null, reason: "sennichite" } },
            { sync, api },
        );
        const stored = await sync.load(studyId);
        expect(stored?.doc.origin).toEqual({ kind: "paste", ref: null });
        expect(stored?.doc.meta).toMatchObject({
            result: "引き分け",
            termination: "千日手",
            kifEndingText: "   3 千日手\nまで2手で千日手",
        });
    });

    it("初手の時間切れを研究ノートの開始局面に結び付ける", async () => {
        const api = createApi();
        const sync = createSync(api);
        const { studyId } = await openStudyFromGameRecord(
            { ...game, moves: [], result: { winner: "w", reason: "timeout" } },
            { sync, api },
        );
        const note = await sync.load(studyId);
        expect(note?.doc.meta.kifEndingNodeId).toBe(note?.doc.tree.rootId);
        expect(note?.doc.meta.kifEndingText).toBe(
            "   1 切れ負け\nまで0手で時間切れにより後手の勝ち",
        );
    });

    it("対局の ID を元棋譜として研究ノートを作る", async () => {
        const api = createApi();
        const sync = createSync(api);
        const { studyId } = await openStudyFromGameRecord(game, { sync, api });
        const stored = await sync.load(studyId);
        expect(stored?.doc.origin).toEqual({ kind: "game_record", ref: game.id });
        expect(stored?.doc.title).toBe("わたし 対 あいて");
        expect(stored?.doc.meta).toMatchObject({ result: "WIN_BLACK" });
    });

    it("パスを含む対局（変則ルールのパス権）も研究ノートにできる。指し手の無い棋譜・読めない手のある棋譜では入口を出さない", () => {
        expect(canOpenGameRecordAsStudy(game)).toBe(true);
        expect(canOpenGameRecordAsStudy({ ...game, moves: ["7g7f", "pass"] })).toBe(true);
        expect(canOpenGameRecordAsStudy({ ...game, status: "finished", moves: [] })).toBe(true);
        expect(
            canOpenGameRecordAsStudy({
                ...game,
                status: "aborted",
                moves: [],
                result: { winner: "w", reason: "disconnect" },
            }),
        ).toBe(true);
        expect(
            canOpenGameRecordAsStudy({ ...game, status: "aborted", result: null, moves: [] }),
        ).toBe(false);
        expect(canOpenGameRecordAsStudy({ ...game, status: "playing", moves: [] })).toBe(false);
        expect(
            canOpenGameRecordAsStudy({ ...game, status: "finished", result: null, moves: [] }),
        ).toBe(false);
        expect(
            canOpenGameRecordAsStudy({
                ...game,
                status: "finished",
                initialSfen: "broken",
                moves: [],
            }),
        ).toBe(false);
        expect(canOpenGameRecordAsStudy({ ...game, moves: [] })).toBe(false);
        expect(canOpenGameRecordAsStudy({ ...game, moves: ["7g7f", "resign"] })).toBe(false);
        // 片方が 15 回パスした対局は、解析できないので入口を出さない（14 回までは出す）。
        const sentePasses = (count: number): string[] =>
            Array.from({ length: count }, (_, index) => [
                "pass",
                index % 2 === 0 ? "5a5b" : "5b5a",
            ]).flat();
        expect(canOpenGameRecordAsStudy({ ...game, moves: sentePasses(14) })).toBe(true);
        expect(canOpenGameRecordAsStudy({ ...game, moves: sentePasses(15) })).toBe(false);
    });

    it("パスを含む対局から作ると、パスも手として取り込む", async () => {
        const api = createApi();
        const sync = createSync(api);
        const { studyId } = await openStudyFromGameRecord(
            { ...game, id: "game-pass", moves: ["7g7f", "pass", "2g2f", "3c3d", "pass"] },
            { sync, api },
        );
        const nodes = Object.values((await sync.load(studyId))?.doc.tree.nodes ?? {});
        expect(nodes.filter((node) => node.usiMove === "pass")).toHaveLength(2);
    });
});

describe("貼り付けた棋譜の検証", () => {
    const HIRATE = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
    /** ルールどおりに再生する関数の模擬: `illegal` に入っている手で止まる。 */
    const replayStoppingAt =
        (illegal: string) =>
        async (_sfen: string, moves: string[]): Promise<{ applied: string[]; error?: string }> => {
            const index = moves.indexOf(illegal);
            return index < 0
                ? { applied: moves }
                : { applied: moves.slice(0, index), error: "illegal move" };
        };

    it("指せない手を含む SFEN は、何手目かを添えて断り、ノートを作らない", async () => {
        const api = createApi();
        const sync = createSync(api);
        await expect(
            createStudyFromKifuSource(
                { kind: "moves", startSfen: HIRATE, moves: ["7g7e"] },
                { sync, api, replayMovesStrict: replayStoppingAt("7g7e") },
            ),
        ).rejects.toThrow("1 手目（☗7五歩(77)）は指せない手です");
        // 歩を飛び越える角（KIF から読んだ手順）も同じ。
        await expect(
            createStudyFromKifuSource(
                { kind: "moves", startSfen: HIRATE, moves: ["7g7f", "3c3d", "8h3c"] },
                { sync, api, replayMovesStrict: replayStoppingAt("8h3c") },
            ),
        ).rejects.toThrow("3 手目（☗3三角不成(88)）は指せない手です");
        expect(await sync.listLocal()).toEqual([]);
    });

    it("材料に表題があればそれを使い、無ければ日時つきの表題にする（対局者名の無い CSA も）", async () => {
        const api = createApi();
        const sync = createSync(api);
        const deps = { sync, api, replayMovesStrict: replayStoppingAt("none") };
        const titled = await createStudyFromKifuSource(
            { kind: "moves", startSfen: HIRATE, moves: ["7g7f"], title: "aigakari_move57" },
            deps,
        );
        expect((await sync.load(titled.studyId))?.doc.title).toBe("aigakari_move57");
        const titledCsa = await createStudyFromKifuSource(
            parseKifuTextForStudy("V2.2\nPI\n+\n+7776FU", "floodgate.csa"),
            deps,
        );
        expect((await sync.load(titledCsa.studyId))?.doc.title).toBe("floodgate");
        const csa = await createStudyFromKifuSource(
            { kind: "csa", csa: "V2.2\nPI\n+\n+7776FU" },
            deps,
        );
        expect((await sync.load(csa.studyId))?.doc.title).toMatch(
            /^取り込んだ棋譜（\d+\/\d+ \d+:\d{2}）$/,
        );
    });

    it.each([false, true])(
        "KIFの開始局面・各手の注釈と対局者を保存する（変化あり %s）",
        async (withVariation) => {
            const api = createApi();
            const sync = createSync(api);
            const source = parseKifuTextForStudy(
                [
                    "手合割：平手",
                    "下手：朝",
                    "上手：夜",
                    "手数----指手---------消費時間--",
                    "*開始局面を確認",
                    "1 ７六歩(77)",
                    "*角道を開ける",
                    "*次は飛車先も見る",
                    "2 ３四歩(33)",
                    "**評価値=75",
                    "*本譜の応手",
                    ...(withVariation ? ["変化：2手", "2 ８四歩(83)", "*別の応手"] : []),
                ].join("\n"),
            );
            const { studyId } = await createStudyFromKifuSource(source, {
                sync,
                api,
                replayMovesStrict: replayStoppingAt("none"),
            });
            const doc = (await sync.load(studyId))?.doc;
            expect(doc?.meta).toEqual({ blackName: "朝", whiteName: "夜" });
            const nodes = Object.values(doc?.tree.nodes ?? {});
            expect(nodes.find((node) => node.parentId === null)?.comment).toBe("開始局面を確認");
            expect(nodes.find((node) => node.usiMove === "7g7f")?.comment).toBe(
                "角道を開ける\n次は飛車先も見る",
            );
            expect(nodes.find((node) => node.usiMove === "3c3d")?.comment).toBe("本譜の応手");
            if (withVariation)
                expect(nodes.find((node) => node.usiMove === "8c8d")?.comment).toBe("別の応手");
        },
    );

    it("指せる手順はそのまま取り込む", async () => {
        const api = createApi();
        const sync = createSync(api);
        const { studyId } = await createStudyFromKifuSource(
            { kind: "moves", startSfen: HIRATE, moves: ["7g7f", "3c3d"] },
            { sync, api, replayMovesStrict: replayStoppingAt("none") },
        );
        expect(Object.keys((await sync.load(studyId))?.doc.tree.nodes ?? {})).toHaveLength(3);
    });

    it.each([
        ["ja", /^平手からの研究（\d+\/\d+ \d+:\d{2}）$/, /^取り込んだ棋譜（/],
        ["en", /^Study from the start \(\d+\/\d+ \d+:\d{2}\)$/, /^Imported record \(/],
    ] as const)(
        "手掛かりの無い棋譜の既定の表題は、画面の言語で付ける（%s）",
        async (locale, start, record) => {
            const api = createApi();
            const sync = createSync(api);
            const deps = { sync, api, replayMovesStrict: replayStoppingAt("none") };
            setActiveTranslator(createTranslator(locale, await loadCatalog(locale)));
            try {
                const create = async (moves: string[]) => {
                    const source = { kind: "moves", startSfen: HIRATE, moves } as const;
                    const { studyId } = await createStudyFromKifuSource(source, deps);
                    return (await sync.load(studyId))?.doc.title;
                };
                expect(await create([])).toMatch(start);
                expect(await create(["7g7f"])).toMatch(record);
            } finally {
                installSourceTranslatorForTests();
            }
        },
    );

    it("指し手の無い局面は、その局面から始めるノートになる（表題は「局面の研究」）", async () => {
        const api = createApi();
        const sync = createSync(api);
        const replay = vi.fn(replayStoppingAt("none"));
        const { studyId } = await createStudyFromKifuSource(
            { kind: "moves", startSfen: "4k4/9/9/9/9/9/9/9/4K4 b G 1", moves: [] },
            { sync, api, replayMovesStrict: replay },
        );
        const stored = await sync.load(studyId);
        expect(stored?.doc.title).toMatch(/^局面の研究（\d+\/\d+ \d+:\d{2}）$/);
        expect(Object.keys(stored?.doc.tree.nodes ?? {})).toHaveLength(1);
        // 局面を読み込めることも確かめている。
        expect(replay).toHaveBeenCalledWith("4k4/9/9/9/9/9/9/9/4K4 b G 1", []);
    });

    it("指し手が無く、局面として成り立たない（玉が 2 枚ある・読み込めない）ものは、理由を添えて断る", async () => {
        const api = createApi();
        const sync = createSync(api);
        await expect(
            createStudyFromKifuSource(
                { kind: "moves", startSfen: "4k4/9/9/9/9/9/9/9/3KK4 b - 1", moves: [] },
                { sync, api, replayMovesStrict: replayStoppingAt("none") },
            ),
        ).rejects.toThrow("この局面は研究ノートにできません: 玉はそれぞれ1枚まで配置できます。");
        // 指し手があっても、王手を放置した開始局面は断る。
        await expect(
            createStudyFromKifuSource(
                { kind: "moves", startSfen: "4k4/4P4/9/9/9/9/9/9/4K4 b - 1", moves: ["5i5h"] },
                { sync, api, replayMovesStrict: replayStoppingAt("none") },
            ),
        ).rejects.toThrow("手番でない側の玉に王手が掛かっています");
        // 局面を読み込む側が断った。
        await expect(
            createStudyFromKifuSource(
                { kind: "moves", startSfen: "4k4/9/9/9/9/9/9/9/4K4 b G 1", moves: [] },
                { sync, api, replayMovesStrict: async () => ({ applied: [], error: "invalid" }) },
            ),
        ).rejects.toThrow("この局面は研究ノートにできません（読み込めない局面です）");
        expect(await sync.listLocal()).toEqual([]);
    });

    it("パスを含む手順は、各側が使った回数 + 1 のパス権を有効にして確かめる", async () => {
        const api = createApi();
        const sync = createSync(api);
        const replay = vi.fn(replayStoppingAt("none"));
        // 先手が 2 回、後手が 1 回パスする手順。
        const moves = ["pass", "3c3d", "pass", "pass", "7g7f"];
        const { studyId } = await createStudyFromKifuSource(
            { kind: "moves", startSfen: HIRATE, moves },
            { sync, api, replayMovesStrict: replay },
        );
        expect(replay).toHaveBeenCalledWith(HIRATE, moves, { passRights: { sente: 3, gote: 2 } });
        expect(Object.keys((await sync.load(studyId))?.doc.tree.nodes ?? {})).toHaveLength(6);
        // パスの無い手順には、何も渡さない。
        await createStudyFromKifuSource(
            { kind: "moves", startSfen: HIRATE, moves: ["7g7f"] },
            { sync, api, replayMovesStrict: replay },
        );
        expect(replay).toHaveBeenLastCalledWith(HIRATE, ["7g7f"], undefined);
    });

    it("長すぎる棋譜は、上限を説明して作らない", async () => {
        const api = createApi();
        const sync = createSync(api);
        // 1,025 手（飛車を 1 マス往復させ続ける）。
        const moves = Array.from(
            { length: 1025 },
            (_, index) => ["2h1h", "8b9b", "1h2h", "9b8b"][index % 4],
        );
        await expect(
            createStudyFromKifuSource(
                { kind: "moves", startSfen: HIRATE, moves },
                { sync, api, replayMovesStrict: replayStoppingAt("none") },
            ),
        ).rejects.toThrow("この棋譜は長すぎます（研究ノートにできるのは 1,024 手までです）");
        expect(await sync.listLocal()).toEqual([]);
    });
});

describe("/play に読み込んだ棋譜からの入口", () => {
    const buildTree = (moves: string[]): KifuTree => {
        let position = parseStudySfen(STUDY_HIRATE_SFEN);
        let tree = createKifuTree(position, "startpos");
        for (const move of moves) {
            const applied = applyMoveWithState(position, move, { validateTurn: false });
            if (!applied.ok) throw new Error(`テストの手順が不正です: ${move}`);
            position = applied.next;
            tree = addMove(tree, move, position);
        }
        return tree;
    };

    it("棋譜に対局者名があれば、直接貼ったときと同じ表題と対局者名にする", async () => {
        const api = createApi();
        const sync = createSync(api);
        const { studyId } = await createStudyFromKifuTree(
            buildTree(["7g7f", "3c3d"]),
            { players: { sente: "RAMU", gote: "Panda" } },
            { sync, api, replayMovesStrict: async (_sfen, moves) => ({ applied: moves }) },
        );
        const stored = await sync.load(studyId);
        expect(stored?.doc.title).toBe("RAMU 対 Panda");
        expect(stored?.doc.meta).toEqual({ blackName: "RAMU", whiteName: "Panda" });
        expect(stored?.doc.origin).toEqual({ kind: "paste", ref: null });
    });

    it("指し手の無い棋譜（盤だけ）は、局面を確かめてから作る", async () => {
        const api = createApi();
        const sync = createSync(api);
        const replay = vi.fn(async (_sfen: string, moves: string[]) => ({ applied: moves }));
        const { studyId } = await createStudyFromKifuTree(
            buildTree([]),
            {},
            { sync, api, replayMovesStrict: replay },
        );
        expect(replay).toHaveBeenCalledTimes(1);
        expect((await sync.load(studyId))?.doc.title).toMatch(
            /^平手からの研究（\d+\/\d+ \d+:\d{2}）$/,
        );

        // 攻め方の玉が無い詰将棋の局面も作れる。同じ側に玉が 2 枚ある局面は断る。
        const tsume = "4k4/9/4P4/9/9/9/9/9/9 b G 1";
        await createStudyFromKifuTree(
            createKifuTree(parseStudySfen(tsume), tsume),
            {},
            { sync, api, replayMovesStrict: replay },
        );
        expect(replay).toHaveBeenLastCalledWith(tsume, []);
        const twoKings = "4k4/9/9/9/9/9/9/9/3KK4 b - 1";
        await expect(
            createStudyFromKifuTree(
                createKifuTree(parseStudySfen(twoKings), twoKings),
                {},
                { sync, api, replayMovesStrict: replay },
            ),
        ).rejects.toThrow("この局面は研究ノートにできません");
    });

    it("対局者名が無ければ、日時つきの表題にする", async () => {
        const api = createApi();
        const sync = createSync(api);
        const { studyId } = await createStudyFromKifuTree(
            buildTree(["7g7f"]),
            {},
            { sync, api, replayMovesStrict: async (_sfen, moves) => ({ applied: moves }) },
        );
        expect((await sync.load(studyId))?.doc.title).toMatch(
            /^取り込んだ棋譜（\d+\/\d+ \d+:\d{2}）$/,
        );
    });

    it("指した対局のノートは、本譜の最後の手の局面から見始める", async () => {
        const api = createApi();
        const sync = createSync(api);
        const tree = buildTree(["7g7f", "3c3d"]);
        const { studyId } = await createStudyFromKifuTree(
            tree,
            {},
            { sync, api, replayMovesStrict: async (_sfen, moves) => ({ applied: moves }) },
        );
        await openStudyAtLastMove(studyId, { sync });
        const stored = await sync.load(studyId);
        const lastNodeId = stored?.doc.tree.nodes[stored.doc.tree.rootId]?.children[0];
        const lastId = lastNodeId && stored?.doc.tree.nodes[lastNodeId]?.children[0];
        expect(lastId).toBeDefined();
        expect((await sync.getViewState(studyId)).currentNodeId).toBe(lastId);
    });

    it("指し手の無いノートでは、表示の状態を置かない", async () => {
        const api = createApi();
        const sync = createSync(api);
        const setViewState = vi.spyOn(sync, "setViewState");
        const { studyId } = await createStudyFromKifuTree(
            buildTree([]),
            {},
            { sync, api, replayMovesStrict: async (_sfen, moves) => ({ applied: moves }) },
        );
        await openStudyAtLastMove(studyId, { sync });
        expect(setViewState).not.toHaveBeenCalled();
    });
});

describe("createStudyFromKifuSource の連続対局の JSONL", () => {
    const START = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
    const AFTER = "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2";
    const row = (value: object) => JSON.stringify(value);
    const JSONL = [
        row({
            type: "meta",
            settings: { btime: 1000 },
            engine_cmd: { label_black: "base", label_white: "test" },
        }),
        ...[1, 2].flatMap((gameId) => [
            row({
                type: "move",
                game_id: gameId,
                ply: 1,
                sfen_before: START,
                move_usi: "7g7f",
                engine: gameId === 1 ? "base" : "test",
            }),
            row({
                type: "move",
                game_id: gameId,
                ply: 2,
                sfen_before: AFTER,
                move_usi: "3c3d",
                engine: gameId === 1 ? "test" : "base",
            }),
        ]),
    ].join("\n");
    const replay = async (_sfen: string, moves: string[]) => ({ applied: moves });

    it("全局を 1 局ずつノートにし、最初の局を返す", async () => {
        const api = createApi();
        const sync = createSync(api);
        const source = parseKifuTextForStudy(JSONL, "pair.jsonl");
        const result = await createStudyFromKifuSource(source, {
            sync,
            api,
            replayMovesStrict: replay,
        });
        const titles = (await sync.listLocal()).map((item) => item.title).sort();
        expect(titles).toEqual(["base 対 test（第1局）", "test 対 base（第2局）"]);
        expect((await sync.load(result.studyId))?.doc.title).toBe("base 対 test（第1局）");
    });

    it("保存が途中で失敗したら、作ったノートを消して取り込み前に戻す", async () => {
        const api = createApi();
        const sync = createSync(api);
        let calls = 0;
        const failing: StudySync = {
            ...sync,
            createStudy: (doc) => {
                calls += 1;
                return calls === 2 ? Promise.reject(new Error("quota")) : sync.createStudy(doc);
            },
        };
        const source = parseKifuTextForStudy(JSONL);
        await expect(
            createStudyFromKifuSource(source, { sync: failing, api, replayMovesStrict: replay }),
        ).rejects.toThrow("quota");
        expect(await sync.listLocal()).toEqual([]);
    });
});

describe("createStudyFromKifuSource の巻き戻しの失敗", () => {
    const START = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
    const JSONL = [1, 2]
        .map((gameId) =>
            JSON.stringify({
                type: "move",
                game_id: gameId,
                ply: 1,
                sfen_before: START,
                move_usi: "7g7f",
            }),
        )
        .join("\n");

    it("作りかけのノートを消せなかったときは、残った件数を知らせる", async () => {
        const api = createApi();
        const sync = createSync(api);
        let calls = 0;
        const failing: StudySync = {
            ...sync,
            createStudy: (doc) => {
                calls += 1;
                return calls === 2 ? Promise.reject(new Error("quota")) : sync.createStudy(doc);
            },
            deleteStudy: () => Promise.reject(new Error("quota")),
        };
        await expect(
            createStudyFromKifuSource(parseKifuTextForStudy(JSONL), {
                sync: failing,
                api,
                replayMovesStrict: async (_sfen, moves) => ({ applied: moves }),
            }),
        ).rejects.toThrow("1 件を消せませんでした");
    });
});

describe("端末に残した対局からの入口", () => {
    const time = { mainMs: 0, byoyomiMs: 0, incrementMs: 0, enabled: false };
    const record = (moves: string[], finished: boolean) =>
        ({
            id: "game-a",
            startedAt: 1,
            startSfen: "startpos",
            startPly: 0,
            moves: moves.map((usi) => ({ usi })),
            sides: { sente: { role: "human" }, gote: { role: "human" } },
            players: { sente: "先手", gote: "後手" },
            nnue: {
                sente: { presetKey: null, nnueId: null },
                gote: { presetKey: null, nnueId: null },
            },
            timeSettings: { sente: time, gote: time },
            searchLimits: { sente: { kind: "clock" }, gote: { kind: "clock" } },
            engineThreads: { sente: 0, gote: 0 },
            clocks: { sente: time, gote: time },
            hintCount: 0,
            result: finished
                ? {
                      winner: "sente",
                      reason: { kind: "resignation", loser: "gote" },
                      totalMoves: moves.length,
                  }
                : null,
        }) as unknown as PlayRecord;

    it("指しかけで作ったノートは残したまま、指し進めて終えた対局からは新しく作る", async () => {
        window.localStorage.clear();
        setPositionServiceFactory(
            () =>
                ({
                    parseSfen: async () => createInitialPositionState(),
                    validateMovesStrict: async (_sfen: string, moves: string[]) => ({
                        appliedCount: moves.length,
                    }),
                }) as unknown as PositionService,
        );
        const sync = createSync(createApi());
        const getSync = vi.spyOn(studySync, "getStudySync").mockReturnValue(sync);
        const open = async () => {
            const game = readLocalGame("game-a");
            if (!game) throw new Error("対局がありません");
            return (await openStudyFromLocalGame(game)).studyId;
        };
        const mainline = async (id: string) =>
            Object.values((await sync.load(id))?.doc.tree.nodes ?? {}).flatMap(({ usiMove }) =>
                usiMove ? [usiMove] : [],
            );
        try {
            saveLocalGame(record(["7g7f"], false));
            const first = await open();
            expect(await open()).toBe(first);

            saveLocalGame(record(["7g7f", "3c3d"], true));
            const second = await open();
            expect(second).not.toBe(first);
            expect(await mainline(second)).toEqual(["7g7f", "3c3d"]);
            expect(await mainline(first)).toEqual(["7g7f"]);
            expect(await open()).toBe(second);
        } finally {
            getSync.mockRestore();
            sync.dispose();
            window.localStorage.clear();
        }
    });
});
