import { applyStudyOps } from "@shogi/app-core";
import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { type StudyAiComparison, StudyBestMoves } from "./StudyAiComparison";
import { cp, createTestStudy, putScoreOp, TEST_LAYER_ID } from "./study-test-support";
import { buildStudyViewTree, studyDisplayResults } from "./studyView";

it("最善手の違いを色で示し、その先の読み筋を移動元なしで最大4手表示する", () => {
    const { doc, ids } = createTestStudy([null]);
    const id = ids[0];
    const note = applyStudyOps(doc, [putScoreOp(id, cp(41), { pv: ["7g7f"] })]);
    const other = applyStudyOps(doc, [
        putScoreOp(id, cp(-20), { pv: ["2g2f", "8c8d", "2f2e", "8d8e", "2e2d", "8e8f"] }),
    ]);
    const node = buildStudyViewTree(note, TEST_LAYER_ID).tree.nodes.get(id);
    if (!node) throw Error("開始局面がありません");
    const selected: StudyAiComparison["selected"] = [note, other].map((document, index) => ({
        key: String(index),
        count: 1,
        number: index + 1,
        name: String(index + 1),
        selected: true,
        layer: document.layers[0],
        color: "",
        badgeClass: "",
        results: studyDisplayResults(document, TEST_LAYER_ID),
    }));
    render(
        <StudyBestMoves
            node={node}
            title="開始局面"
            selected={selected}
            currentResult={note.layers[0].results[id]}
            visibleMainLine={null}
        />,
    );
    const table = () => within(screen.getByRole("table", { name: "開始局面の最善手" }));
    expect(
        table()
            .getAllByRole("columnheader")
            .map((cell) => cell.textContent),
    ).toEqual(["AI", "最善手", "深さ", "読み筋"]);
    const baseline = within(table().getAllByRole("row")[1]).getAllByRole("cell");
    expect(baseline[0].classList.contains("text-wafuu-shu")).toBe(false);
    expect(baseline[2].textContent).toBe("");
    const cells = within(table().getAllByRole("row")[2]).getAllByRole("cell");
    expect(cells[0].classList.contains("text-wafuu-shu")).toBe(true);
    expect(cells[0].textContent).toBe("☗2六歩");
    expect(cells[2].textContent).toBe("☖8四歩 ☗2五歩 ☖8五歩 ☗2四歩");
});
