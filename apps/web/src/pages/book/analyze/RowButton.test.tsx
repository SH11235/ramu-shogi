import { createTranslator, loadCatalog, setActiveTranslator } from "@shogi/i18n";
import { installSourceTranslatorForTests } from "@shogi/i18n/testing";
import { actionRoom, isSlim } from "@shogi/ui/components/book/BookCandidate";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RowActions } from "./adding";
import { actionsWidth, RowButtons, type RowFit } from "./RowButton";

const NONE: RowActions = { put: null, undo: null, source: null };
const revise: RowActions["put"] = { kind: "revise", steps: [] };
const undo: RowActions["undo"] = { kind: "undo", id: "a", count: 2 };

const WIDE: RowFit = { slim: false, room: 200 };
const SLIM: RowFit = { slim: true, room: 54 };
/** 幅 `width` の表の行。 */
const fitAt = (width: number): RowFit => ({ slim: isSlim(width), room: actionRoom(width) });
const readAt = (ply: number): RowActions => ({ ...NONE, source: { ply } });

function show(actions: RowActions, fit = WIDE) {
    const on = { onPut: vi.fn(), onUndo: vi.fn(), onSource: vi.fn(), onLook: vi.fn() };
    render(
        <RowButtons
            actions={actions}
            move="☗2四歩"
            fit={fit}
            best={false}
            busy={false}
            locked={false}
            {...on}
        />,
    );
    return on;
}

const names = () => screen.queryAllByRole("button").map((button) => button.textContent);

describe("RowButtons", () => {
    afterEach(cleanup);

    it("値を替えるのと取り消すのを並べ、狭い行では取り消す方だけにする", () => {
        show({ ...NONE, put: revise, undo });
        expect(names()).toEqual(["替える", "2手取り消す"]);
        cleanup();
        show({ ...NONE, put: revise, undo }, SLIM);
        expect(names()).toEqual(["2手取り消す"]);
    });

    it("値が先の手から決まる行では、その手の手数を書いたボタンを出し、押すとそこへ移る", () => {
        const { onSource } = show(readAt(31));
        fireEvent.click(screen.getByRole("button", { name: "☗2四歩 31手目を読む" }));
        expect(onSource).toHaveBeenCalledOnce();
    });

    it.each([
        [320, 31, "先を読む"],
        [326, 9, "先を読む"],
        [334, 9, "9手目を読む"],
        [334, 31, "31手目を読む"],
        [334, 101, "先を読む"],
        [340, 101, "101手目を読む"],
        [299, 31, "先を読む"],
    ])("幅 %i の表では、%i 手目へ移るボタンに「%s」と書き、2 段にしない", (width, ply, text) => {
        const fit = fitAt(width);
        show(readAt(ply), fit);
        expect(names().map((name) => name?.replace("\u200b", ""))).toEqual([text]);
        expect(screen.getByRole("button", { name: `☗2四歩 ${ply}手目を読む` })).toBeTruthy();
        if (text !== "先を読む")
            expect(actionsWidth(readAt(ply), fit)).toBeLessThanOrEqual(fit.room);
    });

    it("幅 300 からは、ツリーの列でも、値を替えるボタンを省かない", () => {
        show({ ...NONE, put: revise, undo }, fitAt(300));
        expect(names()).toEqual(["替える", "2手取り消す"]);
    });
});

describe("actionsWidth", () => {
    afterEach(() => installSourceTranslatorForTests());

    it("並べる 2 つの字が入る幅を取り、狭い行の 1 つはその分だけ狭くする", () => {
        const both = { ...NONE, put: revise, undo };
        expect(actionsWidth(both, WIDE)).toBeGreaterThan(
            actionsWidth({ ...NONE, undo }, WIDE) + 12,
        );
        expect(actionsWidth(both, SLIM)).toBe(actionsWidth({ ...NONE, undo }, SLIM));
        expect(actionsWidth(both, SLIM)).toBeLessThan(actionsWidth(both, WIDE));
    });

    it("手数の桁が増えて手数を省くことになっても、ボタンを縮めない", () => {
        const fit = fitAt(334);
        expect(actionsWidth(readAt(100), fit)).toBeGreaterThanOrEqual(
            actionsWidth(readAt(99), fit),
        );
    });

    it("英語でも、9 手目と 10 手目のボタンを同じ幅にする", async () => {
        setActiveTranslator(createTranslator("en", await loadCatalog("en")));
        expect(actionsWidth(readAt(9), WIDE)).toBe(actionsWidth(readAt(10), WIDE));
        expect(actionsWidth(readAt(9), WIDE)).toBeGreaterThan(100);
    });

    it("何も置かない行は 0", () => {
        expect(actionsWidth(NONE, WIDE)).toBe(0);
    });
});
