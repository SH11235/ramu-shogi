import { beforeEach, describe, expect, it } from "vitest";
import {
    clearEditedStart,
    createEditedStartKeeper,
    readEditedStart,
    readPlayOpening,
} from "./editedStart";
import { clearPlayHandoff, requestResume, savePlayHandoff } from "./playHandoff";

const KEY = "ramu-play-edited-start";
const TWO_KINGS = "4k4/9/9/9/9/9/9/9/4K4 b - 1";
const EMPTY = "9/9/9/9/9/9/9/9/9 b - 1";

beforeEach(() => window.sessionStorage.clear());

describe("編集した開始局面の控え", () => {
    it("控えた局面と、編集の途中かどうかを読み戻す", () => {
        const keep = createEditedStartKeeper(false);
        keep({ sfen: EMPTY, editing: true });
        expect(readPlayOpening()).toEqual({
            review: { sfen: EMPTY, moves: [] },
            restored: true,
            editing: true,
        });
        keep({ sfen: TWO_KINGS, editing: false });
        expect(readEditedStart()).toEqual({ sfen: TWO_KINGS, editing: false });
    });

    it("平手や駒落ちに替えたときと、対局を始めたときに消える", () => {
        const keep = createEditedStartKeeper(false);
        keep({ sfen: TWO_KINGS, editing: true });
        keep(null);
        expect(readPlayOpening()).toEqual({ review: undefined, restored: false, editing: false });
        keep({ sfen: TWO_KINGS, editing: true });
        clearEditedStart();
        expect(readEditedStart()).toBeNull();
    });

    it("別のページからの引き継ぎと、選んだ指しかけの対局を優先し、引き継ぎを消しても控えは残る", () => {
        createEditedStartKeeper(false)({ sfen: TWO_KINGS, editing: true });
        savePlayHandoff({ sfen: "startpos", moves: ["7g7f"] });
        expect(readPlayOpening()).toEqual({
            review: { sfen: "startpos", moves: ["7g7f"] },
            restored: false,
            editing: false,
        });
        requestResume("game");
        expect(readPlayOpening().review).toBeUndefined();
        clearPlayHandoff();
        expect(readPlayOpening().review).toEqual({ sfen: TWO_KINGS, moves: [] });
    });

    it("引き継いだだけの局面は控えず、編集したら控える", () => {
        const keep = createEditedStartKeeper(false);
        keep({ sfen: TWO_KINGS, editing: false });
        expect(readEditedStart()).toBeNull();
        keep({ sfen: TWO_KINGS, editing: true });
        keep({ sfen: TWO_KINGS, editing: false });
        expect(readEditedStart()).toEqual({ sfen: TWO_KINGS, editing: false });
    });

    it("控えから始めた局面は、編集を開き直さなくても控え続ける", () => {
        createEditedStartKeeper(true)({ sfen: TWO_KINGS, editing: false });
        expect(readEditedStart()).toEqual({ sfen: TWO_KINGS, editing: false });
    });

    it.each(["not json", "42", "{}", JSON.stringify({ startSfen: " ", editing: true })])(
        "壊れた控え %s は捨てて平手から始める",
        (raw) => {
            window.sessionStorage.setItem(KEY, raw);
            expect(readPlayOpening().review).toBeUndefined();
        },
    );
});
