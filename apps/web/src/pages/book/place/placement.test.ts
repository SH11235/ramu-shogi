import { createInitialPositionState, parseStudySfen } from "@shogi/app-core";
import { expect, it } from "vitest";
import {
    boardOf,
    canPromote,
    changeSide,
    EMPTY_PLACEMENT,
    HIRATE_PLACEMENT,
    NOT_PLACED,
    type Placement,
    placementOf,
    promote,
    put,
    returnTo,
    startPlacing,
    withBoard,
    withBoards,
} from "./placement";

const pieces = (placement: Placement) => placement.filter(Boolean);

it("置く・動かす・置き換える・消す", () => {
    const placed = put(put(EMPTY_PLACEMENT, "5e", "P"), "4e", "g");
    const moved = put(placed, "5d", "P", "5e");
    expect(pieces(moved)).toEqual(["P", "g"]);
    expect(put(moved, "5e", "")).toBe(moved);
    expect(pieces(put(moved, "4e", "P", "5d"))).toEqual(["P"]);
    expect(pieces(put(moved, "5d", ""))).toEqual(["g"]);
});

it("変わらない操作では、同じ盤を返す", () => {
    const placed = put(EMPTY_PLACEMENT, "5e", "P");
    expect(put(placed, "5e", "P")).toBe(placed);
    expect(put(placed, "5e", "P", "5e")).toBe(placed);
    expect(put(placed, "1a", "")).toBe(placed);
});

it("玉は 1 枚ずつなので、置き直すと移る", () => {
    const placed = put(HIRATE_PLACEMENT, "5e", "K");
    expect(pieces(placed)).toHaveLength(40);
    expect(put(placed, "5i", "")).toBe(placed);
});

it("成りと先後は、それぞれだけが替わる", () => {
    expect(["P", "+p"].map(promote)).toEqual(["+P", "p"]);
    expect(["+P", "p"].map(changeSide)).toEqual(["+p", "P"]);
    expect(["P", "+r", "G", "k"].map(canPromote)).toEqual([true, true, false, false]);
});

const OPENED = parseStudySfen("lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2");

it("見ていた駒から始め、初めの形を見ていたら空の盤から始める", () => {
    expect(boardOf(startPlacing(NOT_PLACED, OPENED))).toEqual(placementOf(OPENED));
    expect(boardOf(startPlacing(NOT_PLACED, createInitialPositionState()))).toEqual(
        EMPTY_PLACEMENT,
    );
});

it("前と同じ局面から開けば並べかけの盤の続き、違えば見ていた駒を重ねる", () => {
    const start = createInitialPositionState();
    const gold = put(EMPTY_PLACEMENT, "7h", "G");
    const placed = { ...withBoard(startPlacing(NOT_PLACED, start), gold), listed: true, scroll: 9 };
    expect(startPlacing(placed, start)).toEqual(placed);

    const moved = startPlacing(placed, OPENED);
    expect(moved.boards).toEqual([gold, placementOf(OPENED)]);
    expect(moved).toMatchObject({ listed: false, scroll: 0 });
    expect(boardOf(startPlacing(moved, start))).toEqual(EMPTY_PLACEMENT);
});

it("駒を動かさずに別の局面から開き直したら、見ていた駒から始め、一覧は閉じておく", () => {
    const start = startPlacing(NOT_PLACED, createInitialPositionState());
    const moved = startPlacing({ ...start, listed: true, scroll: 9 }, OPENED);
    expect(moved).toMatchObject({ boards: [], listed: false, scroll: 0 });
    expect(boardOf(moved)).toEqual(placementOf(OPENED));
});

it("盤を替えたら、前の盤で見つけた局面の一覧を閉じる", () => {
    const start = startPlacing(NOT_PLACED, createInitialPositionState());
    const listed = { ...withBoard(start, put(EMPTY_PLACEMENT, "7h", "G")), listed: true };
    expect(withBoard(listed, boardOf(listed)).listed).toBe(true);
    expect(withBoard(listed, EMPTY_PLACEMENT).listed).toBe(false);
    expect(withBoards(listed, [])).toEqual(start);
});

it("見つけた盤へ戻っても、その後に並べた盤を、元に戻すで取り戻せる", () => {
    const start = startPlacing(NOT_PLACED, createInitialPositionState());
    const gold = put(EMPTY_PLACEMENT, "7h", "G");
    const silver = put(EMPTY_PLACEMENT, "7h", "S");
    const source = { ...withBoard(start, gold), scroll: 9 };
    const later = withBoard({ ...source, scroll: 0 }, silver);
    expect(returnTo(source, source)).toEqual(source);
    expect(returnTo(later, source)).toMatchObject({ boards: [gold, silver, gold], scroll: 9 });
});
