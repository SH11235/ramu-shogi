import { describe, expect, it } from "vitest";
import {
    fitLandscapeBoard,
    fitMobileBoard,
    isDenseMobileComment,
    mobileCommentMaxHeight,
} from "./studyMobileBoardFit";

// 盤の下に残す高さ（局面の帯と読み方の 1 行・候補手の欄の見出し・読み筋 2 段の候補手 3 行）。
const LOWER = 260;
// 低い画面でも残す高さ（同じ欄で候補手 1 行。棋譜の現在の行と「全体を解析」もこの高さに入る）。
const LOWER_ONE_ROW = 142;
/** コメント欄に見える本文の行数（見出しの行・余白・枠を除いた高さを、行の高さで割る）。 */
const commentLines = (width: number, height: number) => {
    const maxHeight = mobileCommentMaxHeight(height, fitMobileBoard(width, height).boardHeight);
    return isDenseMobileComment(maxHeight) ? (maxHeight - 64) / 22 : (maxHeight - 80) / 24;
};
const belowBoard = (height: number, boardHeight: number) => height - 40 - 12 - boardHeight;

describe("fitMobileBoard（スマートフォンの盤の寸法）", () => {
    it("縦に長い画面では、持ち駒を盤の上下に置いて盤を横幅いっぱいに描く", () => {
        // 375×812 の画面の表示の場所。
        const fit = fitMobileBoard(351, 748);
        expect(fit.handPlacement).toBe("rows");
        expect(fit.scale).toBe(1);
        expect(fit.cellSize).toBe(Math.floor((351 - 33) / 9));
        expect(748 - 40 - 12 - fit.boardHeight).toBeGreaterThanOrEqual(LOWER);
    });

    it("幅の広い縦画面で、盤の下に局面の帯と解析の操作を残す", () => {
        const fit = fitMobileBoard(721, 765);
        expect(765 - 40 - 12 - fit.boardHeight).toBeGreaterThanOrEqual(LOWER);
    });

    it("ブラウザの操作の帯が出ている低い画面では、候補手を残せる左右の置き方で幅いっぱいのマスにする", () => {
        // ブラウザの操作の帯が出ている 390×664 の画面の表示の場所。上下に置くと 20px までしか入らない。
        const fit = fitMobileBoard(366, 600);
        expect(fit.handPlacement).toBe("sides");
        expect(fit.cellSize).toBe(Math.floor((366 - 75) / 10.6));
        expect(600 - 40 - 12 - fit.boardHeight).toBeGreaterThanOrEqual(LOWER);
    });

    it("上下に置くとマスが小さくなる低い画面では、持ち駒を盤の左右に置く", () => {
        const fit = fitMobileBoard(375, 577);
        expect(fit.handPlacement).toBe("sides");
        expect(577 - 40 - 12 - fit.boardHeight).toBeGreaterThanOrEqual(LOWER);
    });

    it("小さいマスでは、持ち駒 7 種類の駒台の高さを盤の高さとして確保する", () => {
        const fit = fitMobileBoard(375, 412);
        expect(fit.handPlacement).toBe("sides");
        expect(fit.scale).toBe(1);
        // 駒台は駒の間を詰めて 5.6c + 98px、盤は 9c + 24px。マスが 22px 未満では駒台の方が高い。
        expect(fit.boardHeight).toBe(
            Math.max(fit.cellSize * 9 + 24, Math.ceil(fit.cellSize * 5.6 + 98)),
        );
        expect(fit.boardHeight).toBeGreaterThan(fit.cellSize * 9 + 24);
    });

    it("背の低いスマートフォンでも、読める大きさの盤の下に候補手の 1 行を残す", () => {
        // 375×553 と 320×568 の画面の表示の場所。
        for (const [width, height, cell] of [
            [351, 489, 26],
            [296, 504, 23],
        ] as const) {
            const fit = fitMobileBoard(width, height);
            expect(fit.scale).toBe(1);
            expect(fit.cellSize).toBeGreaterThanOrEqual(cell);
            expect(belowBoard(height, fit.boardHeight)).toBeGreaterThanOrEqual(LOWER_ONE_ROW);
        }
    });

    it("背の低いスマートフォンの盤の下に、見出しと棋譜の 2 行が入る高さを残す", () => {
        // 375×553 の画面の表示の場所。帯と読み方の 1 行 48px、欄の余白と見出し 54px、棋譜の行 40px。
        const fit = fitMobileBoard(351, 489);
        expect(belowBoard(489, fit.boardHeight)).toBeGreaterThanOrEqual(48 + 54 + 40 + 32);
    });

    it("スクロールバーが幅を取って 24px のマスが入らない狭い画面でも、候補手 3 行を残す", () => {
        const fit = fitMobileBoard(321, 576);
        expect(fit.handPlacement).toBe("sides");
        expect(fit.cellSize).toBe(23);
        expect(belowBoard(576, fit.boardHeight)).toBeGreaterThanOrEqual(LOWER);
    });

    it("候補手 3 行が入るかどうかの境目の高さで、マスを押し間違える大きさまで縮めない", () => {
        for (let height = 487; height <= 750; height++) {
            for (const width of [336, 351, 366]) {
                const fit = fitMobileBoard(width, height);
                expect(fit.cellSize * fit.scale).toBeGreaterThanOrEqual(24);
                expect(belowBoard(height, fit.boardHeight)).toBeGreaterThanOrEqual(LOWER_ONE_ROW);
            }
        }
    });

    it("代表の大きさの盤の下に、コメントの本文が 5 行見える", () => {
        // 375×812・390×664・375×553・360×640 の画面の表示の場所。
        for (const [width, height, cell, handPlacement] of [
            [351, 748, 35, "rows"],
            [366, 600, 27, "sides"],
            [351, 489, 26, "sides"],
            [336, 576, 24, "sides"],
        ] as const) {
            const fit = fitMobileBoard(width, height);
            expect(fit).toMatchObject({ cellSize: cell, handPlacement, scale: 1 });
            expect(commentLines(width, height), `${width}×${height}`).toBeGreaterThanOrEqual(5);
        }
    });

    it("縦の画面の高さが 553px 以上なら、コメントの本文が 3 行見える", () => {
        for (let height = 489; height <= 900; height++) {
            for (let width = 296; width < 744; width++) {
                expect(commentLines(width, height), `${width}×${height}`).toBeGreaterThanOrEqual(3);
            }
        }
    });

    it("コメントの本文を 5 行見せるために、盤のマスを 26px より縮めない", () => {
        // 375×540・360×601・320×580 の画面の表示の場所。
        for (const [width, height, cell] of [
            [351, 476, 26],
            [336, 537, 26],
            [296, 516, 24],
        ] as const) {
            expect(fitMobileBoard(width, height).cellSize).toBe(cell);
        }
    });

    it("26px のマスを保てる高さでは、盤を少し縮めてコメントの本文を 5 行見せる", () => {
        // 375×610 の画面の表示の場所。
        expect(fitMobileBoard(351, 546).cellSize).toBe(26);
        expect(commentLines(351, 546)).toBeGreaterThanOrEqual(5);
    });

    it("横向きなどの低い画面では、盤を縮める前に下の欄を削る", () => {
        // 候補手の分を残すと下限のマスでも入らないが、削れば縮めずに入る高さ。
        const fit = fitMobileBoard(375, 350);
        expect(fit.scale).toBe(1);
        expect(fit.cellSize).toBeGreaterThanOrEqual(20);
    });

    it("下限のマスで数 px 足りないだけなら、下の欄を削らずに盤を少しだけ縮める", () => {
        // 候補手 1 行の分を残すと下限のマス（高さ 210px）に 7px 足りない高さ。
        const fit = fitMobileBoard(375, 397);
        expect(fit.cellSize).toBe(20);
        expect(fit.scale).toBeGreaterThanOrEqual(0.9);
        expect(fit.scale).toBeLessThan(1);
        expect(belowBoard(397, fit.boardHeight)).toBeGreaterThanOrEqual(LOWER_ONE_ROW);
    });

    it("下の欄を削っても入らないときは縮めるが、駒が読めないほどには縮めない", () => {
        const fit = fitMobileBoard(375, 100);
        expect(fit.cellSize).toBe(20);
        expect(fit.scale).toBe(0.6);
        expect(fit.boardHeight).toBeGreaterThan(0);
    });
});

describe("fitLandscapeBoard（横に倒したスマートフォンの盤の寸法）", () => {
    it("高さをいっぱいに使い、右に 280px 以上の列を残す", () => {
        // 812×375・740×360・667×375 の画面の表示の場所。
        for (const [width, height, cell] of [
            [788, 363, 37],
            [716, 348, 33],
            [643, 363, 26],
        ] as const) {
            const fit = fitLandscapeBoard(width, height);
            expect(fit.scale).toBe(1);
            expect(fit.cellSize).toBe(cell);
            expect(fit.boardHeight).toBeLessThanOrEqual(height);
            expect(width - fit.boardWidth).toBeGreaterThanOrEqual(280);
        }
    });

    it("下限のマスが入らない高さでは、盤の全体が見えるように縮める", () => {
        const fit = fitLandscapeBoard(544, 200);
        expect(fit.cellSize).toBe(20);
        expect(fit.boardHeight).toBeLessThanOrEqual(200);
        expect(fit.boardWidth).toBeLessThan(20 * 10.6 + 75);
    });
});
