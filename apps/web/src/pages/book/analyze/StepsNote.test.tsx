import type { AddedGroup } from "@shogi/book-client";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { HIRATE, testGroup } from "../book-test-support";
import { walkLine } from "../positions";
import { type BookViewer, BookViewerContext } from "../viewer/context";
import { StepsNote } from "./StepsNote";

afterEach(cleanup);

/** 2 手目から定跡に無い手順の、3 手目の局面。 */
const POINTS = walkLine({ start: HIRATE, startPly: 0, moves: ["2g2f", "8c8d", "2f2e"] });
const LINE = POINTS.map((point, i) => ({
    ...point,
    known: i === 0,
    moves: i === 0 ? [{ usi: "2g2f", value: 40, loss: 0, depth: 1, origin: "book" as const }] : [],
    passed: true,
}));

function show(index: number, groups: AddedGroup[] = [], writable = true) {
    const onUndo = vi.fn();
    const viewer = { line: LINE, state: { writable, additions: { groups } } };
    const usis = ["2g2f", "8c8d", "2f2e", "8d8e"];
    const rows = [{ usi: usis[index], book: null, rank: null, read: null }];
    const { container } = render(
        <BookViewerContext value={viewer as unknown as BookViewer}>
            <StepsNote at={LINE[index]} rows={rows} busy={false} onUndo={onUndo} />
        </BookViewerContext>,
    );
    return { onUndo, text: container.textContent };
}

it("途中の手も一緒に足すときだけ、その手の名前を出す", () => {
    expect(show(3).text).toContain("☖8四歩 → ☗2五歩");
    cleanup();
    expect(show(0).text).toBe("");
});

it("続けて足した手があれば、一緒に消える手を全部書いて、まとめて取り消せる", () => {
    const steps = POINTS.slice(1, 3).map(({ sfen, ply }, i) => ({
        sfen,
        ply,
        usi: ["8c8d", "2f2e"][i],
        value: 1,
        depth: 1,
    }));
    const first = testGroup({
        id: "元",
        steps: steps.slice(0, 1),
        line: { start: HIRATE, startPly: 0, moves: ["2g2f"] },
        status: [{ connected: true, known: true, value: 1, before: null }],
    });
    const next = testGroup({
        id: "続き",
        steps: steps.slice(1),
        line: { start: HIRATE, startPly: 0, moves: ["2g2f", "8c8d"] },
        status: [{ connected: true, known: false, value: 1, before: null }],
    });
    const { onUndo } = show(1, [first, next]);
    fireEvent.click(screen.getByRole("button", { name: "☖8四歩 → ☗2五歩 取り消す" }));
    expect(onUndo).toHaveBeenCalledExactlyOnceWith("元");
    cleanup();
    show(1, [first]);
    expect(screen.queryByRole("button")).toBeNull();
});

it("別のタブで足している間は、足せないことだけを書く", () => {
    expect(show(3, [], false).text).not.toContain("☖8四歩");
});
