import { createInitialPositionState } from "@shogi/app-core";
import { describe, expect, it } from "vitest";
import {
    boardOf,
    EMPTY_PLACEMENT,
    HIRATE_PLACEMENT,
    NOT_PLACED,
    startPlacing,
    withBoard,
} from "./placement";
import { placeAgain } from "./usePlacing";

const HIRATE = createInitialPositionState();

describe("入口からもう一度並べる", () => {
    it("入口から並べた盤は、そのまま続きにし、見つかった局面の一覧でなく盤を出す", () => {
        const now = withBoard(startPlacing(NOT_PLACED, HIRATE), HIRATE_PLACEMENT);
        const left = { ...now, scroll: 40, listed: true };
        expect(placeAgain({ now: left, sources: new Map() }).now).toEqual(now);
    });

    it("途中の局面から並べた盤は、空の盤から始めて、「元に戻す」で戻せる", () => {
        const from = { board: { ...HIRATE.board, "5a": null } };
        const now = withBoard(startPlacing(NOT_PLACED, from), HIRATE_PLACEMENT);
        const again = placeAgain({ now, sources: new Map() }).now;
        expect(boardOf(again)).toEqual(EMPTY_PLACEMENT);
        expect(again.boards.at(-2)).toEqual(HIRATE_PLACEMENT);
    });
});
