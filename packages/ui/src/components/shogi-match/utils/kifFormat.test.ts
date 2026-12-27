import type { BoardState, Piece, PieceType, Square } from "@shogi/app-core";
import { createInitialBoard } from "@shogi/app-core";
import { createTranslator, loadCatalog, setActiveTranslator } from "@shogi/i18n";
import { installSourceTranslatorForTests } from "@shogi/i18n/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
    convertMovesToKif,
    decodeEvalMateFromWire,
    decodeSnapshotEvalMateReviver,
    encodeEvalMateForWire,
    encodeSnapshotEvalMateReplacer,
    evalLevelText,
    evalToY,
    exportToKifString,
    formatEval,
    formatMateDistance,
    formatMateScore,
    formatMoveSimple,
    formatMoveToKif,
    formatRejectedMove,
    formatUsiMateScore,
    getEvalTooltipInfo,
    getPieceName,
    MATE_WITHOUT_PLY,
    MATE_WITHOUT_PLY_WIRE,
    parseToSquare,
    squareToKanji,
} from "./kifFormat";
import { parseKif } from "./kifParser";

// テスト用のヘルパー: 空の盤面を作成
function createEmptyBoard(): BoardState {
    const squares: Square[] = [];
    for (let file = 1; file <= 9; file++) {
        for (const rank of ["a", "b", "c", "d", "e", "f", "g", "h", "i"]) {
            squares.push(`${file}${rank}` as Square);
        }
    }
    return Object.fromEntries(squares.map((sq) => [sq, null])) as BoardState;
}

// テスト用のヘルパー: 駒を配置
function placePiece(
    board: BoardState,
    square: Square,
    owner: "sente" | "gote",
    type: PieceType,
    promoted?: boolean,
): BoardState {
    return {
        ...board,
        [square]: { owner, type, promoted } as Piece,
    };
}

describe("squareToKanji", () => {
    it("5e を ５五 に変換する", () => {
        expect(squareToKanji("5e")).toBe("５五");
    });

    it("7g を ７七 に変換する", () => {
        expect(squareToKanji("7g")).toBe("７七");
    });

    it("1a を １一 に変換する", () => {
        expect(squareToKanji("1a")).toBe("１一");
    });

    it("9i を ９九 に変換する", () => {
        expect(squareToKanji("9i")).toBe("９九");
    });

    it("7f を ７六 に変換する", () => {
        expect(squareToKanji("7f")).toBe("７六");
    });
});

describe("parseToSquare", () => {
    it("通常移動から移動先を取得する", () => {
        expect(parseToSquare("7g7f")).toBe("7f");
        expect(parseToSquare("3c3d")).toBe("3d");
    });

    it("成り移動から移動先を取得する", () => {
        expect(parseToSquare("8h2b+")).toBe("2b");
    });

    it("駒打ちから移動先を取得する", () => {
        expect(parseToSquare("P*5e")).toBe("5e");
        expect(parseToSquare("G*4b")).toBe("4b");
    });

    it("無効な入力には undefined を返す", () => {
        expect(parseToSquare("")).toBeUndefined();
        expect(parseToSquare("7g")).toBeUndefined();
    });
});

describe("getPieceName", () => {
    it("歩の名前を取得する", () => {
        expect(getPieceName("P", false)).toBe("歩");
        expect(getPieceName("P", true)).toBe("と");
    });

    it("香の名前を取得する", () => {
        expect(getPieceName("L", false)).toBe("香");
        expect(getPieceName("L", true)).toBe("成香");
    });

    it("桂の名前を取得する", () => {
        expect(getPieceName("N", false)).toBe("桂");
        expect(getPieceName("N", true)).toBe("成桂");
    });

    it("銀の名前を取得する", () => {
        expect(getPieceName("S", false)).toBe("銀");
        expect(getPieceName("S", true)).toBe("成銀");
    });

    it("金の名前を取得する", () => {
        expect(getPieceName("G", false)).toBe("金");
    });

    it("角の名前を取得する", () => {
        expect(getPieceName("B", false)).toBe("角");
        expect(getPieceName("B", true)).toBe("馬");
    });

    it("飛の名前を取得する", () => {
        expect(getPieceName("R", false)).toBe("飛");
        expect(getPieceName("R", true)).toBe("龍");
    });

    it("玉の名前を取得する", () => {
        expect(getPieceName("K", false)).toBe("玉");
    });
});

describe("formatMoveToKif", () => {
    it("先手の歩の移動を変換する", () => {
        const board = placePiece(createEmptyBoard(), "7g", "sente", "P");
        expect(formatMoveToKif("7g7f", "sente", board)).toBe("▲７六歩(77)");
    });

    it("後手の歩の移動を変換する", () => {
        const board = placePiece(createEmptyBoard(), "3c", "gote", "P");
        expect(formatMoveToKif("3c3d", "gote", board)).toBe("△３四歩(33)");
    });

    it("成り移動を変換する", () => {
        const board = placePiece(createEmptyBoard(), "8h", "sente", "B");
        expect(formatMoveToKif("8h2b+", "sente", board)).toBe("▲２二角成(88)");
    });

    it("KIF では成らない手に不成を書かない（柿木形式）", () => {
        const board = placePiece(createEmptyBoard(), "8h", "sente", "B");
        expect(formatMoveToKif("8h2b", "sente", board)).toBe("▲２二角(88)");
    });

    it("駒打ちを変換する", () => {
        const board = createEmptyBoard();
        expect(formatMoveToKif("P*5e", "sente", board)).toBe("▲５五歩打");
        expect(formatMoveToKif("G*4b", "gote", board)).toBe("△４二金打");
    });

    it("同の表記を使用する", () => {
        // 直前の手が7fへの移動で、今回も7fへ移動する場合（駒を取る）
        const board = placePiece(createEmptyBoard(), "8f", "gote", "P");
        // 直前の手が7fへの移動だった場合、今回7fへ移動すると「同」になる
        expect(formatMoveToKif("8f7f", "gote", board, "7f" as Square)).toBe("△同　歩(86)");
    });

    it("成り駒の移動を変換する", () => {
        const board = placePiece(createEmptyBoard(), "5e", "sente", "B", true);
        expect(formatMoveToKif("5e4d", "sente", board)).toBe("▲４四馬(55)");
    });

    it("盤面に駒がない場合はUSI形式をそのまま返す", () => {
        const board = createEmptyBoard();
        expect(formatMoveToKif("7g7f", "sente", board)).toBe("▲7g7f");
    });
});

describe("formatMoveSimple", () => {
    it("先手の歩の移動を変換する（☗記号、半角数字）", () => {
        const board = placePiece(createEmptyBoard(), "7g", "sente", "P");
        expect(formatMoveSimple("7g7f", "sente", board)).toBe("☗7六歩(77)");
    });

    it("後手の歩の移動を変換する（☖記号、半角数字）", () => {
        const board = placePiece(createEmptyBoard(), "3c", "gote", "P");
        expect(formatMoveSimple("3c3d", "gote", board)).toBe("☖3四歩(33)");
    });

    it("成り移動を変換する", () => {
        const board = placePiece(createEmptyBoard(), "8h", "sente", "B");
        expect(formatMoveSimple("8h2b+", "sente", board)).toBe("☗2二角成(88)");
    });

    it("盤上の同じ駒が動けない升への駒打ちには打を付けない（連盟の表記）", () => {
        const board = createEmptyBoard();
        expect(formatMoveSimple("P*5e", "sente", board)).toBe("☗5五歩");
        expect(formatMoveSimple("G*4b", "gote", board)).toBe("☖4二金");
    });

    it("同の表記を使用する", () => {
        const board = placePiece(createEmptyBoard(), "8f", "gote", "P");
        expect(formatMoveSimple("8f7f", "gote", board, "7f" as Square)).toBe("☖同　歩(86)");
    });

    it("成り駒の移動を変換する", () => {
        const board = placePiece(createEmptyBoard(), "5e", "sente", "B", true);
        expect(formatMoveSimple("5e4d", "sente", board)).toBe("☗4四馬(55)");
    });

    it("盤面に駒がない場合はUSI形式をそのまま返す", () => {
        const board = createEmptyBoard();
        expect(formatMoveSimple("7g7f", "sente", board)).toBe("☗7g7f");
    });

    it("同じ移動先へ同じ駒が動けるときは、相対表記を移動元の前に付ける", () => {
        const board = createInitialBoard();
        expect(formatMoveSimple("6i5h", "sente", board)).toBe("☗5八金左(69)");
        expect(formatMoveSimple("4i5h", "sente", board)).toBe("☗5八金右(49)");
        expect(formatMoveSimple("6i7h", "sente", board)).toBe("☗7八金(69)");
    });

    it("相対表記は「同」や成りとも並ぶ", () => {
        let board = placePiece(createEmptyBoard(), "9d", "sente", "S");
        board = placePiece(board, "8d", "sente", "S");
        board = placePiece(board, "8b", "sente", "S");
        expect(formatMoveSimple("8d9c+", "sente", board, "9c" as Square)).toBe("☗同　銀右上成(84)");
    });

    it("成れる手で成らなかったときは不成を付け、成れない手には付けない", () => {
        const board = placePiece(createEmptyBoard(), "3d", "sente", "S");
        expect(formatMoveSimple("3d2c", "sente", board)).toBe("☗2三銀不成(34)");
        expect(formatMoveSimple("3d2c+", "sente", board)).toBe("☗2三銀成(34)");
        expect(formatMoveSimple("3d3e", "sente", board)).toBe("☗3五銀(34)");
        const gote = placePiece(createEmptyBoard(), "7f", "gote", "S");
        expect(formatMoveSimple("7f8g", "gote", gote)).toBe("☖8七銀不成(76)");
        const gold = placePiece(createEmptyBoard(), "3d", "sente", "G");
        expect(formatMoveSimple("3d3c", "sente", gold)).toBe("☗3三金(34)");
    });

    it("盤上の駒が動ける升への駒打ちは打、盤上の駒の移動には何も付けない", () => {
        const board = placePiece(createEmptyBoard(), "8d", "sente", "S");
        expect(formatMoveSimple("S*7e", "sente", board)).toBe("☗7五銀打");
        expect(formatMoveSimple("S*7d", "sente", board)).toBe("☗7四銀");
        expect(formatMoveSimple("8d7e", "sente", board)).toBe("☗7五銀(84)");
    });
});

describe("formatEval", () => {
    it("正の評価値をフォーマットする", () => {
        expect(formatEval(50)).toBe("+50");
        expect(formatEval(150)).toBe("+150");
        expect(formatEval(1000)).toBe("+1000");
    });

    it("負の評価値をフォーマットする", () => {
        expect(formatEval(-50)).toBe("-50");
        expect(formatEval(-150)).toBe("-150");
    });

    it("0の評価値をフォーマットする", () => {
        expect(formatEval(0)).toBe("+0");
    });

    it.each([
        [7, "☗詰み7手", "sente"],
        [-11, "☖詰み11手", "gote"],
        [0, "☗詰み", "sente"],
        [-0, "☖詰み", "gote"],
        [MATE_WITHOUT_PLY, "☗詰み", "sente"],
        [-MATE_WITHOUT_PLY, "☖詰み", "gote"],
    ] as const)("mate %s は評価値とツールチップで同じ表記にする", (score, text, advantage) => {
        expect(formatEval(100, score, 2)).toBe(text);
        expect(getEvalTooltipInfo(100, score, 2, 20)).toEqual({
            description: text,
            detail: "",
            advantage,
            depthText: "深さ20",
        });
    });

    it.each([
        [99, "互角", "互角"],
        [100, "☗やや有利", "☗先手やや有利"],
        [-300, "☖有利", "☖後手有利"],
        [600, "☗優勢", "☗先手優勢"],
        [-1000, "☖勝勢", "☖後手勝勢"],
    ])("%s の大きさは「%s」。有利な側の名前まで書くと「%s」", (value, short, named) => {
        expect(evalLevelText(value)).toBe(short);
        expect(getEvalTooltipInfo(value)?.description).toBe(named);
    });

    describe("英語の表示", () => {
        beforeAll(async () => {
            setActiveTranslator(createTranslator("en", await loadCatalog("en")));
        });
        afterAll(() => installSourceTranslatorForTests());

        it.each([
            [7, "mate 7"],
            [-11, "mate -11"],
            [0, "mate 0"],
            [-0, "mate -0"],
            [MATE_WITHOUT_PLY, "mate +"],
            [-MATE_WITHOUT_PLY, "mate -"],
        ])("詰み %s は従来の mate の表記のまま", (score, text) => {
            expect(formatMateScore(score)).toBe(text);
            expect(formatMateDistance(score)).toBe(text);
        });
    });

    it.each([
        [7, "詰み7手"],
        [-11, "詰み11手"],
        [-0, "詰み"],
        [MATE_WITHOUT_PLY, "詰み"],
    ])("印を別に置く欄の詰み %s は印を付けない", (score, text) => {
        expect(formatMateDistance(score)).toBe(text);
    });

    it.each([
        [7, "mate 7"],
        [-11, "mate -11"],
        [-0, "mate -0"],
        [MATE_WITHOUT_PLY, "mate +"],
        [-MATE_WITHOUT_PLY, "mate -"],
    ])("エンジンのログの詰み %s は表示言語に依らず USI の表記", (score, text) => {
        expect(formatUsiMateScore(score)).toBe(text);
    });

    it("無効な mate 値は cp にフォールバックする", () => {
        expect(formatEval(50, Number.NaN)).toBe("+50");
    });

    it("undefined の場合は空文字を返す", () => {
        expect(formatEval(undefined, undefined)).toBe("");
        expect(formatEval()).toBe("");
    });
});

describe("evalToY", () => {
    const height = 100;

    it("0の評価値は中央に位置する", () => {
        expect(evalToY(0, null, height)).toBe(50);
    });

    it("正の評価値は上半分に位置する", () => {
        const y = evalToY(1000, null, height);
        expect(y).toBeLessThan(50);
        expect(y).toBeGreaterThan(0);
    });

    it("負の評価値は下半分に位置する", () => {
        const y = evalToY(-1000, null, height);
        expect(y).toBeGreaterThan(50);
        expect(y).toBeLessThan(100);
    });

    it("最大評価値は上端付近に位置する", () => {
        const y = evalToY(2000, null, height);
        expect(y).toBeLessThanOrEqual(10);
    });

    it("最小評価値は下端付近に位置する", () => {
        const y = evalToY(-2000, null, height);
        expect(y).toBeGreaterThanOrEqual(90);
    });

    it("詰み（勝ち）は上端付近に位置する", () => {
        const y = evalToY(null, 3, height);
        expect(y).toBe(4);
    });

    it("詰み（負け）は下端付近に位置する", () => {
        const y = evalToY(null, -3, height);
        expect(y).toBe(96);
    });

    it("未計算は中央に位置する", () => {
        expect(evalToY(null, null, height)).toBe(50);
        expect(evalToY(undefined, undefined, height)).toBe(50);
    });
});

describe("convertMovesToKif", () => {
    it("Western表示だけ切り替え、KIFとUSIは変えない", () => {
        const board = createInitialBoard();
        const japanese = convertMovesToKif(["7g7f"], [board]);
        const western = convertMovesToKif(["7g7f"], [board], undefined, "sente", "western");
        expect(western[0].displayText).toBe("☗ P-76");
        expect(western[0].kifText).toBe(japanese[0].kifText);
        expect(western[0].usiMove).toBe("7g7f");
        expect(exportToKifString(western, [board])).toBe(exportToKifString(japanese, [board]));
    });

    it("複数の指し手を変換する", () => {
        const board1 = placePiece(createEmptyBoard(), "7g", "sente", "P");
        const board2 = placePiece(createEmptyBoard(), "3c", "gote", "P");
        const board3 = placePiece(createEmptyBoard(), "2g", "sente", "P");

        const moves = ["7g7f", "3c3d", "2g2f"];
        const boardHistory = [board1, board2, board3];

        const result = convertMovesToKif(moves, boardHistory);

        expect(result).toHaveLength(3);
        expect(result[0]).toMatchObject({
            ply: 1,
            kifText: "▲７六歩(77)",
            displayText: "☗7六歩(77)",
            usiMove: "7g7f",
        });
        expect(result[1]).toMatchObject({
            ply: 2,
            kifText: "△３四歩(33)",
            displayText: "☖3四歩(33)",
            usiMove: "3c3d",
        });
        expect(result[2]).toMatchObject({
            ply: 3,
            kifText: "▲２六歩(27)",
            displayText: "☗2六歩(27)",
            usiMove: "2g2f",
        });
    });

    it("評価値を含めて変換する", () => {
        const board1 = placePiece(createEmptyBoard(), "7g", "sente", "P");

        const moves = ["7g7f"];
        const boardHistory = [board1];
        const evalMap = new Map([[1, { scoreCp: 50, depth: 20 }]]);

        const result = convertMovesToKif(moves, boardHistory, evalMap);

        expect(result[0]).toMatchObject({
            ply: 1,
            kifText: "▲７六歩(77)",
            displayText: "☗7六歩(77)",
            evalCp: 50,
            depth: 20,
        });
    });

    it("同の表記を正しく使用する", () => {
        // 7g7f の後に同じ7f に駒が移動するケース
        const board1 = placePiece(createEmptyBoard(), "7g", "sente", "P");
        const board2 = placePiece(createEmptyBoard(), "7f", "gote", "P"); // 7fに歩がある状態

        const moves = ["7g7f", "7f7e"]; // ←実際には不自然な手順だがテスト用
        const boardHistory = [board1, board2];

        const result = convertMovesToKif(moves, boardHistory);

        expect(result[0].kifText).toBe("▲７六歩(77)");
        expect(result[0].displayText).toBe("☗7六歩(77)");
        // 直前の移動先は7fなので、7f からの移動は「同」にならない
        // （移動先が同じ場合のみ「同」になる）
        expect(result[1].kifText).toBe("△７五歩(76)");
        expect(result[1].displayText).toBe("☖7五歩(76)");
    });
});

describe("convertMovesToKif with multiPV", () => {
    it("KifuNode.multiPvEvals が KifMove.multiPvEvals に変換される", () => {
        const board1 = placePiece(createEmptyBoard(), "7g", "sente", "P");

        const moves = ["7g7f"];
        const boardHistory = [board1];
        const evalMap = new Map([
            [
                1,
                {
                    scoreCp: 100,
                    depth: 20,
                    multiPvEvals: [
                        { scoreCp: 100, depth: 20, pv: ["3c3d"] },
                        { scoreCp: 50, depth: 20, pv: ["8c8d"] },
                    ],
                },
            ],
        ]);

        const result = convertMovesToKif(moves, boardHistory, evalMap);

        expect(result[0].multiPvEvals).toHaveLength(2);
        expect(result[0].multiPvEvals?.[0]).toMatchObject({
            multipv: 1,
            evalCp: 100,
            depth: 20,
            pv: ["3c3d"],
        });
        expect(result[0].multiPvEvals?.[1]).toMatchObject({
            multipv: 2,
            evalCp: 50,
            depth: 20,
            pv: ["8c8d"],
        });
    });

    it("multiPvEvals が空の場合は undefined になる", () => {
        const board1 = placePiece(createEmptyBoard(), "7g", "sente", "P");

        const moves = ["7g7f"];
        const boardHistory = [board1];
        const evalMap = new Map([
            [
                1,
                {
                    scoreCp: 100,
                    depth: 20,
                    multiPvEvals: [],
                },
            ],
        ]);

        const result = convertMovesToKif(moves, boardHistory, evalMap);

        expect(result[0].multiPvEvals).toBeUndefined();
    });

    it("multiPvEvals がない場合でも eval から単一PVとして扱える", () => {
        const board1 = placePiece(createEmptyBoard(), "7g", "sente", "P");

        const moves = ["7g7f"];
        const boardHistory = [board1];
        const evalMap = new Map([
            [
                1,
                {
                    scoreCp: 100,
                    depth: 20,
                    pv: ["3c3d"],
                },
            ],
        ]);

        const result = convertMovesToKif(moves, boardHistory, evalMap);

        // multiPvEvalsがなくても、evalCp/pv は設定される（後方互換性）
        expect(result[0].evalCp).toBe(100);
        expect(result[0].pv).toEqual(["3c3d"]);
        expect(result[0].multiPvEvals).toBeUndefined();
    });

    it("各PVの evalCp, evalMate, depth, pv が正しく変換される", () => {
        const board1 = placePiece(createEmptyBoard(), "7g", "sente", "P");

        const moves = ["7g7f"];
        const boardHistory = [board1];
        const evalMap = new Map([
            [
                1,
                {
                    scoreCp: 100,
                    depth: 20,
                    multiPvEvals: [
                        { scoreCp: 100, depth: 20, pv: ["3c3d", "2g2f"] },
                        { scoreMate: 5, depth: 18, pv: ["8c8d"] },
                        { scoreCp: -50, depth: 15 },
                    ],
                },
            ],
        ]);

        const result = convertMovesToKif(moves, boardHistory, evalMap);

        expect(result[0].multiPvEvals).toHaveLength(3);
        expect(result[0].multiPvEvals?.[0]).toMatchObject({
            multipv: 1,
            evalCp: 100,
            evalMate: undefined,
            depth: 20,
            pv: ["3c3d", "2g2f"],
        });
        expect(result[0].multiPvEvals?.[1]).toMatchObject({
            multipv: 2,
            evalCp: undefined,
            evalMate: 5,
            depth: 18,
            pv: ["8c8d"],
        });
        expect(result[0].multiPvEvals?.[2]).toMatchObject({
            multipv: 3,
            evalCp: -50,
            depth: 15,
        });
        expect(result[0].multiPvEvals?.[2]?.pv).toBeUndefined();
    });

    it("スパース配列のmultiPvEvalsを正しく変換する（undefinedをスキップ）", () => {
        const board1 = placePiece(createEmptyBoard(), "7g", "sente", "P");

        const moves = ["7g7f"];
        const boardHistory = [board1];
        // インデックス0がundefined、インデックス1に値がある（multipv=2のみ設定された状態）
        const evalMap = new Map([
            [
                1,
                {
                    scoreCp: 50,
                    depth: 20,
                    multiPvEvals: [undefined, { scoreCp: 50, depth: 20, pv: ["8c8d"] }],
                },
            ],
        ]);

        const result = convertMovesToKif(moves, boardHistory, evalMap);

        // undefinedはスキップされるので、1つだけ
        expect(result[0].multiPvEvals).toHaveLength(1);
        expect(result[0].multiPvEvals?.[0]).toMatchObject({
            multipv: 2, // インデックス1なのでmultipv=2
            evalCp: 50,
            depth: 20,
            pv: ["8c8d"],
        });
    });
});

describe("exportToKifString", () => {
    const buildSingleMoveExport = (startSfen?: string) => {
        const board = placePiece(createEmptyBoard(), "7g", "sente", "P");
        const kifMoves = [
            {
                ply: 1,
                kifText: "dummy",
                displayText: "dummy",
                usiMove: "7g7f",
                elapsedMs: 0,
            },
        ];
        return exportToKifString(kifMoves, [board], { startSfen });
    };

    it("開始局面が平手の場合は開始局面行を省略する", () => {
        const result = buildSingleMoveExport("startpos");
        expect(result).not.toContain("開始局面：");
    });

    it("開始局面が平手SFENの場合は開始局面行を省略する", () => {
        const result = buildSingleMoveExport(
            "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1",
        );
        expect(result).not.toContain("開始局面：");
    });

    it("開始局面が平手以外なら開始局面行を出力する", () => {
        const result = buildSingleMoveExport(
            "sfen lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPP1/1B5R1/LNSGKGSNL b - 1",
        );
        expect(result).toContain(
            "開始局面：lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPP1/1B5R1/LNSGKGSNL b - 1",
        );
    });

    it("開始局面が平手以外なら手合割を平手と書かず、読み込むと同じ開始局面に戻る", () => {
        const startSfen = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPP1/1B5R1/LNSGKGSNL b - 1";
        const result = buildSingleMoveExport(startSfen);

        expect(result).toContain("手合割：その他");
        expect(parseKif(result)).toMatchObject({ startSfen, moves: ["7g7f"] });
    });

    it("開始局面が平手なら手合割は平手のまま", () => {
        expect(buildSingleMoveExport("startpos")).toContain("手合割：平手");
        expect(buildSingleMoveExport()).toContain("手合割：平手");
    });

    it("評価値つきで書き出して読み込み直しても、評価値と詰み手数が変わらない", () => {
        const board = placePiece(createEmptyBoard(), "7g", "sente", "P");
        const evals = [
            { evalCp: 150 },
            { evalCp: -80 },
            { evalCp: 0 },
            { evalCp: 5 },
            { evalCp: 31234, depth: 24 },
            { evalMate: 3 },
            { evalMate: -5 },
        ];
        const kifMoves = evals.map((entry, index) => ({
            ply: index + 1,
            kifText: "dummy",
            displayText: "dummy",
            usiMove: "7g7f",
            elapsedMs: 0,
            ...entry,
        }));
        const text = exportToKifString(
            kifMoves,
            kifMoves.map(() => board),
            { includeEval: true, startSfen: "startpos" },
        );

        const parsed = parseKif(text);

        expect(parsed.moveData).toHaveLength(evals.length);
        expect(
            parsed.moveData.map(({ evalCp, evalMate, depth }) => ({ evalCp, evalMate, depth })),
        ).toEqual(
            evals.map((entry) => ({
                evalCp: undefined,
                evalMate: undefined,
                depth: undefined,
                ...entry,
            })),
        );
    });

    it("手数不明の詰みコメントは手数を出力しない", () => {
        const board = placePiece(createEmptyBoard(), "7g", "sente", "P");
        const result = exportToKifString(
            [
                {
                    ply: 1,
                    kifText: "dummy",
                    displayText: "dummy",
                    usiMove: "7g7f",
                    elapsedMs: 0,
                    evalMate: MATE_WITHOUT_PLY,
                },
                {
                    ply: 2,
                    kifText: "dummy",
                    displayText: "dummy",
                    usiMove: "3c3d",
                    elapsedMs: 0,
                    evalMate: -MATE_WITHOUT_PLY,
                },
            ],
            [board, board],
            { includeEval: true, startSfen: "startpos" },
        );

        expect(result).toContain("*評価値=詰み");
        expect(result).toContain("*評価値=被詰み");
        expect(result).not.toContain("詰Infinity手");
        expect(result).not.toContain("被詰Infinity手");
    });
});

describe("exportToKifString の終局", () => {
    const board = placePiece(placePiece(createEmptyBoard(), "7g", "sente", "P"), "3c", "gote", "P");
    const kifMoves = [
        { ply: 1, kifText: "", displayText: "", usiMove: "7g7f", elapsedMs: 0 },
        { ply: 2, kifText: "", displayText: "", usiMove: "3c3d", elapsedMs: 0 },
    ];

    it("最終手の次の手数に終局語を書き、続けて「まで N手で」の行を書く", () => {
        const text = exportToKifString(kifMoves, [board, board], {
            ending: { specialMove: "投了", summary: "後手の勝ち" },
        });

        expect(text.split("\n").slice(-3)).toEqual(["   3 投了", "まで2手で後手の勝ち", ""]);
    });

    it("終局語が無ければ「まで」の行だけを書く", () => {
        const text = exportToKifString(kifMoves, [board, board], {
            ending: { summary: "切断により先手の勝ち" },
        });

        expect(text.split("\n").slice(-2)).toEqual(["まで2手で切断により先手の勝ち", ""]);
    });

    it.each(["投了", "詰み", "切れ負け", "千日手", "中断", "反則勝ち", "反則負け"])(
        "終局語「%s」と「まで」の行は読み込むときに指し手にならない",
        (specialMove) => {
            const text = exportToKifString(kifMoves, [board, board], {
                startSfen: "startpos",
                ending: { specialMove, summary: "先手の勝ち" },
            });

            expect(parseKif(text, { strictMoves: true })).toMatchObject({
                success: true,
                moves: ["7g7f", "3c3d"],
            });
        },
    );
});

describe("evalMate wire encode/decode", () => {
    it("手数なし詰み ±Infinity を有限センチネル ±MATE_WITHOUT_PLY_WIRE に符号化する", () => {
        expect(encodeEvalMateForWire(MATE_WITHOUT_PLY)).toBe(MATE_WITHOUT_PLY_WIRE);
        expect(encodeEvalMateForWire(-MATE_WITHOUT_PLY)).toBe(-MATE_WITHOUT_PLY_WIRE);
    });

    it("有限の詰み手数と null はそのまま通す", () => {
        expect(encodeEvalMateForWire(3)).toBe(3);
        expect(encodeEvalMateForWire(-5)).toBe(-5);
        expect(encodeEvalMateForWire(0)).toBe(0);
        expect(encodeEvalMateForWire(null)).toBeNull();
    });

    it("予約センチネルと同値の有限入力は 1 手内側へ丸め復元時に詰みと誤認されない", () => {
        expect(encodeEvalMateForWire(MATE_WITHOUT_PLY_WIRE)).toBe(MATE_WITHOUT_PLY_WIRE - 1);
        expect(encodeEvalMateForWire(-MATE_WITHOUT_PLY_WIRE)).toBe(-(MATE_WITHOUT_PLY_WIRE - 1));
        // 丸めた値は有限のまま復元され ±Infinity にならない
        expect(decodeEvalMateFromWire(encodeEvalMateForWire(MATE_WITHOUT_PLY_WIRE))).toBe(
            MATE_WITHOUT_PLY_WIRE - 1,
        );
        expect(
            Number.isFinite(decodeEvalMateFromWire(encodeEvalMateForWire(MATE_WITHOUT_PLY_WIRE))),
        ).toBe(true);
    });

    it("ワイヤのセンチネルを ±Infinity に復元する", () => {
        expect(decodeEvalMateFromWire(MATE_WITHOUT_PLY_WIRE)).toBe(MATE_WITHOUT_PLY);
        expect(decodeEvalMateFromWire(-MATE_WITHOUT_PLY_WIRE)).toBe(-MATE_WITHOUT_PLY);
    });

    it("センチネル以外の有限値と null はそのまま復元する", () => {
        expect(decodeEvalMateFromWire(3)).toBe(3);
        expect(decodeEvalMateFromWire(-5)).toBe(-5);
        expect(decodeEvalMateFromWire(null)).toBeNull();
    });

    it("符号を保ったまま往復する (encode → decode)", () => {
        for (const value of [MATE_WITHOUT_PLY, -MATE_WITHOUT_PLY, 7, -7, 0, null]) {
            expect(decodeEvalMateFromWire(encodeEvalMateForWire(value))).toBe(value);
        }
    });
});

describe("snapshot evalMate wire replacer/reviver", () => {
    // entry 直下と multiPv 配下の両方に手数なし詰みを含む payload
    const draft = {
        entries: [
            {
                ply: 1,
                evalCp: null,
                evalMate: MATE_WITHOUT_PLY,
                multiPv: [
                    { multipv: 1, evalMate: MATE_WITHOUT_PLY },
                    { multipv: 2, evalMate: -MATE_WITHOUT_PLY },
                    { multipv: 3, evalCp: 120 },
                ],
            },
            { ply: 2, evalCp: 50, evalMate: 3, multiPv: null },
        ],
    };

    it("符号化した payload には Infinity ではなくセンチネルが載る", () => {
        const wire = JSON.parse(JSON.stringify(draft, encodeSnapshotEvalMateReplacer));
        expect(wire.entries[0].evalMate).toBe(MATE_WITHOUT_PLY_WIRE);
        expect(wire.entries[0].multiPv[0].evalMate).toBe(MATE_WITHOUT_PLY_WIRE);
        expect(wire.entries[0].multiPv[1].evalMate).toBe(-MATE_WITHOUT_PLY_WIRE);
        // 有限の evalMate と evalCp はそのまま
        expect(wire.entries[1].evalMate).toBe(3);
        expect(wire.entries[0].multiPv[2].evalCp).toBe(120);
    });

    it("entry / multiPv の全 evalMate が符号を保って往復する", () => {
        const encoded = JSON.stringify(draft, encodeSnapshotEvalMateReplacer);
        const decoded = JSON.parse(encoded, decodeSnapshotEvalMateReviver);
        expect(decoded.entries[0].evalMate).toBe(MATE_WITHOUT_PLY);
        expect(decoded.entries[0].multiPv[0].evalMate).toBe(MATE_WITHOUT_PLY);
        expect(decoded.entries[0].multiPv[1].evalMate).toBe(-MATE_WITHOUT_PLY);
        expect(decoded.entries[1].evalMate).toBe(3);
    });

    it("evalCp など evalMate 以外のフィールドには触れない", () => {
        expect(encodeSnapshotEvalMateReplacer("evalCp", MATE_WITHOUT_PLY_WIRE)).toBe(
            MATE_WITHOUT_PLY_WIRE,
        );
        expect(decodeSnapshotEvalMateReviver("evalCp", MATE_WITHOUT_PLY_WIRE)).toBe(
            MATE_WITHOUT_PLY_WIRE,
        );
    });

    it("evalMate が null のときは typeof ガードでそのままパススルーする", () => {
        expect(encodeSnapshotEvalMateReplacer("evalMate", null)).toBeNull();
        expect(decodeSnapshotEvalMateReviver("evalMate", null)).toBeNull();
    });
});

describe("convertMovesToKif: 後手番から始まる棋譜", () => {
    it("startTurn を渡すと 1 手目を後手の手として表示する", () => {
        const board = createInitialBoard();
        const afterFirst = { ...board, "3c": null, "3d": board["3c"] };
        const result = convertMovesToKif(["3c3d", "7g7f"], [board, afterFirst], undefined, "gote");
        expect(result.map((move) => move.displayText)).toEqual(["☖3四歩(33)", "☗7六歩(77)"]);
        expect(result.map((move) => move.ply)).toEqual([1, 2]);
    });

    it("startTurn を省くと従来どおり 1 手目は先手", () => {
        const board = createInitialBoard();
        const result = convertMovesToKif(["7g7f"], [board]);
        expect(result[0]?.displayText).toBe("☗7六歩(77)");
    });
});

describe("formatRejectedMove", () => {
    const position = { board: createInitialBoard(), turn: "gote" as const };

    it("移動元の駒で棋譜の表記にする", () => {
        expect(formatRejectedMove("1a9i", position)).toBe("☖9九香不成(11)");
    });

    it("移動元に駒が無ければ、移動先と移動元だけを示す", () => {
        expect(formatRejectedMove("5e5d+", position)).toBe("☖5四成(55)");
        expect(formatRejectedMove("5e7f", position, "7f" as Square)).toBe("☖同　(55)");
        expect(formatRejectedMove("P*5e", { ...position, turn: "sente" })).toBe("☗5五歩");
    });
});
