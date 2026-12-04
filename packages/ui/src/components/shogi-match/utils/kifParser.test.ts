import { describe, expect, it } from "vitest";
import { parseKif, parseSfen } from "./kifParser";

const HIRATE_SFEN = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";

describe("parseSfen", () => {
    it("startpos を平手SFENに正規化する", () => {
        expect(parseSfen("startpos")).toEqual({ sfen: HIRATE_SFEN, moves: [] });
    });

    it("sfen キーワードを除去する", () => {
        expect(parseSfen(`sfen ${HIRATE_SFEN}`)).toEqual({ sfen: HIRATE_SFEN, moves: [] });
    });

    it("position startpos moves を分離する", () => {
        expect(parseSfen("position startpos moves 7g7f 3c3d")).toEqual({
            sfen: HIRATE_SFEN,
            moves: ["7g7f", "3c3d"],
        });
    });
});

describe("parseKif", () => {
    it("開始局面行からSFENを取得する", () => {
        const kif = [
            "#KIF version=2.0 encoding=UTF-8",
            `開始局面：sfen ${HIRATE_SFEN}`,
            "手数----指手---------消費時間--",
            "   1 ７六歩(77)",
        ].join("\n");

        const result = parseKif(kif);

        expect(result.success).toBe(true);
        expect(result.startSfen).toBe(HIRATE_SFEN);
        expect(result.moves).toEqual(["7g7f"]);
    });

    it("開始局面がstartposの場合は平手SFENに正規化する", () => {
        const kif = ["開始局面：startpos", "1 ７六歩(77)"].join("\n");
        const result = parseKif(kif);
        expect(result.success).toBe(true);
        expect(result.startSfen).toBe(HIRATE_SFEN);
    });

    it("開始局面が平手表記の場合は平手SFENに正規化する", () => {
        const kif = ["開始局面：平手", "1 ７六歩(77)"].join("\n");
        const result = parseKif(kif);
        expect(result.success).toBe(true);
        expect(result.startSfen).toBe(HIRATE_SFEN);
    });

    it("開始局面行が無い場合はundefined", () => {
        const kif = ["1 ７六歩(77)"].join("\n");
        const result = parseKif(kif);
        expect(result.success).toBe(true);
        expect(result.startSfen).toBeUndefined();
    });

    it("厳密な取り込みでは途中の読めない指し手を断る", () => {
        const result = parseKif("1 ７六歩(77)\n2 ３四歩\n3 ２六歩(27)", {
            strictMoves: true,
        });
        expect(result.success).toBe(false);
        expect(result.error).toContain("2 ３四歩");
    });

    it.each([
        "中断",
        "投了",
        "持将棋",
        "千日手",
        "切れ負け",
        "時間切れ",
        "反則勝ち",
        "反則負け",
        "入玉勝ち",
        "不戦勝",
        "不戦敗",
        "詰み",
        "不詰",
    ])("厳密な取り込みでも終局表記 %s を受け入れる", (ending) => {
        const result = parseKif(`1 ▲７六歩(77)\n2 △${ending} ( 0:05/00:00:05)`, {
            strictMoves: true,
        });
        expect(result).toMatchObject({ success: true, moves: ["7g7f"] });
    });

    it.each(["2 ３四�(33)", "2 同　�(33)", "2 ３四歩詰み(33)"])(
        "厳密な取り込みでは壊れた指し手 %s を断る",
        (line) => {
            const result = parseKif(`1 ７六歩(77)\n${line}`, { strictMoves: true });
            expect(result.success).toBe(false);
            expect(result.error).toContain(line);
        },
    );

    it("厳密な取り込みでも駒名と方向を含む表記を読む", () => {
        const result = parseKif("1 ３三銀右上成(24)\n2 同　成銀左寄(43)", { strictMoves: true });
        expect(result).toMatchObject({ success: true, moves: ["2d3c+", "4c3c"] });
    });

    it("行区切りが混ざった長いヘッダーを短時間で読み飛ばす", () => {
        const spaces = " ".repeat(16_000);
        const kif = `手合割：${spaces}平手\u2028末尾\n開始局面：${spaces}${HIRATE_SFEN}\u2029末尾\n1 ７六歩(77)`;
        const start = performance.now();
        const result = parseKif(kif, { strictMoves: true });
        const elapsed = performance.now() - start;
        expect(result).toMatchObject({ success: true, startSfen: undefined, moves: ["7g7f"] });
        expect(elapsed).toBeLessThan(10);
    });

    it("手数・手番・消費時間・末尾の印を除き、全角空白が2個の同を読む", () => {
        const kif = [
            "1 ▲３四歩(35)+\t( 0:05/00:00:05)",
            "2 △同　　歩(33) ( 1:02/00:01:02)+",
            "3 ▲２六歩(27)　（ 0:03 / 00:00:08 ）",
        ].join("\n");
        expect(parseKif(kif, { strictMoves: true }).moveData).toEqual([
            { usiMove: "3e3d", elapsedMs: 5_000 },
            { usiMove: "3c3d", elapsedMs: 62_000 },
            { usiMove: "2g2f", elapsedMs: undefined },
        ]);
    });

    it("本譜の欠番は厳格な取り込みでだけ断る", () => {
        const kif = "1 ７六歩(77)\n3 ３四歩(33)";
        expect(parseKif(kif, { strictMoveNumbers: true })).toMatchObject({ success: false });
    });

    it("開始局面の指定がない本譜は厳格モードで1手目を要求する", () => {
        const kif = "2 ７六歩(77)";
        expect(parseKif(kif, { strictMoveNumbers: true })).toMatchObject({
            success: false,
            error: "指し手の手数が連続していません: 2 ７六歩(77)",
        });
        expect(parseKif(kif)).toMatchObject({ success: true, moves: ["7g7f"] });
    });

    it.each([`開始局面：sfen ${HIRATE_SFEN.replace(/1$/, "23")}`, "手合割：平手"])(
        "指し手の後の開始局面指定を厳格モードでだけ拒む (%s)",
        (header) => {
            const kif = `1 ７六歩(77)\n${header}\n2 ３四歩(33)`;
            expect(parseKif(kif, { strictMoveNumbers: true })).toMatchObject({
                success: false,
                error: expect.stringContaining("指し手の後に開始局面の指定があります"),
            });
            expect(parseKif(kif)).toMatchObject({ success: true, moves: ["7g7f", "3c3d"] });
        },
    );

    it("厳格モードでは開始局面のSFENの手数から本譜を数える", () => {
        const startSfen = HIRATE_SFEN.replace(/1$/, "23");
        const header = `手合割：平手\n開始局面：sfen ${startSfen}\n`;
        expect(parseKif(`${header}23 ７六歩(77)`, { strictMoveNumbers: true })).toMatchObject({
            success: true,
            startSfen,
            moves: ["7g7f"],
        });
        const mismatch = `${header}1 ７六歩(77)`;
        expect(parseKif(mismatch, { strictMoveNumbers: true })).toMatchObject({
            success: false,
            error: "指し手の手数が連続していません: 1 ７六歩(77)",
        });
        expect(parseKif(mismatch)).toMatchObject({ success: true, startSfen: "startpos" });
    });

    describe("成り判定", () => {
        it("成りの指し手に + を付ける", () => {
            const result = parseKif("1 ２二角成(88)");
            expect(result.moves).toEqual(["8h2b+"]);
        });

        it("不成の指し手に + を付けない", () => {
            const result = parseKif("1 ２三銀不成(34)");
            expect(result.moves).toEqual(["3d2c"]);
        });

        it("成り駒（成銀など）の移動に + を付けない", () => {
            const result = parseKif("1 ２三成銀(34)");
            expect(result.moves).toEqual(["3d2c"]);
        });

        it("「同」表記の成りに + を付ける", () => {
            const kif = ["1 ２二角成(88)", "2 同　飛成(24)"].join("\n");
            const result = parseKif(kif);
            expect(result.moves).toEqual(["8h2b+", "2d2b+"]);
        });

        it("相対表記を含む成りに + を付ける", () => {
            const result = parseKif("1 ３三銀上成(24)");
            expect(result.moves).toEqual(["2d3c+"]);
        });

        it("相対表記を含む不成に + を付けない", () => {
            const result = parseKif("1 ２三銀右不成(34)");
            expect(result.moves).toEqual(["3d2c"]);
        });

        it("相対表記のみ（成りなし）に + を付けない", () => {
            const result = parseKif("1 ５八金右(49)");
            expect(result.moves).toEqual(["4i5h"]);
        });

        it("成り駒の相対表記付き移動に + を付けない", () => {
            const result = parseKif("1 ５五馬右(66)");
            expect(result.moves).toEqual(["6f5e"]);
        });

        it("「同」表記の不成に + を付けない", () => {
            const kif = ["1 ２三銀成(34)", "2 同　銀不成(12)"].join("\n");
            const result = parseKif(kif);
            expect(result.moves).toEqual(["3d2c+", "1b2c"]);
        });
    });
});

describe("parseKif の評価値コメント", () => {
    const parseEval = (comment: string) => {
        const result = parseKif(["   1 ７六歩(77)", comment].join("\n"));
        expect(result.moves).toEqual(["7g7f"]);
        return result.moveData[0];
    };

    it("小数点の無い値はセンチポーンとして読む（いまの書き出しの形式）", () => {
        expect(parseEval("*評価値=+150 (深さ20)")).toMatchObject({ evalCp: 150, depth: 20 });
        expect(parseEval("*評価値=-80")).toMatchObject({ evalCp: -80 });
        expect(parseEval("*評価値=1234")).toMatchObject({ evalCp: 1234 });
    });

    it("0 はどちらの形式でも 0", () => {
        expect(parseEval("*評価値=+0").evalCp).toBe(0);
        expect(parseEval("*評価値=+0.0").evalCp).toBe(0);
    });

    it("小数点のある値は歩 1 枚 = 1.0 の旧形式として 100 倍する", () => {
        expect(parseEval("*評価値=+1.5 (深さ20)")).toMatchObject({ evalCp: 150, depth: 20 });
        expect(parseEval("*評価値=-0.8").evalCp).toBe(-80);
        expect(parseEval("*評価値=+12.0").evalCp).toBe(1200);
    });

    it("詰みは手数つきで読み、評価値は付けない", () => {
        expect(parseEval("*評価値=詰3手 (深さ9)")).toMatchObject({ evalMate: 3, depth: 9 });
        expect(parseEval("*評価値=被詰5手")).toMatchObject({ evalMate: -5 });
        // 手数の分からない詰み（書き出し側は「詰み」「被詰み」と書く）。
        expect(parseEval("*評価値=詰み (深さ9)")).toMatchObject({ evalMate: Infinity, depth: 9 });
        expect(parseEval("*評価値=被詰み")).toMatchObject({ evalMate: -Infinity });
        expect(parseEval("*評価値=詰3手").evalCp).toBeUndefined();
    });
});

describe("parseKif の局面図（BOD）", () => {
    const BOD = [
        "後手の持駒：角　",
        "  ９ ８ ７ ６ ５ ４ ３ ２ １",
        "+---------------------------+",
        "|v香 ・v銀v金 ・ ・ ・v桂v香|一",
        "| ・v飛 ・ ・ ・v玉v金 ・ ・|二",
        "|v歩 ・v桂v歩v歩v歩v銀v歩 ・|三",
        "| ・ ・v歩 ・ ・ ・v歩 ・v歩|四",
        "| ・v歩 ・ ・ ・ ・ ・ 歩 ・|五",
        "| ・ ・ 歩 ・ ・ 歩 歩 ・ 歩|六",
        "| 歩 歩 銀 歩 歩 ・ 桂 ・ ・|七",
        "| ・ ・ ・ ・ ・ 銀 ・ 飛 ・|八",
        "| 香 桂 ・ 金 玉 金 ・ ・ 香|九",
        "+---------------------------+",
        "先手の持駒：角　",
    ];

    it("指し手の無い局面図を読む", () => {
        expect(parseKif(BOD.join("\n"))).toMatchObject({
            success: true,
            moves: [],
            moveData: [],
            startSfen:
                "l1sg3nl/1r3kg2/p1npppsp1/2p3p1p/1p5P1/2P2PP1P/PPSPP1N2/5S1R1/LN1GKG2L b Bb 1",
        });
    });

    it("BOD の手数と本譜の最初の手の矛盾は手番号を厳格に読むときだけ断る", () => {
        const kif = [...BOD, "手数＝22", "1 ７八金(69)"].join("\n");
        expect(parseKif(kif, { strictMoveNumbers: true })).toMatchObject({ success: false });
        expect(parseKif(kif, { strictMoves: true })).toMatchObject({
            success: true,
            moves: ["6i7h"],
        });
    });

    it("手数を省いたBODでは開始局面ヘッダーがあっても1手目を要求する", () => {
        const header = [...BOD, `開始局面：${HIRATE_SFEN.replace(/1$/, "23")}`].join("\n");
        expect(parseKif(`${header}\n1 ７八金(69)`, { strictMoveNumbers: true })).toMatchObject({
            success: true,
        });
        const mismatch = `${header}\n23 ７八金(69)`;
        expect(parseKif(mismatch, { strictMoveNumbers: true })).toMatchObject({
            success: false,
            error: "指し手の手数が連続していません: 23 ７八金(69)",
        });
        expect(parseKif(mismatch)).toMatchObject({ success: true });
    });

    it("読めない指し手があれば局面図だけとして取り込まない", () => {
        const result = parseKif([...BOD, "手数----指手---------消費時間--", "1 ７八金"].join("\n"));
        expect(result.success).toBe(false);
        expect(result.error).toContain("1 ７八金");
    });

    it("局面図を開始局面にし、成る手（香成）も読む", () => {
        const result = parseKif(
            [
                "開始日時：2026/11/06 18:53:43",
                ...BOD,
                "手数----指手---------消費時間--",
                "   1 ▲７八金(69)   ( 0:07/00:00:07)",
                "*info",
                "**評価値=+50",
                "   2 △６二銀(71)   ( 0:00/00:00:00)",
                "   3 ▲１一香成(15)   ( 0:01/00:00:08)",
                "   4 投了",
                "",
                "まで3手で先手の勝ち",
            ].join("\n"),
        );
        expect(result.success).toBe(true);
        expect(result.startSfen).toBe(
            "l1sg3nl/1r3kg2/p1npppsp1/2p3p1p/1p5P1/2P2PP1P/PPSPP1N2/5S1R1/LN1GKG2L b Bb 1",
        );
        expect(result.moves).toEqual(["6i7h", "7a6b", "1e1a+"]);
    });

    it("手合割より局面図を優先し、後手番・手数・持ち駒の枚数を読む", () => {
        const result = parseKif(
            [
                "手合割：平手",
                ...BOD.slice(0, -1),
                "先手の持駒：飛　歩十二　",
                "後手番",
                "手数＝22",
                "手数----指手---------消費時間--",
            ].join("\n"),
        );
        expect(result.startSfen).toBe(
            "l1sg3nl/1r3kg2/p1npppsp1/2p3p1p/1p5P1/2P2PP1P/PPSPP1N2/5S1R1/LN1GKG2L w R12Pb 23",
        );
    });

    it("段の欠けた局面図は断る", () => {
        const result = parseKif(
            [...BOD.slice(0, 5), "先手の持駒：なし", "1 ７六歩(77)"].join("\n"),
        );
        expect(result.success).toBe(false);
        expect(result.error).toContain("局面図");
    });
});

describe("parseKif の局面図（BOD）の崩れた入力", () => {
    const board = [
        "+---------------------------+",
        "| ・ ・ ・ ・v玉 ・ ・ ・ ・|一",
        ...["二", "三", "四", "五", "六", "七", "八"].map(
            (rank) => `| ・ ・ ・ ・ ・ ・ ・ ・ ・|${rank}`,
        ),
        "| ・ ・ ・ ・ 玉 ・ ・ ・ ・|九",
        "+---------------------------+",
    ];

    it("盤の無い持ち駒の行だけの見出しは、局面図として読まない", () => {
        const result = parseKif(["先手の持駒：なし", "手合割：平手", "1 ７六歩(77)"].join("\n"));
        expect(result.success).toBe(true);
        expect(result.startSfen).toBe("startpos");
    });

    it("持ち駒の枚数を算用数字で書いたものも読む", () => {
        const result = parseKif(
            ["後手の持駒：歩２　", ...board, "先手の持駒：歩10", "1 ５八玉(59)"].join("\n"),
        );
        expect(result.startSfen).toBe("4k4/9/9/9/9/9/9/9/4K4 b 10P2p 1");
    });

    it("指し手の区切り行が無くても、盤のあとの行を局面図として読まない", () => {
        const result = parseKif(
            [
                "後手の持駒：なし",
                ...board,
                "先手の持駒：なし",
                "1 ５八玉(59)",
                "先手の持駒：金",
            ].join("\n"),
        );
        expect(result.startSfen).toBe("4k4/9/9/9/9/9/9/9/4K4 b - 1");
        expect(result.moves).toEqual(["5i5h"]);
    });
});

describe("parseKif の局面図（BOD）と見出し・指し手の並び", () => {
    const board = [
        "+---------------------------+",
        "| ・ ・ ・ ・v玉 ・ ・ ・ ・|一",
        ...["二", "三", "四", "五", "六", "七", "八"].map(
            (rank) => `| ・ ・ ・ ・ ・ ・ ・ ・ ・|${rank}`,
        ),
        "| ・ ・ ・ ・ 玉 ・ ・ ・ ・|九",
        "+---------------------------+",
    ];

    it("盤のあとに見出しがあっても、指し手の前の後手番を読む", () => {
        const result = parseKif(
            [
                "後手の持駒：なし",
                ...board,
                "先手の持駒：金",
                "先手：A",
                "後手：B",
                "後手番",
                "手数----指手--",
                "1 △５二玉(51)",
            ].join("\n"),
        );
        expect(result.startSfen).toBe("4k4/9/9/9/9/9/9/9/4K4 w G 1");
        expect(result.moves).toEqual(["5a5b"]);
    });

    it("指し手のあとに書かれた局面図は開始局面にしない", () => {
        const result = parseKif(
            [
                "手合割：平手",
                "手数----指手--",
                "1 ７六歩(77)",
                "まで1手で中断",
                "後手の持駒：なし",
                ...board,
                "先手の持駒：なし",
            ].join("\n"),
        );
        expect(result.startSfen).toBe("startpos");
        expect(result.moves).toEqual(["7g7f"]);
    });

    it("持ち駒の枚数 0 は読めない欄として断る", () => {
        const result = parseKif(
            ["後手の持駒：歩0", ...board, "先手の持駒：なし", "1 ５八玉(59)"].join("\n"),
        );
        expect(result.success).toBe(false);
    });
});

describe("parseKif の局面図（BOD）の筋の番号", () => {
    it("半角で書いた筋の番号の行があっても、局面図を読む", () => {
        const result = parseKif(
            [
                "後手の持駒：なし",
                "  9  8  7  6  5  4  3  2  1",
                "+---------------------------+",
                "| ・ ・ ・ ・v玉 ・ ・ ・ ・|一",
                ...["二", "三", "四", "五", "六", "七", "八"].map(
                    (rank) => `| ・ ・ ・ ・ ・ ・ ・ ・ ・|${rank}`,
                ),
                "| ・ ・ ・ ・ 玉 ・ ・ ・ ・|九",
                "+---------------------------+",
                "先手の持駒：なし",
                "1 ５八玉(59)",
            ].join("\n"),
        );
        expect(result.startSfen).toBe("4k4/9/9/9/9/9/9/9/4K4 b - 1");
    });
});

describe("parseKif の区切り行の無い KIF と局面図", () => {
    it("半角の筋や番号の無い指し手のあとの局面図を開始局面にしない", () => {
        const board = [
            "後手の持駒：なし",
            "| ・ ・ ・ ・v玉 ・ ・ ・ ・|一",
            ...["二", "三", "四", "五", "六", "七", "八"].map(
                (rank) => `| ・ ・ ・ ・ ・ ・ ・ ・ ・|${rank}`,
            ),
            "| ・ ・ ・ ・ 玉 ・ ・ ・ ・|九",
            "先手の持駒：なし",
        ];
        for (const first of ["1 7六歩(77)", "７六歩(77)"]) {
            const result = parseKif(["手合割：平手", first, ...board].join("\n"));
            expect(result.startSfen).toBe("startpos");
            expect(result.moves).toEqual(["7g7f"]);
        }
    });
});

describe("parseKif の ShogiHome 形式の探索の情報", () => {
    it("評価値・詰み・深さと、指した後の局面からの読み筋（移動元付き）を読む", () => {
        const result = parseKif(
            [
                "手合割：平手",
                "手数----指手---------消費時間--",
                "   1 ▲７六歩(77)   ( 0:01/00:00:01)",
                "**評価値=50",
                "**読み筋=△３四歩(33)▲２二角成(88)△同　銀(31)",
                "**深さ=20",
                "**ノード数=1000",
                "   2 △３四歩(33)   ( 0:01/00:00:01)",
                "**評価値=-30.4",
                "   3 ▲２二角成(88)   ( 0:01/00:00:02)",
                "**詰み=後手勝ち:5手",
                "**評価値=-1200",
                // 読み筋の 1 手目の「同」は、コメントを付けた手（３手目）の移動先。
                "**読み筋=△同　銀(31)▲４五角打",
                "   4 △同　銀(31)   ( 0:01/00:00:02)",
                "**詰み=先手勝ち",
            ].join("\n"),
        );
        expect(result.moves).toEqual(["7g7f", "3c3d", "8h2b+", "3a2b"]);
        expect(result.moveData[0]).toMatchObject({
            evalCp: 50,
            depth: 20,
            pv: ["3c3d", "8h2b+", "3a2b"],
        });
        expect(result.moveData[1].evalCp).toBe(-30);
        // 詰みがあれば、併記された評価値は持たない。
        expect(result.moveData[2]).toMatchObject({ evalMate: -5, pv: ["3a2b", "B*4e"] });
        expect(result.moveData[2].evalCp).toBeUndefined();
        expect(result.moveData[3].evalMate).toBe(Infinity);
    });

    it("ShogiHome が書く移動元なしの読み筋を局面に照らして読む", () => {
        const result = parseKif(
            [
                "手合割：平手",
                "1 ７六歩(77)",
                "**評価値=10",
                "**読み筋=△３四歩▲２二角成△同　銀▲４五角",
                "2 ３四歩(33)",
                "3 ６八銀(79)",
                "4 ７二銀(71)",
                // ５八の金は 6九・4九 の 2 枚が動けるので「右」で決める。
                "**読み筋=▲５八金右",
            ].join("\n"),
        );
        // 持ち駒の角は、盤上に動ける角が無いので「打」が無くても打つ手として読む。
        expect(result.moveData[0].pv).toEqual(["3c3d", "8h2b+", "3a2b", "B*4e"]);
        expect(result.moveData[3].pv).toEqual(["4i5h"]);
    });

    it("指せない手・紛れの残る手の手前で読み筋を打ち切る", () => {
        const result = parseKif(
            [
                "手合割：平手",
                "1 ７六歩(77)",
                "**読み筋=△３四歩(33)▲７六歩(78)",
                "2 ３四歩(33)",
                "3 ６八銀(79)",
                "4 ７二銀(71)",
                "**読み筋=▲５八金",
            ].join("\n"),
        );
        expect(result.moveData[0].pv).toEqual(["3c3d"]);
        expect(result.moveData[3].pv).toBeUndefined();
    });

    it("本譜にパスがあっても、その後の手の読み筋を読む", () => {
        const result = parseKif(
            ["手合割：平手", "1 パス", "**読み筋=△３四歩", "2 ３四歩(33)", "**読み筋=▲７六歩"].join(
                "\n",
            ),
        );
        expect(result.moves).toEqual(["pass", "3c3d"]);
        expect(result.moveData[0].pv).toEqual(["3c3d"]);
        expect(result.moveData[1].pv).toEqual(["7g7f"]);
    });

    it("ramu 自身の評価値コメントと ShogiHome 形式が混ざっていても両方読む", () => {
        const result = parseKif(
            [
                "手合割：平手",
                "1 ７六歩(77)",
                "*評価値=+40 (深さ12)",
                "2 ３四歩(33)",
                "**評価値=-20",
            ].join("\n"),
        );
        expect(result.moveData[0]).toMatchObject({ evalCp: 40, depth: 12 });
        expect(result.moveData[1].evalCp).toBe(-20);
    });
});

describe("KIF の変化", () => {
    it.each(["変化：-1手", "変化：abc手", "変化:"])("壊れた変化見出し %j を断る", (header) => {
        const result = parseKif(["1 ７六歩(77)", header, "2 ８四歩(83)"].join("\n"));
        expect(result).toMatchObject({
            success: false,
            moves: [],
            error: expect.stringContaining(header),
        });
    });

    it.each([false, true])("変化つき KIF の本譜の欠番を断る (strictMoves=%s)", (strictMoves) => {
        const result = parseKif("1 ７六歩(77)\n3 ３四歩(33)\n\n変化：3手\n3 ８四歩(83)", {
            strictMoves,
        });
        expect(result).toMatchObject({
            success: false,
            moves: [],
            error: expect.stringContaining("3 ３四歩(33)"),
        });
    });

    it("変化のない KIF は欠番があっても指し手を読む", () => {
        expect(parseKif("1 ７六歩(77)\n3 ３四歩(33)", { strictMoves: true })).toMatchObject({
            success: true,
            moves: ["7g7f", "3c3d"],
        });
    });

    it("途中の手数から始まる本譜も、手数が連続していれば変化を読む", () => {
        const result = parseKif("23 ７六歩(77)\n24 ３四歩(33)\n変化：24手\n24 ８四歩(83)");
        expect(result).toMatchObject({
            success: true,
            moves: ["7g7f", "3c3d"],
            variations: [{ parentMoveIndex: 0, moveData: [{ usiMove: "8c8d" }] }],
        });
    });

    it("未対応の解析行を本譜にも変化にもコメントとして付けない", () => {
        const result = parseKif(
            [
                "1 ７六歩(77)",
                "*#評価値=123",
                "**解析データ",
                "2 ３四歩(33)",
                "",
                "変化：2手",
                "2 ８四歩(83)",
                "**評価値=不明",
                "*#評価値=-123",
                "*変化のコメント",
                "**評価値=40",
            ].join("\n"),
        );
        expect(result.success).toBe(true);
        expect(result.moveData[0].comment).toBeUndefined();
        expect(result.variations?.[0].moveData[0]).toMatchObject({
            comment: "変化のコメント",
            evalCp: 40,
        });
    });

    it.each(["", " +"])("変化の印 %j に関係なく評価値とコメントを各手に付ける", (marker) => {
        const result = parseKif(
            [
                "1 ７六歩(77)",
                "*本譜の初手",
                `2 ３四歩(33) ( 0:05/00:00:05)${marker}`,
                "**評価値=-42",
                "",
                "変化：2手",
                "2 ８四歩(83)",
                "**評価値=125",
                "*変化の手",
                "*コメントの続き",
                "**読み筋=▲２六歩(27)",
                "3 ２六歩(27)",
                "**評価値=130",
            ].join("\n"),
            { strictMoves: true },
        );
        expect(result).toMatchObject({
            success: true,
            moves: ["7g7f", "3c3d"],
            moveData: [
                { usiMove: "7g7f", comment: "本譜の初手" },
                { usiMove: "3c3d", elapsedMs: 5000, evalCp: -42 },
            ],
            variations: [
                {
                    parentMoveIndex: 0,
                    moveData: [
                        {
                            usiMove: "8c8d",
                            evalCp: 125,
                            comment: "変化の手\nコメントの続き",
                            pv: ["2g2f"],
                        },
                        { usiMove: "2g2f", evalCp: 130 },
                    ],
                },
            ],
        });
    });

    it("入れ子と同じ手数の変化を、その手数が最後に出た手の兄弟にする", () => {
        const result = parseKif(
            [
                "1 ７六歩(77)",
                "2 ３四歩(33)",
                "3 ２六歩(27)",
                "4 ８四歩(83)",
                "",
                "変化：2手",
                "2 ８四歩(83)",
                "3 ２六歩(27)",
                "4 ８五歩(84)",
                "",
                "変化：3手",
                "3 ６六歩(67)",
                "",
                "変化：4手",
                "4 ３四歩(33)",
                "",
                "変化：4手",
                "4 ４四歩(43)",
                "",
                "変化：2手",
                "2 ４四歩(43)",
            ].join("\n"),
        );
        expect(result.success).toBe(true);
        expect(result.variations?.map(({ parentMoveIndex }) => parentMoveIndex)).toEqual([
            0, 4, 5, 5, 0,
        ]);
    });

    it("変化の先頭の「同」は分岐元の直前手の移動先を指す", () => {
        const result = parseKif(
            [
                "1 ２六歩(27)",
                "2 ８四歩(83)",
                "3 ２五歩(26)",
                "4 ８五歩(84)",
                "5 ２四歩(25)",
                "6 ６二銀(71)",
                "",
                "変化：6手",
                "6 同　歩(23)",
            ].join("\n"),
        );
        expect(result).toMatchObject({
            success: true,
            variations: [{ parentMoveIndex: 4, moveData: [{ usiMove: "2c2d" }] }],
        });
    });

    it("変化の印がある成りの手を USI の成りとして読む", () => {
        expect(parseKif("1 ２二角成(88) +", { strictMoves: true }).moves).toEqual(["8h2b+"]);
    });

    it("分岐元のない変化を断る", () => {
        expect(parseKif("1 ７六歩(77)\n\n変化：3手\n3 ２六歩(27)")).toMatchObject({
            success: false,
            error: expect.stringContaining("変化の分岐元が見つかりません"),
        });
    });
});
