import { describe, expect, it } from "vitest";
import { fitBoardWidth } from "./useFitBoardWidth";

// 390×664 の観戦の単局: 盤の欄の上端 81px、盤の下の行 (棋譜の帯・操作・手送り) 134px。
const VIEWER = { screenHeight: 664, boardTop: 81, belowBoard: 134, minCellSize: 20 };

describe("fitBoardWidth", () => {
    it("85svh - 222px で下の行まで収まる画面は、その幅のまま", () => {
        expect(fitBoardWidth(VIEWER)).toBeCloseTo(342.4);
    });

    it("盤の上に案内や時計の行がある画面では、下の行まで入るマスの刻みに絞る", () => {
        const width = fitBoardWidth({ ...VIEWER, boardTop: 137 });
        expect(width).not.toBeNull();
        const cell = ((width ?? 0) - 33) / 9;
        expect(Number.isInteger(cell)).toBe(true);
        expect(137 + 2 * Math.max(34, 0.8 * cell + 10) + 9 * cell + 30 + 134).toBeLessThanOrEqual(
            664,
        );
    });

    it("どれだけ低い画面でも、マスは最小の大きさを下回らない", () => {
        expect(fitBoardWidth({ ...VIEWER, screenHeight: 400 })).toBe(20 * 9 + 33);
    });

    it("画面の高さを測れないときは決めない", () => {
        expect(fitBoardWidth({ ...VIEWER, screenHeight: 0 })).toBeNull();
        expect(fitBoardWidth({ ...VIEWER, screenHeight: Number.NaN })).toBeNull();
    });
});
