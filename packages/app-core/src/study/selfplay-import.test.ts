import { describe, expect, it } from "vitest";
import type { SelfplayJsonlGame, SelfplayJsonlMeta } from "../game/selfplay-jsonl";
import {
    createStudyDocumentFromSelfplayGame,
    parseSelfplayEvent,
    parseSelfplayOptionsDiff,
    parseSelfplaySearchSettings,
    parseSelfplayTimeControl,
    SELFPLAY_JSONL_SOURCE_KIND,
    selfplayGameMeta,
    selfplayMoveComment,
    selfplayTerminationReason,
} from "./selfplay-import";
import { STUDY_LIMITS } from "./types";

const START = "l1sg3nl/1r3kg2/p1npppsp1/2p3p1p/1p5P1/2P2PP1P/PPSPP1N2/5S1R1/LN1GKG2L b Bb 23";

const meta: SelfplayJsonlMeta = {
    timestamp: "2026-11-06T18:53:43+00:00",
    settings: {
        btime: 180000,
        wtime: 600000,
        binc: 2000,
        winc: 2000,
        threads: 184,
        hash_mb: 32768,
    },
    black: { label: "base", path: "/runs/engine-base.sh", options: ["EvalFile=a.bin", "Hash=16"] },
    white: { label: "test", path: "/runs/engine-test.sh", options: ["EvalFile=b.bin", "Hash=16"] },
};

const game: SelfplayJsonlGame = {
    gameId: 2,
    startSfen: START,
    moves: ["6i7h", "7a6b"],
    infos: [
        {
            engine: "test",
            elapsedMs: 7805,
            evalCp: 50,
            depth: 31,
            seldepth: 62,
            nodes: 545354529,
            nps: 69881410,
            timeMs: 7804,
            pv: ["7a6b"],
        },
        { engine: "base", mate: { winner: "gote", plies: 3 } },
    ],
    senteName: "test",
    goteName: "base",
    result: { outcome: "white_win", reason: "resign", winner: "base" },
};

describe("selfplayMoveComment", () => {
    it("探索の深さ・ノード数・NPS・探索時間を 1 行にする", () => {
        expect(selfplayMoveComment(game.infos[0], "b")).toBe(
            "▲test 深さ 31/62・ノード 545,354,529・NPS 69,881,410・探索 7.8秒",
        );
    });

    it("探索の情報が無ければ空", () => {
        expect(selfplayMoveComment({ engine: "base", elapsedMs: 10 }, "w")).toBe("");
    });
});

describe("selfplayGameMeta", () => {
    it("対局者・結果・持ち時間・エンジンの条件を meta にする（先後の入れ替えはラベルで引く）", () => {
        expect(selfplayGameMeta(game, meta, "pair.jsonl")).toEqual({
            blackName: "test",
            whiteName: "base",
            playedAt: "2026-11-06T18:53:43+00:00",
            event: "連続対局 第2局（pair.jsonl）",
            result: "WIN_WHITE",
            timeControl: "先手 180秒+2秒 / 後手 600秒+2秒",
            searchSettings: "184 スレッド・ハッシュ 32768 MB",
            blackEngine: "engine-test.sh",
            whiteEngine: "engine-base.sh",
            engineOptionsDiff: "test: EvalFile=b.bin / base: EvalFile=a.bin",
            engineOptions: "Hash=16",
        });
    });

    it("長い USI オプションは meta の上限に収まるよう切り詰める", () => {
        const many = Array.from({ length: 2000 }, (_, i) => `Option${i}=${i}`);
        const big: SelfplayJsonlMeta = {
            ...meta,
            black: { ...meta.black, options: many },
            white: { ...meta.white, options: many },
        };
        const out = selfplayGameMeta(game, big);
        expect(new TextEncoder().encode(JSON.stringify(out)).length).toBeLessThanOrEqual(
            STUDY_LIMITS.metaBytes,
        );
        expect(out.engineOptions?.endsWith("…")).toBe(true);
        expect(out.engineOptionsDiff).toBe("なし（両者同じ）");
    });
});

describe("createStudyDocumentFromSelfplayGame", () => {
    it("評価値・読み筋・消費時間を source に、探索の情報をコメントに入れる", () => {
        const doc = createStudyDocumentFromSelfplayGame({
            id: "00000000-0000-4000-8000-000000000000",
            game,
            meta,
            origin: { kind: "paste", ref: null },
        });
        expect(doc.title).toBe("test 対 base（第2局）");
        expect(doc.startSfen).toBe(START);
        const root = doc.tree.nodes[doc.tree.rootId];
        const first = doc.tree.nodes[root.children[0]];
        const second = doc.tree.nodes[first.children[0]];
        expect(first.usiMove).toBe("6i7h");
        expect(first.source).toEqual({
            kind: SELFPLAY_JSONL_SOURCE_KIND,
            score: { kind: "cp", value: 50 },
            pv: ["7a6b"],
            elapsedMs: 7805,
        });
        expect(first.comment).toContain("▲test 深さ 31/62");
        expect(second.source?.score).toEqual({ kind: "mate", winner: "gote", plies: 3 });
        expect(second.comment).toBe("");
    });
});

describe("selfplayGameMeta の上限", () => {
    it('JSON にすると伸びる文字（ と "）を含むオプションも、保存する JSON の大きさで上限に収める', () => {
        const options = Array.from({ length: 2000 }, (_, i) => `Path${i}=C:dir\\"x"`);
        const out = selfplayGameMeta(game, {
            ...meta,
            black: { label: "test", options: [...options, "Only=black"] },
            white: { label: "base", options: [...options, ...options.map((o) => `${o}w`)] },
        });
        expect(new TextEncoder().encode(JSON.stringify(out)).length).toBeLessThanOrEqual(
            STUDY_LIMITS.metaBytes,
        );
        expect(out.result).toBe("WIN_WHITE");
    });
});

describe("selfplayGameMeta の終局理由", () => {
    it("投了と結果の行が無い局は書かない", () => {
        const { result: _omit, ...unfinished } = game;
        expect(selfplayGameMeta(unfinished, meta)).not.toHaveProperty("termination");
        expect(selfplayGameMeta(game, meta)).not.toHaveProperty("termination");
    });

    it.each([
        ["win", "black_win", "入玉宣言"],
        ["timeout", "white_win", "時間切れ"],
        ["max_moves", "draw", "最大手数"],
        ["unknown_reason", "draw", "unknown_reason"],
    ])("投了以外の終わり方は理由の語だけを書く (%s)", (reason, outcome, termination) => {
        const ended = { ...game, result: { outcome, reason } };
        expect(selfplayGameMeta(ended, meta).termination).toBe(termination);
    });

    it("引き分けは結果の欄に書く", () => {
        const ended = { ...game, result: { outcome: "draw", reason: "max_moves" } };
        expect(selfplayGameMeta(ended, meta)).toMatchObject({
            result: "引き分け",
            termination: "最大手数",
        });
    });
});

describe("保存した連続対局の文の読み戻し", () => {
    it("棋戦から局番号とファイルの名前を取り出す", () => {
        expect(
            parseSelfplayEvent(selfplayGameMeta(game, meta, "pair（2）.jsonl").event ?? ""),
        ).toEqual({
            game: "2",
            source: "pair（2）.jsonl",
        });
        expect(parseSelfplayEvent("連続対局 第12局")).toEqual({ game: "12", source: null });
        const negative = selfplayGameMeta({ ...game, gameId: -1 }, meta).event ?? "";
        expect(parseSelfplayEvent(negative)).toEqual({ game: "-1", source: null });
        expect(parseSelfplayEvent("竜王戦")).toBeNull();
        expect(parseSelfplayEvent("連続対局 第決勝局")).toBeNull();
        expect(parseSelfplayEvent("連続対局 第NaN局")).toBeNull();
        for (const gameId of [1e21, 1e-7, 2.5]) {
            const event = selfplayGameMeta({ ...game, gameId }, meta).event ?? "";
            expect(parseSelfplayEvent(event)?.game).toBe(String(gameId));
        }
    });

    it.each([
        ["2手で後手の勝ち（投了）", null],
        ["2手まで（結果の記録なし）", null],
        ["130手で先手の勝ち（入玉宣言）", "入玉宣言"],
        ["300手で引き分け（最大手数）", "最大手数"],
        ["入玉宣言", "入玉宣言"],
        ["投了", "投了"],
    ])("古い書き方の終局理由は括弧の中の語にし、投了と記録なしは出さない (%s)", (value, reason) => {
        expect(selfplayTerminationReason(value)).toBe(reason);
    });
});

describe("selfplayGameMeta の持ち時間", () => {
    it("0 で省かれた btime は 0 とみなして、秒読みや加算だけの持ち時間も書く", () => {
        const withSettings = (settings: SelfplayJsonlMeta["settings"]) =>
            selfplayGameMeta(game, { ...meta, settings }).timeControl;
        expect(withSettings({ byoyomi: 1000, wtime: 0, winc: 0 })).toBe("0秒 秒読み1秒");
        expect(withSettings({ binc: 1000, wtime: 0, winc: 1000 })).toBe("0秒+1秒");
        expect(withSettings({ threads: 1 })).toBeUndefined();
        expect(withSettings({ byoyomi: 0, wtime: 0, winc: 0, nodes: 100000 })).toBeUndefined();
        expect(
            selfplayGameMeta(game, { ...meta, settings: { nodes: 100000, threads: 1 } })
                .searchSettings,
        ).toBe("100,000 ノード・1 スレッド");
    });
});

describe("保存した連続対局の条件の読み戻し", () => {
    const metaWith = (settings: SelfplayJsonlMeta["settings"]) =>
        selfplayGameMeta(game, { ...meta, settings });

    it("持ち時間を先後ごとの秒数に戻す", () => {
        expect(parseSelfplayTimeControl(metaWith(meta.settings).timeControl ?? "")).toEqual({
            kind: "bySide",
            black: { main: "180", increment: "2", byoyomi: null },
            white: { main: "600", increment: "2", byoyomi: null },
        });
        expect(
            parseSelfplayTimeControl(
                metaWith({ btime: 1500, byoyomi: 300, binc: 500 }).timeControl ?? "",
            ),
        ).toEqual({ kind: "same", clock: { main: "1.5", increment: "0.5", byoyomi: "0.3" } });
        expect(parseSelfplayTimeControl("0秒 秒読み1秒")).toEqual({
            kind: "same",
            clock: { main: "0", increment: null, byoyomi: "1" },
        });
    });

    it.each(["持ち時間 各10分", "10分", "先手 180秒 / 後手 10分", "180秒+"])(
        "取り込みの形でない持ち時間は読み戻さない (%s)",
        (value) => {
            expect(parseSelfplayTimeControl(value)).toBeNull();
        },
    );

    it("探索の条件を項目ごとに戻す", () => {
        const settings = { nodes: 1234567, depth: 20, threads: 8, hash_mb: 256, max_moves: 320 };
        expect(parseSelfplaySearchSettings(metaWith(settings).searchSettings ?? "")).toEqual([
            { kind: "nodes", value: "1,234,567" },
            { kind: "depth", value: "20" },
            { kind: "threads", value: "8" },
            { kind: "hashMb", value: "256" },
            { kind: "maxMoves", value: "320" },
        ]);
        expect(parseSelfplaySearchSettings("8 スレッド・不明な項目")).toBeNull();
        expect(parseSelfplaySearchSettings("")).toBeNull();
    });

    it("オプションの違いを対局者ごとに戻す", () => {
        const out = selfplayGameMeta(game, meta);
        expect(
            parseSelfplayOptionsDiff(out.engineOptionsDiff ?? "", out.blackName, out.whiteName),
        ).toEqual({ kind: "bySide", black: "EvalFile=b.bin", white: "EvalFile=a.bin" });
        expect(parseSelfplayOptionsDiff("なし（両者同じ）", "a", "b")).toEqual({ kind: "none" });
        const onlyBlack = selfplayGameMeta(game, {
            ...meta,
            black: { ...meta.black, options: ["Hash=16"] },
            white: { ...meta.white, options: ["Hash=16", "Ponder=true"] },
        });
        expect(
            parseSelfplayOptionsDiff(
                onlyBlack.engineOptionsDiff ?? "",
                onlyBlack.blackName,
                onlyBlack.whiteName,
            ),
        ).toEqual({ kind: "bySide", black: "Ponder=true", white: null });
    });

    it("名前に「 / 」を含むエンジンでも対局者名で分ける", () => {
        const named: SelfplayJsonlMeta = {
            ...meta,
            black: { label: "a / b", options: ["EvalFile=a.bin", "Hash=16"] },
            white: { label: "c: d", options: ["EvalFile=b.bin", "Hash=16"] },
        };
        const out = selfplayGameMeta({ ...game, senteName: "a / b", goteName: "c: d" }, named);
        expect(
            parseSelfplayOptionsDiff(out.engineOptionsDiff ?? "", out.blackName, out.whiteName),
        ).toEqual({ kind: "bySide", black: "EvalFile=a.bin", white: "EvalFile=b.bin" });
        expect(parseSelfplayOptionsDiff(out.engineOptionsDiff ?? "", "x", "y")).toBeNull();
        expect(parseSelfplayOptionsDiff(out.engineOptionsDiff ?? "", undefined, "c: d")).toBeNull();
    });
});

describe("読み戻しは取り込みが書く文だけを認める", () => {
    const metaWith = (settings: SelfplayJsonlMeta["settings"]) =>
        selfplayGameMeta(game, { ...meta, settings });

    it("取り込みが書く数の書き方はそのまま読み戻す", () => {
        expect(
            parseSelfplaySearchSettings(
                metaWith({ nodes: 1234.5, depth: 1e-7, threads: 2 }).searchSettings ?? "",
            ),
        ).toEqual([
            { kind: "nodes", value: "1,234.5" },
            { kind: "depth", value: "1e-7" },
            { kind: "threads", value: "2" },
        ]);
        expect(parseSelfplayTimeControl(metaWith({ btime: 1e24 }).timeControl ?? "")).toEqual({
            kind: "same",
            clock: { main: "1e+21", increment: null, byoyomi: null },
        });
    });

    it.each([
        "深さ 8・深さ 12",
        "8 スレッド・深さ 20",
        "0x10 スレッド",
        "-0 ノード",
        "NaN スレッド",
        "ハッシュ NaN MB",
        "深さ 0",
    ])("取り込みが書かない探索の条件は読み戻さない (%s)", (value) => {
        expect(parseSelfplaySearchSettings(value)).toBeNull();
    });

    it.each([
        [{ btime: 999 }, { main: "1.0", increment: null, byoyomi: null }],
        [
            { btime: 1000, binc: 40 },
            { main: "1", increment: "0.0", byoyomi: null },
        ],
        [
            { btime: 1000, binc: 5e-324 },
            { main: "1", increment: "0", byoyomi: null },
        ],
    ])("丸めて書いた秒数も読み戻す (%o)", (settings, clock) => {
        expect(parseSelfplayTimeControl(metaWith(settings).timeControl ?? "")).toEqual({
            kind: "same",
            clock,
        });
    });

    it("丸めて 0 と書いたノード数も読み戻す", () => {
        expect(
            parseSelfplaySearchSettings(metaWith({ nodes: 0.0001 }).searchSettings ?? ""),
        ).toEqual([{ kind: "nodes", value: "0" }]);
    });

    it.each([
        "先手 10秒 / 後手 10秒",
        "10秒+-1秒",
        "先手 10秒 秒読み1秒 / 後手 10秒 秒読み2秒",
        "0秒",
    ])("取り込みが書かない持ち時間は読み戻さない (%s)", (value) => {
        expect(parseSelfplayTimeControl(value)).toBeNull();
    });

    it("後手の名前の区切りが 2 つ以上ある、または切り詰めたオプションの違いは読み戻さない", () => {
        expect(
            parseSelfplayOptionsDiff("test: Note=x / base: y / base: （なし）", "test", "base"),
        ).toBeNull();
        expect(parseSelfplayOptionsDiff("test: A=1 / base: B=…", "test", "base")).toBeNull();
    });
});

it("負の持ち時間を丸めた「-0.0秒」も読み戻す", () => {
    const timeControl = selfplayGameMeta(game, {
        ...meta,
        settings: { btime: -1, wtime: 1000 },
    }).timeControl;
    expect(timeControl).toBe("先手 -0.0秒 / 後手 1秒");
    expect(parseSelfplayTimeControl(timeControl ?? "")?.kind).toBe("bySide");
});
