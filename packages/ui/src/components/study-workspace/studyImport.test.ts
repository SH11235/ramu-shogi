import { STANDARD_STUDY_RULES, studyChildNodeId, studyRootNodeId } from "@shogi/app-core";
import { describe, expect, it } from "vitest";
import { parseKifuTextForStudy } from "./studyImport";

const CSA_TEXT = ["V2.2", "N+先手", "N-後手", "PI", "+", "+7776FU,T4", "-3334FU,T7"].join("\n");

describe("parseKifuTextForStudy", () => {
    it.each(["定跡.json", "定跡.txt"])("%s の不正な UTF-8 を日本語で知らせる", (name) => {
        const bytes = new TextEncoder().encode('{"format":"rshogi-book-slice","name":"x"}');
        bytes[bytes.indexOf(0x78)] = 0xff;
        expect(() => parseKifuTextForStudy(bytes.buffer, name)).toThrow(
            "ファイルを UTF-8 として読み取れませんでした",
        );
    });

    it("CSA は全文をそのまま材料にする（対局者名・評価値ごと取り込めるように）", () => {
        expect(parseKifuTextForStudy(CSA_TEXT)).toEqual({
            kind: "csa",
            csa: CSA_TEXT,
            title: "先手 対 後手",
        });
    });

    it("SFEN は開始局面と手順にする", () => {
        expect(parseKifuTextForStudy("startpos moves 7g7f 3c3d")).toEqual({
            kind: "moves",
            startSfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1",
            moves: ["7g7f", "3c3d"],
        });
    });

    it("KIF は手順と、付いていた消費時間を取り込む", () => {
        const source = parseKifuTextForStudy(
            [
                "手合割：平手",
                "手数----指手---------消費時間--",
                "1 ７六歩(77) ( 0:05/00:00:05)",
            ].join("\n"),
        );
        expect(source.kind).toBe("moves");
        if (source.kind !== "moves") return;
        expect(source.moves).toEqual(["7g7f"]);
        expect(source.sourceKind).toBe("kif");
        expect(source.annotations?.[0]?.elapsedMs).toBe(5000);
    });

    it("指し手の無い入力（局面だけ）は、その局面から始めるノートの材料にする", () => {
        expect(parseKifuTextForStudy("startpos")).toEqual({
            kind: "moves",
            startSfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1",
            moves: [],
        });
        const sfen = "4k4/9/9/9/9/9/9/9/4K4 b G 1";
        expect(parseKifuTextForStudy(`sfen ${sfen}`)).toEqual({
            kind: "moves",
            startSfen: sfen,
            moves: [],
        });
    });

    it("指し手の無い CSA・開始局面だけの KIF も、局面だけの材料にする", () => {
        expect(
            parseKifuTextForStudy(
                "V2.2\n$START_TIME:2024/02/29\nPI\n+\n%TORYO\n'$END_TIME:2024/02/29 10:00:17",
            ),
        ).toMatchObject({
            kind: "moves",
            moves: [],
            meta: { playedAt: "2024/02/29", finishedAt: "2024/02/29 10:00:17" },
        });
        expect(parseKifuTextForStudy("V2.2\nN+a\nN-b\nPI\n+")).toEqual({
            kind: "moves",
            startSfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1",
            moves: [],
            title: "a 対 b",
            meta: { blackName: "a", whiteName: "b" },
        });
        // 局面の行は、字下げやカンマ区切りでも読む（CSA の解析と同じ）。
        for (const csa of [
            "V2.2\n PI\n+",
            "V2.2\nN+a\nN-b\n+,PI",
            "V2.2\n$EVENT:test\nPI\n+\n'comment\n%TORYO",
            // 対局者名・棋譜情報の値に入ったカンマは、文の区切りではない。
            "V2.2\nN+Doe, John\n$EVENT:予選,1日目\nPI\n+",
        ]) {
            expect(parseKifuTextForStudy(csa)).toMatchObject({ kind: "moves", moves: [] });
        }
        // 盤面を 1 段ずつ書いた CSA と、駒を個別に置いた CSA。
        const rows = [
            "P1 *  *  *  * -OU *  *  *  * ",
            ...[2, 3, 4, 5, 6, 7, 8].map((rank) => `P${rank} *  *  *  *  *  *  *  *  * `),
            "P9 *  *  *  * +OU *  *  *  * ",
        ];
        expect(parseKifuTextForStudy([...rows, "P+00KI", "+"].join("\n"))).toEqual({
            kind: "moves",
            startSfen: "4k4/9/9/9/9/9/9/9/4K4 b G 1",
            moves: [],
        });
        expect(parseKifuTextForStudy("P+59OU\nP-51OU\n-")).toMatchObject({
            kind: "moves",
            startSfen: "4k4/9/9/9/9/9/9/9/4K4 w - 1",
        });
        const sfen = "4k4/9/9/9/9/9/9/9/4K4 b G 1";
        // 見出し・コメント・区切りの行があっても、指し手の行が無ければ局面だけ。
        for (const kif of [
            `開始局面：${sfen}`,
            `#KIF version=2.0\n開始日時：2026/10/12 10:00\n手合割：その他\n開始局面：${sfen}\n*1 手目が大事\n手数----指手---------消費時間--\nまで0手で中断`,
        ]) {
            expect(parseKifuTextForStudy(kif)).toMatchObject({
                kind: "moves",
                startSfen: sfen,
                moves: [],
            });
        }
    });

    it.each([
        ["角落ち", "1r7"],
        ["飛車落ち", "7b1"],
        ["飛車角落ち", "9"],
        ["二枚落ち", "9"],
    ])("手合割の%sから上手番の盤を復元し、局面だけでも取り込む", (name, secondRank) => {
        const header = `手合割：${name}`;
        const startSfen = `lnsgkgsnl/${secondRank}/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1`;
        expect(parseKifuTextForStudy(header)).toMatchObject({
            kind: "moves",
            startSfen,
            moves: [],
        });
        expect(parseKifuTextForStudy(`${header}\n1 ３四歩(33)\n2 ７六歩(77)`)).toMatchObject({
            kind: "moves",
            startSfen,
            moves: ["3c3d", "7g7f"],
        });
    });

    it("駒落ちの手合割を添えても明示の開始局面を優先する", () => {
        const sfen = "4k4/9/9/9/9/9/9/9/4K4 b - 1";
        const text = `手合割：角落ち\n開始局面：${sfen}`;
        expect(parseKifuTextForStudy(text)).toMatchObject({ startSfen: sfen, moves: [] });
        expect(parseKifuTextForStudy(`${text}\n1 ６九玉(59)`)).toMatchObject({
            startSfen: sfen,
            moves: ["5i6i"],
        });
    });

    it("「手合割：平手」だけの KIF（このアプリが書き出す、指し手の無い平手の棋譜）は、平手の局面にする", () => {
        expect(
            parseKifuTextForStudy(
                "#KIF version=2.0 encoding=UTF-8\n手合割：平手　　\n先手：a\n後手：b\n手数----指手---------消費時間--\n*開始局面のメモ",
            ),
        ).toEqual({
            kind: "moves",
            startSfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1",
            moves: [],
            title: "a 対 b",
            meta: { blackName: "a", whiteName: "b" },
            rootComment: "開始局面のメモ",
        });
    });

    it("開始直後に時間切れになった対局のKIFから、初形と対局者・勝敗を取り込む", () => {
        const kif = [
            "手合割：平手",
            "先手：山",
            "後手：海",
            "手数----指手---------消費時間--",
            "   1 切れ負け",
            "まで0手で時間切れにより後手の勝ち",
        ].join("\n");
        expect(parseKifuTextForStudy(kif)).toMatchObject({
            kind: "moves",
            title: "山 対 海",
            moves: [],
            meta: {
                blackName: "山",
                whiteName: "海",
                result: "WIN_WHITE",
                termination: "時間切れ",
            },
        });
        for (const invalid of [
            kif.replace("1 切れ負け", "2 切れ負け"),
            kif.replace("まで0手", "まで1手"),
            kif.replace("1 切れ負け", "1 ７六歩\n2 切れ負け"),
        ]) {
            expect(() => parseKifuTextForStudy(invalid)).toThrow();
        }
    });

    it("本譜と変化で終局が違う棋譜は、本譜の勝敗を読み取る", () => {
        const kif =
            "手合割：平手\n1 ７六歩(77)\n2 投了\nまで1手で先手の勝ち\n変化：1手\n1 ２六歩(27)\n2 中断\nまで1手で中断";
        expect(parseKifuTextForStudy(kif)).toMatchObject({
            kind: "kif",
            meta: { result: "WIN_BLACK", termination: "投了" },
        });
    });

    it("指し手の行があるのに読めなかった棋譜・見出しだけの棋譜は、局面だけの材料にしない", () => {
        // KIF: 指し手の行が 1 つも読めない（移動元が無い）。
        expect(() => parseKifuTextForStudy("開始局面：startpos\n1 ７六歩\n2 ３四歩")).toThrow(
            "パースできる指し手が見つかりませんでした",
        );
        // KIF: 全角の手数、「1.」の形、手数の無い行も、指し手の行として扱う。
        for (const body of [
            "１ ７六歩(77)\n２ ３四歩(33)",
            "1.７六歩\n2.３四歩",
            "７六歩\n３四歩",
        ]) {
            expect(() => parseKifuTextForStudy(`開始局面：startpos\n${body}`)).toThrow(
                "パースできる指し手が見つかりませんでした",
            );
        }
        // KIF: 見出しだけ（開始局面も手合割も無い）。
        expect(() => parseKifuTextForStudy("先手：a\n後手：b")).toThrow();
        // KIF: 「手合割：平手」のあとに、読めない指し手の行がある。
        expect(() => parseKifuTextForStudy("手合割：平手\n1 ７六歩\n2 ３四歩")).toThrow(
            "パースできる指し手が見つかりませんでした",
        );
        // KIF: 消費時間つきの指し手の行（コロンを含む）、開始局面の行に続けて書いた手順。
        for (const body of ["同歩(77)(0:05/00:00:05)", "▽３四歩(33)(0:01/00:00:01)"]) {
            expect(() => parseKifuTextForStudy(`開始局面：startpos\n${body}`)).toThrow(
                "パースできる指し手が見つかりませんでした",
            );
        }
        expect(() => parseKifuTextForStudy("開始局面：startpos moves 7g7f 3c3d")).toThrow(
            "パースできる指し手が見つかりませんでした",
        );
        // KIF: 開始局面の行や、見出しの形をした行に書かれた指し手。
        for (const kif of [
            "開始局面：平手 ▲７六歩(77) △３四歩(33)",
            "開始局面：startpos\n指し手：▲７六歩(77)",
            "開始局面：startpos\n手順：7g7f 3c3d",
            "開始局面：startpos\n手数1 ７六歩(77)",
            "開始局面：startpos\nまで1手 ７六歩(77)",
            "開始局面：startpos\nまで1手で７六歩(77)",
            "開始局面：startpos\n手数----指手---------消費時間-- 1 ７六歩(77) ( 0:05/00:00:05)",
            // 平手の手合割があると、解析は開始局面の行より手合割を優先する。
            "手合割：平手\n開始局面：4k4/9/9/9/9/9/9/9/4K4 b - 1",
            "開始局面：lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 7g7f",
        ]) {
            expect(() => parseKifuTextForStudy(kif), kif).toThrow();
        }
        // SFEN: 手数の欄に入った指し手。
        for (const sfen of [
            "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 7g7f",
            "sfen lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 7g7f",
            "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b -\n7g7f",
        ]) {
            expect(() => parseKifuTextForStudy(sfen), sfen).toThrow(
                "棋譜の形式を判別できませんでした",
            );
        }
        // CSA: 終局の指示に続けて書いた指し手。
        expect(() => parseKifuTextForStudy("PI\n+\n%TORYO +7776FU -3334FU")).toThrow(
            "CSA の解析に失敗しました: 指し手を読み取れませんでした",
        );
        // CSA: 見出しだけ（局面の行なし）、読めない指し手の行、終局の指示や区切りのあとの指し手、
        // コメントの中の `PI`。
        for (const csa of [
            "V2.2\nN+a\nN-b",
            "PI\n+\n7776FU\n3334FU",
            "PI\n+\n1 +7776FU",
            "PI\n+\n7g7f",
            "PI\n+\n＋7776FU",
            "PI\n+\n%TORYO\n+7776FU",
            "/\nPI\n+\n+7776FU",
            "V2.2\n+,'comment,PI",
            "PI\n+\n%TORYO\nPI +7776FU -3334FU",
        ]) {
            expect(() => parseKifuTextForStudy(csa), csa).toThrow(
                "CSA の解析に失敗しました: 指し手を読み取れませんでした",
            );
        }
    });

    it("玉の無い側がある局面（詰将棋）は、局面だけのノートにできる", () => {
        expect(parseKifuTextForStudy("P-51OU\nP+53FU\nP+00KI\n+")).toMatchObject({
            kind: "moves",
            startSfen: "4k4/9/4P4/9/9/9/9/9/9 b G 1",
            moves: [],
        });
        expect(parseKifuTextForStudy("sfen 4k4/9/4P4/9/9/9/9/9/9 b G 1")).toMatchObject({
            kind: "moves",
            startSfen: "4k4/9/4P4/9/9/9/9/9/9 b G 1",
            moves: [],
        });
    });

    it("指し手が無く、局面として成り立たない入力は断る", () => {
        // 同じ側に玉が 2 枚ある。
        expect(() => parseKifuTextForStudy("sfen 4k4/9/9/9/9/9/9/9/3KK4 b - 1")).toThrow(
            "この局面は研究ノートにできません: 玉はそれぞれ1枚まで配置できます。",
        );
        // 先手番なのに後手玉に王手が掛かっている（王手を放置した局面）。
        expect(() => parseKifuTextForStudy("sfen 4k4/4P4/9/9/9/9/9/9/4K4 b - 1")).toThrow(
            "この局面は研究ノートにできません: 手番でない側の玉に王手が掛かっています（王手を放置した局面）。",
        );
        // 玉が 1 枚も無い。
        expect(() => parseKifuTextForStudy("P+55FU\n+")).toThrow(
            "この局面は研究ノートにできません: 玉が盤上にありません。",
        );
        // 歩が一組（18 枚）を超える。
        expect(() => parseKifuTextForStudy("sfen 4k4/9/9/9/9/9/9/9/4K4 b 19P 1")).toThrow(
            "この局面は研究ノートにできません",
        );
        // SFEN の形をしていない、数語のテキスト。
        for (const text of ["hello world foo", "a b c d"]) {
            expect(() => parseKifuTextForStudy(text)).toThrow("棋譜の形式を判別できませんでした");
        }
    });

    it("空の入力・棋譜でない入力は、理由つきで断る", () => {
        expect(() => parseKifuTextForStudy("   ")).toThrow("入力が空です");
        expect(() => parseKifuTextForStudy("こんにちは")).toThrow(
            "棋譜の形式を判別できませんでした（CSA / KIF / SFEN に対応）",
        );
    });

    it("パス（変則ルールの手）を含む棋譜も、パスを手として取り込む", () => {
        // SFEN（USI の手順）。
        expect(parseKifuTextForStudy("startpos moves 7g7f pass 2g2f")).toMatchObject({
            kind: "moves",
            moves: ["7g7f", "pass", "2g2f"],
        });
        // 手順だけ（`moves` の語なし）でも、大文字で書かれていても読む。
        expect(parseKifuTextForStudy("7g7f pass 3c3d")).toMatchObject({
            kind: "moves",
            moves: ["7g7f", "pass", "3c3d"],
        });
        expect(parseKifuTextForStudy("startpos moves 7g7f PASS 2g2f")).toMatchObject({
            kind: "moves",
            moves: ["7g7f", "pass", "2g2f"],
        });
        // KIF（このアプリの書き出しは「パス」と書く）。
        const kif = [
            "手合割：平手",
            "手数----指手---------消費時間--",
            "   1 ７六歩(77)   ( 0:01/00:00:01)",
            "   2 パス     ( 0:02/00:00:02)",
            "   3 ２六歩(27)   ( 0:01/00:00:02)",
        ].join("\n");
        expect(parseKifuTextForStudy(kif)).toMatchObject({
            kind: "moves",
            moves: ["7g7f", "pass", "2g2f"],
        });
    });
});

describe("parseKifuTextForStudy の表題", () => {
    const kif = (...headers: string[]) =>
        [...headers, "手合割：平手", "手数----指手---------消費時間--", "1 ７六歩(77)"].join("\n");
    const titleOf = (text: string, sourceName?: string) => {
        const source = parseKifuTextForStudy(text, sourceName);
        return source.kind === "selfplay_jsonl" ? undefined : source.title;
    };

    it("KIF は「表題」、対局者、「棋戦」の順に使う", () => {
        expect(titleOf(kif("表題：第1局", "棋戦：竜王戦", "先手：A", "後手：B"))).toBe("第1局");
        expect(titleOf(kif("棋戦：竜王戦", "先手：A", "後手：B"))).toBe("A 対 B");
        expect(titleOf(kif("棋戦：竜王戦", "先手：A"))).toBe("竜王戦");
        // 駒落ちの棋譜は下手・上手で書く（下手が先手の側）。
        expect(titleOf(kif("下手：C", "上手：D"))).toBe("C 対 D");
        // 値の空の見出しは使わず、コメントの中の「先手：」は見出しにしない。
        expect(titleOf(kif("表題：", "先手：A", "後手：B"))).toBe("A 対 B");
        expect(titleOf(`${kif()}\n*先手：X\n*後手：Y`)).toBeUndefined();
    });

    it("見出しから決まらなければ、拡張子を除いたファイル名を使う", () => {
        expect(titleOf(kif(), "aigakari_move57.kif")).toBe("aigakari_move57");
        expect(titleOf(kif("先手：A", "後手：B"), "game.kif")).toBe("A 対 B");
        expect(titleOf(CSA_TEXT.replace("N+先手\n", ""), "floodgate.csa")).toBe("floodgate");
        expect(titleOf("startpos moves 7g7f", "line.sfen")).toBe("line");
        expect(titleOf("startpos", "position.txt")).toBe("position");
    });

    it("手がかりが無ければ表題を決めない（取り込む側が日時つきの表題にする）", () => {
        expect(titleOf(kif())).toBeUndefined();
        expect(titleOf("startpos moves 7g7f")).toBeUndefined();
        expect(titleOf(kif(), ".kif")).toBeUndefined();
    });
});

describe("parseKifuTextForStudy の連続対局の JSONL", () => {
    const START = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
    const move = (gameId: number) =>
        JSON.stringify({
            type: "move",
            game_id: gameId,
            ply: 1,
            sfen_before: START,
            move_usi: "7g7f",
        });

    it("全局を読み、ファイル名を出どころに添える", () => {
        const source = parseKifuTextForStudy([move(1), move(2)].join("\n"), "pair.jsonl");
        expect(source.kind).toBe("selfplay_jsonl");
        if (source.kind !== "selfplay_jsonl") return;
        expect(source.log.games.map((game) => game.gameId)).toEqual([1, 2]);
        expect(source.sourceName).toBe("pair.jsonl");
    });

    it("入れ子に定跡の format がある JSONL から全局を読む", () => {
        const first = { ...JSON.parse(move(1)), meta: { format: "rshogi-book-slice" } };
        const source = parseKifuTextForStudy([JSON.stringify(first), move(2)].join("\n"));
        expect(source).toMatchObject({
            kind: "selfplay_jsonl",
            log: { games: [{ gameId: 1 }, { gameId: 2 }] },
        });
    });
    it("一度に取り込める局数を超えたら断る", () => {
        const text = Array.from({ length: 51 }, (_, i) => move(i + 1)).join("\n");
        expect(() => parseKifuTextForStudy(text)).toThrow("51 局あります");
    });

    it("対局の無い JSONL は断る", () => {
        expect(() => parseKifuTextForStudy(JSON.stringify({ type: "meta" }))).toThrow(
            "対局（move の行）がありません",
        );
    });
});

describe("parseKifuTextForStudy の開始局面付き KIF", () => {
    const BOD = [
        "後手の持駒：なし",
        "  ９ ８ ７ ６ ５ ４ ３ ２ １",
        "+---------------------------+",
        "| ・ ・ ・ ・v玉 ・ ・ ・ ・|一",
        ...["二", "三", "四", "五", "六", "七", "八"].map(
            (rank) => `| ・ ・ ・ ・ ・ ・ ・ ・ ・|${rank}`,
        ),
        "| ・ ・ ・ ・ 玉 ・ ・ ・ ・|九",
        "+---------------------------+",
        "先手の持駒：金　",
    ];

    const startSfen = "4k4/9/9/9/9/9/9/9/4K4 w G 42";

    it("開始局面の直後に終局した場合も、その局面に終局を記録する", () => {
        const ending = "42 投了\nまで41手で先手の勝ち";
        expect(parseKifuTextForStudy(`開始局面：${startSfen}\n${ending}`)).toMatchObject({
            kind: "moves",
            startSfen,
            moves: [],
            meta: {
                result: "WIN_BLACK",
                termination: "投了",
                kifEndingNodeId: studyRootNodeId(startSfen, STANDARD_STUDY_RULES),
                kifEndingText: ending,
            },
        });
    });

    it("1 手目から数え直した KIF でも、開始局面の直後の終局を記録する", () => {
        const ending = "1 投了\nまで0手で先手の勝ち";
        expect(parseKifuTextForStudy(`開始局面：${startSfen}\n${ending}`)).toMatchObject({
            kind: "moves",
            moves: [],
            meta: { result: "WIN_BLACK", termination: "投了", kifEndingText: ending },
        });
    });

    it("絶対手数の終局のあとに、数え直した手数の結果行があっても勝敗を上書きしない", () => {
        const source = parseKifuTextForStudy(
            [
                `開始局面：sfen ${startSfen}`,
                "42 ４一玉(51)",
                "43 ６九玉(59)",
                "44 ３一玉(41)",
                "45 ７九玉(69)",
                "46 投了",
                "まで45手で先手の勝ち",
                "まで4手で後手の勝ち",
            ].join("\n"),
        );
        expect(source).toMatchObject({ meta: { result: "WIN_BLACK", termination: "投了" } });
    });

    it("1 手目から数え直した途中局面の KIF でも、本譜の終局を取り込む", () => {
        const ending = ["5 投了", "まで4手で先手の勝ち"];
        const source = parseKifuTextForStudy(
            [
                `開始局面：sfen ${startSfen}`,
                "1 ４一玉(51)",
                "2 ６九玉(59)",
                "3 ３一玉(41)",
                "4 ７九玉(69)",
                ...ending,
            ].join("\n"),
        );
        expect(source).toMatchObject({
            kind: "moves",
            moves: ["5a4a", "5i6i", "4a3a", "6i7i"],
            meta: { result: "WIN_BLACK", termination: "投了", kifEndingText: ending.join("\n") },
        });
    });

    it.each([
        ["手数付きの局面図", [...BOD, "後手番", "手数＝41"].join("\n")],
        ["手数付きの SFEN", `開始局面：sfen ${startSfen}`],
    ])("%s から始まる本譜の終局を取り込む", (_, start) => {
        const ending = ["46 投了", "まで45手で先手の勝ち"];
        const source = parseKifuTextForStudy(
            [
                start,
                "42 ４一玉(51)",
                "43 ６九玉(59)",
                "44 ３一玉(41)",
                "45 ７九玉(69)",
                ...ending,
            ].join("\n"),
        );
        const moves = ["5a4a", "5i6i", "4a3a", "6i7i"];
        const root = studyRootNodeId(startSfen, STANDARD_STUDY_RULES);
        expect(source).toMatchObject({
            kind: "moves",
            startSfen,
            moves,
            meta: {
                result: "WIN_BLACK",
                termination: "投了",
                kifEndingNodeId: moves.reduce(studyChildNodeId, root),
                kifEndingText: ending.join("\n"),
            },
        });
    });

    it("見出しの無い局面図だけでも、その局面のノートにする", () => {
        expect(parseKifuTextForStudy(BOD.join("\n"))).toEqual({
            kind: "moves",
            startSfen: "4k4/9/9/9/9/9/9/9/4K4 b G 1",
            moves: [],
        });
    });

    it("半角の筋の番号の行がある局面図だけでも、その局面のノートにする", () => {
        const [hand, ...rest] = BOD;
        const source = parseKifuTextForStudy([hand, "  9 8 7 6 5 4 3 2 1", ...rest].join("\n"));
        expect(source).toMatchObject({ kind: "moves", startSfen: "4k4/9/9/9/9/9/9/9/4K4 b G 1" });
    });

    it("駒落ちの手合割が付いていても、局面図を開始局面にする", () => {
        const source = parseKifuTextForStudy(["手合割：角落ち", ...BOD].join("\n"));
        expect(source).toMatchObject({ kind: "moves", startSfen: "4k4/9/9/9/9/9/9/9/4K4 b G 1" });
    });
});

describe("parseKifuTextForStudy の ShogiHome 形式の評価値", () => {
    it("評価値と読み筋を対局時の評価値として取り込む", () => {
        const source = parseKifuTextForStudy(
            [
                "手合割：平手",
                "手数----指手---------消費時間--",
                "1 ７六歩(77) ( 0:05/00:00:05)",
                "**評価値=-12",
                "**読み筋=△３四歩(33)",
            ].join("\n"),
        );
        expect(source).toMatchObject({
            kind: "moves",
            annotations: [{ score: { kind: "cp", value: -12 }, elapsedMs: 5000, pv: ["3c3d"] }],
        });
    });
});

describe("parseKifuTextForStudy の ShogiHome 形式の読み筋だけの手", () => {
    it("評価値が無くても、読み筋を対局時の読み筋として取り込む", () => {
        const source = parseKifuTextForStudy(
            ["手合割：平手", "1 ７六歩(77)", "**読み筋=△３四歩▲２六歩"].join("\n"),
        );
        expect(source).toMatchObject({
            kind: "moves",
            annotations: [{ score: null, elapsedMs: null, pv: ["3c3d", "2g2f"] }],
        });
    });
});
