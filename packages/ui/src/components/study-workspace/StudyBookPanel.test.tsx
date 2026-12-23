import { applyUsiMoveStrict, createInitialPositionState, positionToBookKey } from "@shogi/app-core";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../tooltip";
import { StudyBookPanel, type StudyBookPanelState } from "./StudyBookPanel";
import { createTestStudy, TEST_LAYER_ID } from "./study-test-support";
import { buildStudyViewTree } from "./studyView";
import { useStudyBook } from "./useStudyBook";

const { doc, ids } = createTestStudy();
const tree = buildStudyViewTree(doc, TEST_LAYER_ID).tree;
const nodeAt = (ply: number) => {
    const node = tree.nodes.get(ids[ply]);
    if (!node) throw Error(`${ply} 手目の局面がありません`);
    return node;
};

const keyAfter = (...moves: string[]): string => {
    let state = createInitialPositionState();
    for (const move of moves) {
        const result = applyUsiMoveStrict(state, move);
        if (!result.ok) throw Error(move);
        state = result.next;
    }
    return positionToBookKey(state);
};

const bookFile = (entries: Record<string, string[]>, name = "book.db"): File =>
    new File(
        [
            [
                "#YANEURAOU-DB2016 1.00",
                ...Object.keys(entries)
                    .sort()
                    .flatMap((key) => [`sfen ${key} 1`, ...entries[key]]),
                "",
            ].join("\n"),
        ],
        name,
    );

const renderPanel = (
    state: StudyBookPanelState,
    props: Partial<Parameters<typeof StudyBookPanel>[0]> = {},
) => {
    const handlers = { onOpenFile: vi.fn(), onClose: vi.fn(), onPlayMove: vi.fn() };
    render(
        <TooltipProvider>
            <StudyBookPanel state={state} node={nodeAt(3)} canAddMoves {...handlers} {...props} />
        </TooltipProvider>,
    );
    return handlers;
};

describe("StudyBookPanel", () => {
    it("盤にほかの局面を出している間は、ノートにある手も選べない", () => {
        renderPanel(
            {
                kind: "ready",
                fileName: "book.db",
                moves: [{ usi: "8c8d", value: 10, count: null, inNote: true }],
            },
            { disabled: true },
        );
        expect(screen.getByRole<HTMLButtonElement>("button", { name: /8四歩/ }).disabled).toBe(
            true,
        );
    });

    it("開く前は見出しと定跡ファイルを選ぶボタンを出し、選んだファイルを渡す", () => {
        const { onOpenFile } = renderPanel({ kind: "closed" });
        expect(screen.getByRole("button", { name: "定跡ファイルを選ぶ" })).toBeTruthy();
        const file = new File(["x"], "book.db");
        fireEvent.change(screen.getByLabelText("定跡ファイルを選ぶ", { selector: "input" }), {
            target: { files: [file] },
        });
        expect(onOpenFile).toHaveBeenCalledWith(file);
    });

    it("定跡手を押すとその手へ進む。ノートに無い手は、足せないノートでは押せない", () => {
        const state: StudyBookPanelState = {
            kind: "ready",
            fileName: "book.db",
            moves: [
                { usi: "8c8d", value: 45, count: 1520, inNote: true },
                { usi: "4c4d", value: -12, count: null, inNote: false },
            ],
        };
        const { onPlayMove } = renderPanel(state, { canAddMoves: false });
        const inNote = screen.getByRole("button", { name: "☖8四歩(83)へ進む" });
        fireEvent.click(inNote);
        expect(onPlayMove).toHaveBeenCalledWith("8c8d");
        expect(inNote.textContent).toContain("+45");
        expect(inNote.textContent).toContain("1520");
        expect(
            (screen.getByRole("button", { name: "☖4四歩(43)へ進む" }) as HTMLButtonElement)
                .disabled,
        ).toBe(true);
    });

    it("回数の書かれていない定跡では回数の列を出さず、定跡に無い局面はその旨を 1 行で出す", () => {
        renderPanel({
            kind: "ready",
            fileName: "book.db",
            moves: [{ usi: "8c8d", value: null, count: 0, inNote: false }],
        });
        expect(screen.queryByText("回数")).toBeNull();
        renderPanel({ kind: "ready", fileName: "book.db", moves: null });
        expect(screen.getByText("定跡にない局面")).toBeTruthy();
    });
});

describe("useStudyBook", () => {
    it("後手番の局面では定跡の値の符号を返し、指せない手を並べず、ノートにある手に印を付ける", async () => {
        const node = nodeAt(3);
        const { result } = renderHook(() => useStudyBook(node, new Set(["8c8d"])));
        act(() =>
            result.current.openFile(
                bookFile({
                    [keyAfter("7g7f", "3c3d", "2g2f")]: [
                        "8c8d none -45 30 1520",
                        "4c4d none 12 0 0",
                        "7g7f none 0 0 0",
                    ],
                }),
            ),
        );
        await waitFor(() => expect(result.current.state.kind).toBe("ready"));
        expect(result.current.state).toEqual({
            kind: "ready",
            fileName: "book.db",
            moves: [
                { usi: "8c8d", value: 45, count: 1520, inNote: true },
                { usi: "4c4d", value: -12, count: 0, inNote: false },
            ],
        });
    });

    it("局面の順に並んでいないファイルは、理由を出して開かない", async () => {
        const { result } = renderHook(() => useStudyBook(nodeAt(0), new Set()));
        const text = [
            "#YANEURAOU-DB2016 1.00",
            // 平手の局面のキーは、▲7六歩の後の局面のキーより文字の順で後ろにある。
            `sfen ${keyAfter()} 0`,
            "7g7f none 0 0 0",
            `sfen ${keyAfter("7g7f")} 1`,
            "3c3d none 0 0 0",
        ].join("\n");
        act(() => result.current.openFile(new File([text], "bad.db")));
        await waitFor(() => expect(result.current.state.kind).toBe("error"));
        expect(result.current.state).toMatchObject({
            message: "局面の順に並んでいない定跡ファイルは開けません",
        });
        act(() => result.current.close());
        expect(result.current.state).toEqual({ kind: "closed" });
    });
});
