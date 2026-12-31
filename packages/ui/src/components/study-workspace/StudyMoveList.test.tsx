import { createStudyDocumentFromMoves, type StudyScore } from "@shogi/app-core";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { StudyMoveList } from "./StudyMoveList";
import { cp, createTestStudy, TEST_LAYER_ID } from "./study-test-support";
import { buildStudyViewTree, resolveStudyLine } from "./studyView";

afterEach(cleanup);

it.each<{ score: StudyScore; label: string; className: string }>([
    { score: cp(129), label: "+129", className: "text-wafuu-shu" },
    { score: cp(-129), label: "-129", className: "text-wafuu-ai" },
    { score: cp(0), label: "+0", className: "text-wafuu-sumi" },
    { score: cp(0.1), label: "+0", className: "text-wafuu-sumi" },
    {
        score: { kind: "mate", winner: "gote", plies: 5 },
        label: "☖詰み5手",
        className: "text-wafuu-ai",
    },
])(
    "保存済み・読み中・取込の同じ値は着手側に関係なく同じ色: $label",
    ({ score, label, className }) => {
        const { doc, ids } = createTestStudy([null, score, score]);
        for (const id of ids.slice(1, 3))
            doc.tree.nodes[id].source = { kind: "csa", score, elapsedMs: null, pv: null };
        const { tree } = buildStudyViewTree(doc, TEST_LAYER_ID);
        render(
            <StudyMoveList
                doc={doc}
                tree={tree}
                line={ids.slice(0, 3)}
                currentNodeId={ids[2]}
                mainLineIds={new Set(ids)}
                live={{ nodeId: ids[2], score }}
                comparison={{ ais: [], selected: [], setLimit: () => {}, toggle: () => {} }}
                highlightKinds={new Map()}
                onSelect={() => {}}
                onBackToMainLine={() => {}}
            />,
        );
        const cells = screen.getAllByText(label, { exact: true });
        expect(cells).toHaveLength(4);
        for (const cell of cells)
            expect(cell.closest(".text-right")?.classList.contains(className)).toBe(true);
        const rootRow = screen.getByText("開始局面", { exact: true }).closest("button");
        if (!rootRow) throw new Error("開始局面の行が見つかりません");
        const missing = within(rootRow).getAllByText("—");
        expect(missing).toHaveLength(2);
        for (const empty of missing)
            expect(empty.parentElement?.classList.contains("text-wafuu-sumi")).toBe(true);
    },
);

it("最初の疑問手が見つかっても、指し手の列の位置を変えない", () => {
    const { doc, ids } = createTestStudy([cp(0), cp(10), cp(20)]);
    const { tree } = buildStudyViewTree(doc, TEST_LAYER_ID);
    const view = (kinds: ReadonlyMap<string, "blunder" | "dubious">) => (
        <StudyMoveList
            doc={doc}
            tree={tree}
            line={ids}
            currentNodeId={ids[0]}
            mainLineIds={new Set(ids)}
            comparison={{ ais: [], selected: [], setLimit: () => {}, toggle: () => {} }}
            highlightKinds={kinds}
            onSelect={() => {}}
            onBackToMainLine={() => {}}
        />
    );
    const { container, rerender } = render(view(new Map()));
    const layout = () => {
        const row = screen.getByText(/2六歩/).closest("button");
        const cells = [...(row?.children ?? [])];
        return [row?.className, cells.findIndex((cell) => cell.textContent?.includes("2六歩"))];
    };
    const before = layout();
    rerender(view(new Map([[ids[3], "dubious"]])));
    expect(container.querySelector('[role="img"]')).not.toBeNull();
    expect(layout()).toEqual(before);
});

it("詰みは数字の列に収まる長さに縮め、全文を読み上げに残す", () => {
    const { doc, ids } = createTestStudy([null, { kind: "mate", winner: "sente", plies: 15 }]);
    const { tree } = buildStudyViewTree(doc, TEST_LAYER_ID);
    render(
        <StudyMoveList
            doc={doc}
            tree={tree}
            line={ids}
            currentNodeId={ids[0]}
            mainLineIds={new Set(ids)}
            comparison={{ ais: [], selected: [], setLimit: () => {}, toggle: () => {} }}
            highlightKinds={new Map()}
            onSelect={() => {}}
            onBackToMainLine={() => {}}
        />,
    );
    const short = screen.getByText("+詰15");
    expect(short.getAttribute("aria-hidden")).toBe("true");
    expect(short.parentElement?.textContent).toBe("+詰15☗詰み15手");
});

it("長い棋譜で選択と読みが別のまとまりに移っても、元の行に表示を残さない", () => {
    const doc = createStudyDocumentFromMoves({
        id: "11111111-1111-4111-8111-111111111111",
        title: "手送り",
        origin: { kind: "paste", ref: null },
        startSfen: "startpos",
        moves: Array.from({ length: 10 }, () => ["5i5h", "5a5b", "5h5i", "5b5a"]).flat(),
    });
    const { tree } = buildStudyViewTree(doc, null);
    const line = resolveStudyLine(tree, tree.rootId);
    expect(line).toHaveLength(41);
    const props = {
        doc,
        tree,
        line,
        mainLineIds: new Set(line),
        comparison: { ais: [], selected: [], setLimit: () => {}, toggle: () => {} },
        highlightKinds: new Map(),
        onSelect: () => {},
        onBackToMainLine: () => {},
    };
    const row = (index: number, score: number) => (
        <StudyMoveList
            {...props}
            currentNodeId={line[index]}
            live={{ nodeId: line[index], score: cp(score) }}
        />
    );
    const { container, rerender } = render(row(31, 123));
    const buttons = container.querySelectorAll("ol > li > button");
    expect(buttons[31].getAttribute("aria-current")).toBe("true");
    rerender(row(32, 456));
    expect(container.querySelectorAll('ol [aria-current="true"]')).toHaveLength(1);
    expect(buttons[32].getAttribute("aria-current")).toBe("true");
    expect(screen.queryByText("+123")).toBeNull();
    expect(within(buttons[32] as HTMLElement).getByText("+456")).toBeTruthy();
});

it("手の無いノートでだけ、開始局面の下に案内を出す", () => {
    const { doc, ids } = createTestStudy();
    const { tree } = buildStudyViewTree(doc, null);
    const list = (line: string[], emptyHint?: string) => (
        <StudyMoveList
            doc={doc}
            tree={tree}
            line={line}
            currentNodeId={ids[0]}
            mainLineIds={new Set(ids)}
            comparison={{ ais: [], selected: [], setLimit: () => {}, toggle: () => {} }}
            highlightKinds={new Map()}
            emptyHint={emptyHint}
            onSelect={() => {}}
            onBackToMainLine={() => {}}
        />
    );
    const { rerender } = render(list([ids[0]], "盤で指す"));
    expect(screen.getByText("盤で指す")).toBeTruthy();
    rerender(list(ids.slice(0, 2), "盤で指す"));
    expect(screen.queryByText("盤で指す")).toBeNull();
    rerender(list([ids[0]]));
    expect(screen.queryByText("盤で指す")).toBeNull();
});
