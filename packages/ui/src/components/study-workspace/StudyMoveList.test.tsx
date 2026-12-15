import type { StudyScore } from "@shogi/app-core";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { StudyMoveList } from "./StudyMoveList";
import { cp, createTestStudy, TEST_LAYER_ID } from "./study-test-support";
import { buildStudyViewTree } from "./studyView";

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
        for (const cell of cells) expect(cell.classList.contains(className)).toBe(true);
        const rootRow = screen.getByText("開始局面", { exact: true }).closest("button");
        if (!rootRow) throw new Error("開始局面の行が見つかりません");
        const missing = within(rootRow).getAllByText("—");
        expect(missing).toHaveLength(2);
        for (const empty of missing)
            expect(empty.parentElement?.classList.contains("text-wafuu-sumi")).toBe(true);
    },
);
