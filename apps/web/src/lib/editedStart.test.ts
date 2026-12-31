import { beforeEach, describe, expect, it } from "vitest";
import { clearEditedStart, keepEditedStart, readEditedStart, readPlayOpening } from "./editedStart";
import {
    clearPlayHandoff,
    requestPositionEditor,
    requestResume,
    savePlayHandoff,
} from "./playHandoff";

const KEY = "ramu-play-edited-start";
const TWO_KINGS = "4k4/9/9/9/9/9/9/9/4K4 b - 1";
const EMPTY = "9/9/9/9/9/9/9/9/9 b - 1";

beforeEach(() => window.sessionStorage.clear());

describe("選んだ対局の始まりの控え", () => {
    it("控えた局面・手順と、編集の途中かどうかを読み戻す", () => {
        keepEditedStart({ sfen: EMPTY, moves: [], editing: true });
        expect(readPlayOpening()).toEqual({
            review: { sfen: EMPTY, moves: [] },
            restored: true,
            editing: "restored",
        });
        const start = { sfen: "startpos", moves: ["7g7f", "3c3d"], editing: false };
        keepEditedStart(start);
        expect(readEditedStart()).toEqual(start);
        expect(readPlayOpening().review).toEqual({ sfen: "startpos", moves: ["7g7f", "3c3d"] });
    });

    it("平手や駒落ちに替えたときと、対局を始めたときに消える", () => {
        keepEditedStart({ sfen: TWO_KINGS, moves: [], editing: true });
        keepEditedStart(null);
        expect(readPlayOpening()).toEqual({ review: undefined, restored: false });
        keepEditedStart({ sfen: TWO_KINGS, moves: [], editing: true });
        clearEditedStart();
        expect(readEditedStart()).toBeNull();
    });

    it("別のページからの引き継ぎと、選んだ指しかけの対局を優先し、引き継ぎを消しても控えは残る", () => {
        keepEditedStart({ sfen: TWO_KINGS, moves: [], editing: true });
        savePlayHandoff({ sfen: "startpos", moves: ["7g7f"] });
        expect(readPlayOpening()).toEqual({
            review: { sfen: "startpos", moves: ["7g7f"] },
            restored: false,
        });
        requestResume("game");
        expect(readPlayOpening().review).toBeUndefined();
        clearPlayHandoff();
        expect(readPlayOpening().review).toEqual({ sfen: TWO_KINGS, moves: [] });
    });

    it("局面の編集を選んで来たら、前に並べた局面の続きを編集し、無ければ平手から編集する", () => {
        requestPositionEditor();
        expect(readPlayOpening()).toEqual({ restored: false, editing: "requested" });
        keepEditedStart({ sfen: TWO_KINGS, moves: [], editing: false });
        expect(readPlayOpening()).toEqual({
            review: { sfen: TWO_KINGS, moves: [] },
            restored: true,
            editing: "requested",
        });
        clearPlayHandoff();
        expect(readPlayOpening().editing).toBeUndefined();
        expect(readEditedStart()).not.toBeNull();
    });

    it.each([
        "not json",
        "42",
        "{}",
        JSON.stringify({ startSfen: " ", moves: [], editing: true }),
        JSON.stringify({ startSfen: TWO_KINGS, editing: true }),
        JSON.stringify({ startSfen: TWO_KINGS, moves: [7], editing: true }),
    ])("壊れた控え %s は捨てて平手から始める", (raw) => {
        window.sessionStorage.setItem(KEY, raw);
        expect(readPlayOpening().review).toBeUndefined();
    });
});
