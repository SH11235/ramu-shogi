import { describe, expect, it } from "vitest";
import { fitMobileBoard } from "./studyMobileBoardFit";

// 盤の下に残す高さ（局面の帯と読み方の 1 行・候補手の欄の見出し・読み筋 2 段の候補手 3 行）。
const LOWER = 260;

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
        expect(fit.cellSize).toBe(Math.floor((366 - 89) / 10.6));
        expect(600 - 40 - 12 - fit.boardHeight).toBeGreaterThanOrEqual(LOWER);
    });

    it("上下に置くとマスが小さくなる低い画面では、持ち駒を盤の左右に置く", () => {
        const fit = fitMobileBoard(375, 577);
        expect(fit.handPlacement).toBe("sides");
        expect(577 - 40 - 12 - fit.boardHeight).toBeGreaterThanOrEqual(LOWER);
    });

    it("小さいマスでは、持ち駒 7 種類の駒台の高さを盤の高さとして確保する", () => {
        const fit = fitMobileBoard(320, 562);
        expect(fit.scale).toBe(1);
        // 駒台は 5.6c + 126px、盤は 9c + 44px。マスが 24px 未満では駒台の方が高い。
        expect(fit.boardHeight).toBe(
            Math.max(fit.cellSize * 9 + 44, Math.ceil(fit.cellSize * 5.6 + 126)),
        );
        expect(fit.boardHeight).toBeGreaterThan(fit.cellSize * 9 + 44);
    });

    it("低い画面では、盤を縮める前に下の欄を削る", () => {
        // 候補手の分を残すと下限のマスでも入らないが、削れば縮めずに入る高さ。
        const fit = fitMobileBoard(375, 350);
        expect(fit.scale).toBe(1);
        expect(fit.cellSize).toBeGreaterThanOrEqual(20);
    });

    it("下限のマスで数 px 足りないだけなら、下の欄を削らずに盤を少しだけ縮める", () => {
        // 候補手の分を残すと下限のマス（高さ 238px）に 8px 足りない高さ。
        const fit = fitMobileBoard(375, 542);
        expect(fit.cellSize).toBe(20);
        expect(fit.scale).toBeGreaterThanOrEqual(0.9);
        expect(fit.scale).toBeLessThan(1);
        expect(542 - 40 - 12 - fit.boardHeight).toBeGreaterThanOrEqual(LOWER);
    });

    it("下の欄を削っても入らないときは縮めるが、駒が読めないほどには縮めない", () => {
        const fit = fitMobileBoard(375, 100);
        expect(fit.cellSize).toBe(20);
        expect(fit.scale).toBe(0.6);
        expect(fit.boardHeight).toBeGreaterThan(0);
    });
});
