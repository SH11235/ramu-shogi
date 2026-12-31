import { describe, expect, it } from "vitest";
import { parseStudySfen } from "../study/sfen";
import { applyMoveWithState } from "./board";
import { formatWesternMove, numericSquare } from "./western-move";

const HIRATE = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";

describe("formatWesternMove", () => {
    it("記録済みの合法手から捕獲・成り・駒打ちを表示する", () => {
        const usis = ["7g7f", "3c3d", "8h2b+", "3a2b", "B*5e"];
        let position = parseStudySfen(HIRATE);
        const moves = usis.map((usi) => {
            const label = formatWesternMove(usi, position.turn, position.board);
            const applied = applyMoveWithState(position, usi);
            if (!applied.ok) throw new Error(usi);
            position = applied.next;
            return label;
        });
        expect(moves).toEqual(["P-76", "P-34", "Bx22+", "Sx22", "B*55"]);
    });

    it("同種同色の別駒も移動できる場合だけ移動元を添える", () => {
        const board = parseStudySfen(HIRATE).board;
        expect(formatWesternMove("6i5h", "sente", board)).toBe("G69-58");
        expect(formatWesternMove("4i5h", "sente", board)).toBe("G49-58");
        const pinned = parseStudySfen("k4l3/9/9/9/9/9/9/3G1G3/5K3 b - 1").board;
        expect(formatWesternMove("6h5g", "sente", pinned)).toBe("G-57");
    });

    it("同じ移動先に指せる銀を、成れるかにかかわらず移動元で区別する", () => {
        const board = parseStudySfen("k8/9/5S3/9/3S5/9/9/9/4K4 b - 1").board;
        expect(formatWesternMove("4c5d+", "sente", board)).toBe("S43-54+");
        expect(formatWesternMove("4c5d", "sente", board)).toBe("S43-54=");
        expect(formatWesternMove("6e5d", "sente", board)).toBe("S65-54");
    });

    it("不成と、すでに成っている駒を区別する", () => {
        const pawn = parseStudySfen("k8/9/9/2P6/9/9/9/9/4K4 b - 1").board;
        expect(formatWesternMove("7d7c", "sente", pawn)).toBe("P-73=");
        const promoted = parseStudySfen("k8/9/9/2+P6/9/9/9/9/4K4 b - 1").board;
        expect(formatWesternMove("7d7c", "sente", promoted)).toBe("+P-73");
    });

    it("盤や駒が不明な場合は、移動元と移動先を数字で示し、USIを出さない", () => {
        expect(formatWesternMove("7g7f", "sente")).toBe("77-76");
        expect(formatWesternMove("7g7f", "gote", parseStudySfen(HIRATE).board)).toBe("77-76");
        expect(formatWesternMove("3h2b+", "sente", parseStudySfen(HIRATE).board)).toBe("38-22+");
        expect(formatWesternMove("7z7f", "sente")).toBe("?");
        expect(formatWesternMove("pass", "sente")).toBe("pass");
        expect(numericSquare("7f")).toBe("76");
        expect(numericSquare("7z")).toBe("7z");
    });
});
