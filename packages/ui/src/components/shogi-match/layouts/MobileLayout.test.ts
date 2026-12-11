import { describe, expect, it } from "vitest";
import { MATE_WITHOUT_PLY } from "../utils/kifFormat";
import { formatMobileCompactEval } from "./MobileLayout";

describe("formatMobileCompactEval", () => {
    it("手数の分からない詰みは、詰ませる側の印だけを付ける", () => {
        expect(formatMobileCompactEval(undefined, MATE_WITHOUT_PLY)).toBe("☗詰み");
        expect(formatMobileCompactEval(undefined, -MATE_WITHOUT_PLY)).toBe("☖詰み");
    });

    it("詰みと評価値に共通の表記を使う", () => {
        expect(formatMobileCompactEval(undefined, 5)).toBe("☗詰み5手");
        expect(formatMobileCompactEval(undefined, -7)).toBe("☖詰み7手");
        expect(formatMobileCompactEval(150)).toBe("+150");
        expect(formatMobileCompactEval()).toBe("-");
    });
});
