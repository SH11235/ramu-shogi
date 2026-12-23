import { createEmptyHands, type PositionState } from "@shogi/app-core";
import { describe, expect, it } from "vitest";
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
        lastMoveTo: null,
        flip: false,
        kanjiNumerals: true,
        handLabel: "持駒",
        emptyHandLabel: "なし",
        caption: null,
        ...overrides,
    });

/** 盤の外の、左（右）の列の文字を上から並べる。 */
const column = (result: ReturnType<typeof layout>, side: "left" | "right"): string => {
    const x = side === "left" ? result.sideMarks[0].x : result.sideMarks[1].x;
    return result.texts
        .filter((text) => text.x === x)
        .map(({ text }) => text)
        .join("");
};

describe("layoutStudyDiagram", () => {
    it("後手の駒だけを逆さに描き、反転すると先手の駒が逆さになる", () => {
        const upsideDown = (flip: boolean) =>
            layout({ flip })
                .texts.filter((text) => text.upsideDown)
                .map(({ y }) => y);
        expect(upsideDown(false)).toHaveLength(20);
        // どちらの向きでも、逆さの駒は盤の上側に並ぶ。
        const { board } = layout();
        for (const y of [...upsideDown(false), ...upsideDown(true)]) {
            expect(y).toBeLessThan(board.y + board.cell * 3);
        }
    });

    it("持ち駒は価値の高い順に、枚数を漢数字か算用数字で添える", () => {
        const hands = createEmptyHands();
        hands.sente = { ...hands.sente, P: 12, R: 1, G: 2 };
        const position = { ...start, hands };
        expect(column(layout({ position }), "right")).toBe("持駒飛金二歩十二");
        expect(column(layout({ position }), "left")).toBe("持駒なし");
        expect(column(layout({ position, flip: true }), "left")).toBe("持駒飛金二歩十二");
        const english = { position, kanjiNumerals: false, handLabel: null, emptyHandLabel: "" };
        expect(column(layout(english), "right")).toBe("飛金2歩12");
        expect(column(layout(english), "left")).toBe("");
    });

    it("持ち駒が多くても盤の高さに収める", () => {
        const hands = createEmptyHands();
        hands.sente = { ...hands.sente, R: 2, B: 2, G: 4, S: 4, N: 4, L: 4, P: 18 };
        const { texts, board } = layout({ position: { ...start, hands } });
        for (const { y, size } of texts) {
            expect(y + size / 2).toBeLessThanOrEqual(board.y + board.cell * 9);
        }
    });

    it("長い見出しは、手番の文字に重ならない幅に詰める", () => {
        const headingWidth = (turnLabel: string) =>
            layout({ turnLabel }).texts.find(({ text }) => text === "開始局面")?.maxWidth ?? 0;
        expect(headingWidth("先手番")).toBeLessThanOrEqual(44 * 9 - 17 * 3);
        expect(headingWidth("Sente to move")).toBeLessThan(headingWidth("先手番"));
        expect(headingWidth("Sente to move")).toBeGreaterThan(200);
    });

    it("最後の手の行き先に色を敷き、評価値の行を足した分だけ下へ伸ばす", () => {
        const { board, highlight, height } = layout({ lastMoveTo: "7f" });
        expect(highlight).toEqual({ x: board.x + board.cell * 2, y: board.y + board.cell * 5 });
        expect(layout({ caption: "評価値 +30" }).height).toBeGreaterThan(height);
    });
});
