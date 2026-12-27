import { createEmptyHands, type PositionState } from "@shogi/app-core";
import { describe, expect, it } from "vitest";
import { getBoardLabels } from "../shogi-match/utils/coordinateFormat";
import { createTestStudy } from "./study-test-support";
import { layoutStudyDiagram, type StudyDiagram } from "./studyDiagram";
import { buildStudyStructureTree } from "./studyView";

const { doc, ids } = createTestStudy();
const start = buildStudyStructureTree(doc).tree.nodes.get(ids[0])?.positionAfter as PositionState;

const layout = (overrides: Partial<StudyDiagram> = {}) =>
    layoutStudyDiagram({
        heading: "開始局面",
        turnLabel: "先手番",
        position: start,
        lastMove: null,
        flip: false,
        labels: getBoardLabels(overrides.flip ?? false),
        pattern: "plain",
        caption: null,
        ...overrides,
    });

/** 盤の外の、左（右）の列の駒の画像と枚数を上から並べる。 */
const hand = (result: ReturnType<typeof layout>, side: "left" | "right") => {
    const { x } = result.sideMarks[side === "left" ? 0 : 1];
    return result.pieces
        .filter((piece) => piece.x === x)
        .map(({ image, y }) => {
            const badge = result.counts.find(
                (count) => Math.abs(count.x - x) < 30 && Math.abs(count.y - y) < 20,
            );
            return `${image.replace(/^.*(?:black|white)_|\.webp$/g, "")}${badge?.count ?? ""}`;
        });
};

describe("layoutStudyDiagram", () => {
    it("向こう側の駒だけを、逆さに描かれた画像で描く", () => {
        const { board } = layout();
        for (const flip of [false, true]) {
            const upsideDown = layout({ flip }).pieces.filter(({ image }) =>
                image.includes("/white_"),
            );
            expect(upsideDown).toHaveLength(20);
            for (const { y } of upsideDown) expect(y).toBeLessThan(board.y + board.cell * 3);
            // 先手は王、後手は玉。
            expect(upsideDown.some(({ image }) => image.endsWith("_king.webp"))).toBe(flip);
        }
    });

    it("持ち駒は価値の高い順に並べ、2 枚以上なら枚数を添える", () => {
        const hands = createEmptyHands();
        hands.sente = { ...hands.sente, P: 12, R: 1, G: 2 };
        const position = { ...start, hands };
        expect(hand(layout({ position }), "right")).toEqual(["rook", "gold2", "pawn12"]);
        expect(hand(layout({ position }), "left")).toEqual([]);
        expect(hand(layout({ position, flip: true }), "left")).toEqual(["rook", "gold2", "pawn12"]);
    });

    it("持ち駒が 7 種あっても盤の高さに収める", () => {
        const hands = createEmptyHands();
        hands.sente = { ...hands.sente, R: 2, B: 2, G: 4, S: 4, N: 4, L: 4, P: 18 };
        for (const flip of [false, true]) {
            const { pieces, board } = layout({ position: { ...start, hands }, flip });
            for (const { y, size } of pieces) {
                expect(y - size / 2).toBeGreaterThanOrEqual(board.y);
                expect(y + size / 2).toBeLessThanOrEqual(board.y + board.cell * 9);
            }
        }
    });

    it("長い見出しは、手番の文字に重ならない幅に詰める", () => {
        const headingWidth = (turnLabel: string) =>
            layout({ turnLabel }).texts.find(({ text }) => text === "開始局面")?.maxWidth ?? 0;
        expect(headingWidth("先手番")).toBeLessThanOrEqual(44 * 9 - 16 * 3);
        expect(headingWidth("Sente to move")).toBeLessThan(headingWidth("先手番"));
        expect(headingWidth("Sente to move")).toBeGreaterThan(200);
    });

    it("最後の手の移動元と行き先に色を敷き、評価値の行を足した分だけ下へ伸ばす", () => {
        const { board, height } = layout();
        const lastMove = { from: "7g", to: "7f" } as const;
        const at = (flip: boolean, tone: string) =>
            layout({ lastMove, flip }).cells.find((cell) => cell.tone === tone);
        const cell = (column: number, row: number) => ({
            x: board.x + board.cell * column,
            y: board.y + board.cell * row,
        });
        expect(at(false, "lastMoveTo")).toMatchObject(cell(2, 5));
        expect(at(false, "lastMoveFrom")).toMatchObject(cell(2, 6));
        expect(at(true, "lastMoveTo")).toMatchObject(cell(6, 3));
        expect(layout({ caption: "評価値 +30" }).height).toBeGreaterThan(height);
    });
});
