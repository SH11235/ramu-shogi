import { STUDY_HIRATE_SFEN } from "@shogi/app-core";
import type { AddedStatus } from "@shogi/book-client";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MovesRow, movesHeight } from "./AddedRow";
import type { ListedMove } from "./entries";

afterEach(cleanup);

const STATUS: AddedStatus = { connected: true, known: true, value: 31, before: null };
const NAMES = ["☗3六歩", "☖8六歩", "☗8六歩"];
const nameOf = ({ step }: ListedMove) => NAMES[step.ply - 12];
const move = (
    index: number,
    status: AddedStatus | null = STATUS,
    step: Partial<ListedMove["step"]> = {},
): ListedMove => ({
    step: {
        sfen: `${STUDY_HIRATE_SFEN} ${index}`,
        ply: 12 + index,
        usi: "3g3f",
        value: 31,
        depth: 16,
        ...step,
    },
    status,
    line: null,
});

function show(change: Partial<Parameters<typeof MovesRow>[0]> = {}) {
    const props = {
        title: "角換わり ☖3二金 の次",
        paths: [[move(0)]],
        width: 480,
        pending: false,
        skipped: false,
        nameOf,
        isCurrent: () => false,
        locked: false,
        onOpen: vi.fn(),
        onUndo: vi.fn(),
        ...change,
    };
    return { ...props, ...render(<MovesRow {...props} />) };
}

it.each([
    ["足した手", STATUS, false, "+31深さ 16"],
    ["元の定跡にある手", { ...STATUS, before: { value: 38 } }, false, "+38 → +31深さ 16"],
    ["値の変わらない手", { ...STATUS, before: { value: 31 } }, false, "+31深さ 16"],
    ["元は値が無い手", { ...STATUS, before: { value: null } }, false, "+31深さ 16"],
    ["先の手から値が決まった手", { ...STATUS, value: 20 }, false, "+20先の手の値"],
    ["値の決まらない手", { ...STATUS, value: null }, false, "—値なし"],
    ["調べている間", null, true, ""],
])("%s の値", (_, status, pending, expected) => {
    const { container } = show({ paths: [[move(0, status)]], pending, onUndo: undefined });
    expect(container.textContent).toBe(`角換わり ☖3二金 の次13☗3六歩${expected}`);
});

it("深さの分からない手には、値だけを書く", () => {
    const { container } = show({ paths: [[move(0, STATUS, { depth: 0 })]], onUndo: undefined });
    expect(container.textContent).toMatch(/\+31$/);
});

it("一緒に足した途中の手の値は、読んで入れた値と書き分ける", () => {
    show({ paths: [[move(0, STATUS, { value: null, depth: 0 })]] });
    screen.getByText("先の手の値");
});

it("書き出すまで値が決まらない手は、値なしと書かない", () => {
    show({ paths: [[move(0, { ...STATUS, value: null })]], skipped: true });
    screen.getByText("書き出すと決まります");
});

it("定跡からつながっていない手だけに、そう書く", () => {
    show({ paths: [[move(0, { ...STATUS, connected: false })]] });
    screen.getByText(/定跡からつながっていません$/);
});

it("続けて足した手を矢印でつなぎ、手ごとに押せて、取り消すのは全部まとめてにする", () => {
    const { onOpen, onUndo, container } = show({ paths: [[move(0), move(1)], [move(2)]] });
    expect(container.textContent).toContain("13☗3六歩→14☖8六歩+31深さ 1615☗8六歩+31深さ 16");
    fireEvent.click(screen.getByRole("button", { name: "14手目 ☖8六歩" }));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ step: move(1).step }));
    fireEvent.click(screen.getByRole("button", { name: `${NAMES.join(" ")} 3手を取り消す` }));
    expect(onUndo).toHaveBeenCalledOnce();
});

it("分かれた手は、同じ手数の手の真下から書き、入らなければ字下げだけにする", () => {
    const fork = { ...move(1), step: { ...move(1).step, usi: "4g4f" } };
    const paths = [[move(0), move(1)], [fork]];
    const indents = (width: number) => {
        const { container, unmount } = show({ paths, width });
        const rows = [...container.querySelectorAll<HTMLElement>("[style*=padding-inline-start]")];
        const [cell] = rows[0].querySelectorAll<HTMLElement>("span[style*=width]");
        const found = [cell.style.width, ...rows.map((row) => row.style.paddingInlineStart)];
        unmount();
        return found;
    };
    const [cell, main, branch] = indents(480);
    expect([main, branch]).toEqual(["0rem", cell]);
    expect(indents(200).slice(1)).toEqual(["0rem", "1.5rem"]);
});

it("ファイルの中の手には、取り消すボタンを出さない", () => {
    show({ onUndo: undefined });
    expect(screen.getAllByRole("button")).toHaveLength(1);
});

it("幅に入らない手は次の段へ送り、段の数だけ項目を高くする", () => {
    const path = [move(0), move(1), move(2)];
    const one = movesHeight([path], nameOf, 800);
    const more = movesHeight([path], nameOf, 260);
    expect(more).toBeGreaterThan(one);
    expect(movesHeight([[move(0)], [move(1)]], nameOf, 800) - one).toBe(36);
    expect(one - movesHeight([path], nameOf, 800, false)).toBe(36);
});
