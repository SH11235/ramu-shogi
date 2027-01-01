import type { Hands, PositionState, Square } from "@shogi/app-core";
import { createInitialPositionState, listLegalMoves, parseStudySfen } from "@shogi/app-core";
import { describe, expect, it } from "vitest";
import {
    addToHand,
    cloneHandsState,
    consumeFromHand,
    countPieces,
    countTotalPieces,
    matchStartProblem,
    studyPositionProblem,
    validateEditedPosition,
} from "./boardUtils";

// テスト用のヘルパー関数
const createEmptyHands = (): Hands => ({ sente: {}, gote: {} });

const getAllSquares = (): Square[] => {
    const squares: Square[] = [];
    const files = ["9", "8", "7", "6", "5", "4", "3", "2", "1"];
    const ranks = ["a", "b", "c", "d", "e", "f", "g", "h", "i"];
    for (const rank of ranks) {
        for (const file of files) {
            squares.push(`${file}${rank}` as Square);
        }
    }
    return squares;
};

describe("boardUtils", () => {
    describe("cloneHandsState", () => {
        it("持ち駒を正しくクローンする", () => {
            const hands: Hands = {
                sente: { P: 3, L: 1 },
                gote: { R: 1 },
            };
            const cloned = cloneHandsState(hands);

            expect(cloned).toEqual(hands);
            expect(cloned).not.toBe(hands);
            expect(cloned.sente).not.toBe(hands.sente);
            expect(cloned.gote).not.toBe(hands.gote);
        });

        it("空の持ち駒をクローンする", () => {
            const hands = createEmptyHands();
            const cloned = cloneHandsState(hands);

            expect(cloned).toEqual(hands);
            expect(cloned).not.toBe(hands);
        });
    });

    describe("addToHand", () => {
        it("持ち駒に駒を追加する", () => {
            const hands: Hands = {
                sente: { P: 1 },
                gote: {},
            };
            const newHands = addToHand(hands, "sente", "P");

            expect(newHands.sente.P).toBe(2);
            expect(hands.sente.P).toBe(1); // 元の持ち駒は変更されない
        });

        it("新しい種類の駒を追加する", () => {
            const hands: Hands = {
                sente: { P: 1 },
                gote: {},
            };
            const newHands = addToHand(hands, "sente", "R");

            expect(newHands.sente.R).toBe(1);
            expect(newHands.sente.P).toBe(1);
        });

        it("後手に駒を追加する", () => {
            const hands = createEmptyHands();
            const newHands = addToHand(hands, "gote", "B");

            expect(newHands.gote.B).toBe(1);
        });
    });

    describe("consumeFromHand", () => {
        it("持ち駒から駒を消費する", () => {
            const hands: Hands = {
                sente: { P: 3 },
                gote: {},
            };
            const newHands = consumeFromHand(hands, "sente", "P");

            expect(newHands).not.toBeNull();
            const assertedHands = newHands as Hands;
            expect(assertedHands.sente.P).toBe(2);
            expect(hands.sente.P).toBe(3); // 元の持ち駒は変更されない
        });

        it("最後の1枚を消費するとプロパティが削除される", () => {
            const hands: Hands = {
                sente: { P: 1 },
                gote: {},
            };
            const newHands = consumeFromHand(hands, "sente", "P");

            expect(newHands).not.toBeNull();
            const assertedHands = newHands as Hands;
            expect(assertedHands.sente.P).toBeUndefined();
        });

        it("存在しない駒を消費しようとすると null を返す", () => {
            const hands = createEmptyHands();
            const newHands = consumeFromHand(hands, "sente", "R");

            expect(newHands).toBeNull();
        });

        it("0枚の駒を消費しようとすると null を返す", () => {
            const hands: Hands = {
                sente: { P: 0 },
                gote: {},
            };
            const newHands = consumeFromHand(hands, "sente", "P");

            expect(newHands).toBeNull();
        });
    });

    describe("countPieces", () => {
        it("盤上と持ち駒の駒数を正しくカウントする", () => {
            const position: PositionState = {
                board: Object.fromEntries(
                    getAllSquares().map((sq) => {
                        // 9a に先手の歩、1a に後手の玉を配置
                        if (sq === "9a") {
                            return [sq, { owner: "sente", type: "P" }];
                        }
                        if (sq === "1a") {
                            return [sq, { owner: "gote", type: "K" }];
                        }
                        return [sq, null];
                    }),
                ) as PositionState["board"],
                hands: {
                    sente: { P: 5, R: 1 },
                    gote: { B: 1 },
                },
                turn: "sente",
                ply: 1,
            };

            const counts = countPieces(position);

            expect(counts.sente.P).toBe(6); // 盤上1枚 + 持ち駒5枚
            expect(counts.sente.R).toBe(1);
            expect(counts.gote.K).toBe(1);
            expect(counts.gote.B).toBe(1);
            expect(counts.sente.K).toBe(0);
        });

        it("空の盤面と持ち駒の駒数を正しくカウントする", () => {
            const position: PositionState = {
                board: Object.fromEntries(
                    getAllSquares().map((sq) => [sq, null]),
                ) as PositionState["board"],
                hands: createEmptyHands(),
                turn: "sente",
                ply: 1,
            };

            const counts = countPieces(position);

            expect(counts.sente.P).toBe(0);
            expect(counts.gote.P).toBe(0);
            // すべての駒が0であることを確認
            for (const owner of ["sente", "gote"] as const) {
                for (const type of ["K", "R", "B", "G", "S", "N", "L", "P"] as const) {
                    expect(counts[owner][type]).toBe(0);
                }
            }
        });
    });
});

describe("countTotalPieces", () => {
    it("先手・後手の盤上と持ち駒を合算する", () => {
        const position = createInitialPositionState();
        position.hands.gote.P = 2;

        const total = countTotalPieces(position);

        expect(total.B).toBe(2);
        expect(total.G).toBe(4);
        expect(total.P).toBe(20);
        expect(total.K).toBe(2);
    });
});

describe("validateEditedPosition", () => {
    it("平手の初期局面は成り立つ", () => {
        expect(validateEditedPosition(createInitialPositionState())).toBeNull();
    });

    it("駒を減らした局面は成り立つ", () => {
        const position = createInitialPositionState();
        position.board["8h"] = null;
        position.board["2b"] = null;
        position.hands.gote.B = 2;

        expect(validateEditedPosition(position)).toBeNull();
    });

    it("先手・後手を合わせて一組の枚数を超える局面は成り立たない（盤上に3枚目の角）", () => {
        const position = createInitialPositionState();
        position.board["5e"] = { owner: "sente", type: "B" };

        expect(validateEditedPosition(position)).toBe("角は先手・後手あわせて最大2枚までです。");
    });

    it("持ち駒で一組の枚数を超える局面は成り立たない", () => {
        const position = createInitialPositionState();
        position.hands.gote.P = 1;

        expect(validateEditedPosition(position)).toBe("歩は先手・後手あわせて最大18枚までです。");
    });

    it("成り駒も元の種類で数える", () => {
        const position = createInitialPositionState();
        position.board["5e"] = { owner: "gote", type: "R", promoted: true };

        expect(validateEditedPosition(position)).toBe("飛は先手・後手あわせて最大2枚までです。");
    });

    it("玉の無い側がある局面も成り立つ（対局は始められない）", () => {
        const position = createInitialPositionState();
        position.board["5a"] = null;

        expect(validateEditedPosition(position)).toBeNull();
        expect(matchStartProblem(position)).toEqual({
            text: "後手の玉がないので対局はできません",
            studyable: true,
        });
        position.board["5i"] = null;
        expect(matchStartProblem(position)).toEqual({
            text: "玉がないので、対局も研究もできません",
            studyable: false,
        });
        expect(matchStartProblem(createInitialPositionState())).toBeNull();
    });

    it.each([
        ["1g", "5e", "先手が二歩なので対局はできません", true],
        ["1c", "5e", "後手が二歩なので対局はできません", true],
        ["8i", "5b", "先手に動けない駒があるので対局はできません", true],
        ["8a", "5h", "後手に動けない駒があるので対局はできません", true],
        ["1i", "9a", "先手に動けない駒があるので対局はできません", true],
        ["4i", "5b", "後手の玉に王手。先に指す人を替えてください", false],
    ] as const)("平手の %s の駒を %s に置いた局面では対局できない", (from, to, text, studyable) => {
        const position = createInitialPositionState();
        position.board[to] = position.board[from];
        position.board[from] = null;
        expect(matchStartProblem(position)).toEqual({ text, studyable });
    });

    it("両方の玉に王手がかかった局面では、先に指す人を替えるようには勧めない", () => {
        const position = createInitialPositionState();
        position.board["5b"] = position.board["4i"];
        position.board["5h"] = position.board["4a"];
        position.board["4i"] = null;
        position.board["4a"] = null;
        for (const turn of ["sente", "gote"] as const) {
            expect(matchStartProblem({ ...position, turn })).toEqual({
                text: "両方の玉に王手がかかっています",
                studyable: false,
            });
        }
    });

    it("手番の側に指せる手が無い局面では、始めた瞬間に負けになるので対局できない", () => {
        const position = createInitialPositionState();
        for (const square of Object.keys(position.board) as Square[]) position.board[square] = null;
        position.board["5a"] = { owner: "gote", type: "K" };
        position.board["5b"] = { owner: "sente", type: "G" };
        position.board["5c"] = { owner: "sente", type: "P" };
        position.board["5i"] = { owner: "sente", type: "K" };
        expect(matchStartProblem({ ...position, turn: "gote" })).toEqual({
            text: "後手に指せる手がないので対局はできません",
            studyable: true,
        });
        expect(
            matchStartProblem({
                ...position,
                turn: "gote",
                board: { ...position.board, "5c": null },
            }),
        ).toBeNull();
    });

    it("動ける手が無くても王手でなければ、パス権で指し継げるので止めない", () => {
        const position = createInitialPositionState();
        for (const square of Object.keys(position.board) as Square[]) position.board[square] = null;
        position.board["1a"] = { owner: "sente", type: "K" };
        position.board["3b"] = { owner: "gote", type: "K" };
        position.board["3d"] = { owner: "gote", type: "B" };
        expect(listLegalMoves(position)).toEqual([]);
        expect(matchStartProblem(position)).toBeNull();
    });

    it("駒が一組より多い局面では、対局も研究もできない", () => {
        const position = createInitialPositionState();
        position.board["5e"] = { owner: "sente", type: "P" };
        expect(matchStartProblem(position)).toEqual({
            text: "歩は先手・後手あわせて最大18枚までです。",
            studyable: false,
        });
    });

    it("と金・成桂は、二歩にも動けない駒にも数えない", () => {
        const position = createInitialPositionState();
        position.board["1g"] = null;
        position.board["5e"] = { owner: "sente", type: "P", promoted: true };
        position.board["8i"] = null;
        position.board["9a"] = { owner: "sente", type: "N", promoted: true };
        expect(matchStartProblem(position)).toBeNull();
    });

    it("玉が持ち駒にある局面は成り立たない", () => {
        const position = createInitialPositionState();
        position.board["5i"] = null;
        position.hands.sente.K = 1;

        expect(validateEditedPosition(position)).toBe("玉は持ち駒にできません");
    });

    it("同じ側の玉が2枚ある局面は成り立たない", () => {
        const position = createInitialPositionState();
        position.board["5e"] = { owner: "sente", type: "K" };

        expect(validateEditedPosition(position)).toBe("玉はそれぞれ1枚まで配置できます。");
    });
});

const studyProblem = (sfen: string) => studyPositionProblem(parseStudySfen(sfen));

it("対局は始められない局面でも、研究ノートにできるなら止めない", () => {
    expect(studyProblem("4k4/9/4P4/9/9/9/9/9/9 b G 1")).toBeNull();
    expect(studyProblem("4k4/9/9/9/4P4/4P4/9/9/4K4 b - 1")).toBeNull();
    expect(studyProblem("4k3P/9/9/9/9/9/9/9/4K4 b - 1")).toBeNull();
});

it("玉が無い・手番でない側に王手がかかっている局面は、直し方か理由を返す", () => {
    expect(studyProblem("9/9/9/9/9/9/9/9/9 b - 1")).toBe("玉を置くと、研究ノートを作れます");
    expect(studyProblem("4k4/4G4/9/9/9/9/9/9/4K4 b - 1")).toBe(
        "後手の玉に王手。手番を替えてください",
    );
    expect(studyProblem("4k4/4G4/9/9/9/9/9/9/4K4 w - 1")).toBeNull();
    expect(studyProblem("4k4/4G4/9/9/9/9/9/4g4/4K4 b - 1")).toBe("両方の玉に王手がかかっています");
});
