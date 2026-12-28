import { isSlim } from "@shogi/ui/components/book/BookCandidate";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RowActions } from "./adding";
import { actionsWidth, RowButtons } from "./RowButton";

const NONE: RowActions = { put: null, undo: null, source: null };
const revise: RowActions["put"] = { kind: "revise", steps: [] };
const undo: RowActions["undo"] = { kind: "undo", id: "a", count: 2 };

function show(actions: RowActions, slim = false) {
    const on = { onPut: vi.fn(), onUndo: vi.fn(), onSource: vi.fn(), onLook: vi.fn() };
    render(
        <RowButtons
            actions={actions}
            move="☗2四歩"
            slim={slim}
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
        show({ ...NONE, put: revise, undo }, true);
        expect(names()).toEqual(["2手取り消す"]);
    });

    it("値が先の手から決まる行では、その手の手数を書いたボタンを出し、押すとそこへ移る", () => {
        const { onSource } = show({ ...NONE, source: { ply: 31 } });
        fireEvent.click(screen.getByRole("button", { name: "☗2四歩 31手目を読む" }));
        expect(onSource).toHaveBeenCalledOnce();
    });
});

describe("actionsWidth", () => {
    it("並べる 2 つの字が入る幅を取り、狭い行の 1 つはその分だけ狭くする", () => {
        const both = { ...NONE, put: revise, undo };
        expect(actionsWidth(both, false)).toBeGreaterThan(
            actionsWidth({ ...NONE, undo }, false) + 12,
        );
        expect(actionsWidth(both, true)).toBe(actionsWidth({ ...NONE, undo }, true));
        expect(actionsWidth(both, true)).toBeLessThan(actionsWidth(both, false));
    });

    it("詰めない行では、100 手を過ぎた手数の付いたボタンも 1 段に入る", () => {
        const width = [...Array(200).keys()].map((n) => 248 + n).find((width) => !isSlim(width));
        expect(actionsWidth({ ...NONE, source: { ply: 101 } }, false)).toBeLessThanOrEqual(
            // 手の名前・定跡の値・読んだ値と、ボタンの右の間。
            (width ?? 0) - 172 - 60 - 6,
        );
    });

    it("何も置かない行は 0", () => {
        expect(actionsWidth(NONE, false)).toBe(0);
    });
});
