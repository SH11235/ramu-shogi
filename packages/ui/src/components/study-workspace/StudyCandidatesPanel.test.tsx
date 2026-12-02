import { applyStudyOps } from "@shogi/app-core";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { TooltipProvider } from "../tooltip";
import { StudyCandidatesPanel } from "./StudyCandidatesPanel";
import { cp, createTestStudy, putScoreOp, TEST_LAYER_ID } from "./study-test-support";
import { buildStudyViewTree, studyDisplayResults } from "./studyView";

it("パスを隠した読み筋の各操作はフォーカスとクリックで理由を伝える", async () => {
    const { doc, ids } = createTestStudy([cp(1)]);
    const pv = ["pass", "3c3d"];
    const note = applyStudyOps(doc, [putScoreOp(ids[0], cp(2), { pv })]);
    const node = buildStudyViewTree(note, TEST_LAYER_ID).tree.nodes.get(ids[0]);
    if (!node) throw Error("開始局面がありません");
    const notify = vi.fn(),
        preview = vi.fn(),
        add = vi.fn();
    render(
        <TooltipProvider>
            <StudyCandidatesPanel
                node={node}
                positionResult={studyDisplayResults(note, TEST_LAYER_ID).get(ids[0]) ?? null}
                source={{ kind: "csa", score: null, pv, elapsedMs: null }}
                visibleMainLine={new Set([ids[0]])}
                analysisMode={null}
                isPreparing={false}
                live={undefined}
                showLivePreview={false}
                onCancel={vi.fn()}
                onDisabledReason={notify}
                onPreviewPv={preview}
                onAddPvAsVariation={add}
            />
        </TooltipProvider>,
    );
    const reason = "パスの変化は隠しています（解析の設定の「パスを使う」で表示）";
    for (const name of [
        "候補 1 の読み筋を盤で見る",
        "候補 1 の読み筋を変化として追加",
        "取り込んだ読み筋を見る",
    ]) {
        const description = `${name}（${reason}）`;
        const button = screen.getByRole("button", {
            name,
            description,
        }) as HTMLButtonElement;
        expect(button.disabled).toBe(true);
        const trigger = screen.getByRole("button", {
            name: `${name}を使えない理由`,
            description,
        });
        act(() => trigger.focus());
        expect((await screen.findByRole("tooltip")).textContent).toBe(description);
        fireEvent.click(trigger);
        expect(notify).toHaveBeenLastCalledWith(description);
        expect(preview).not.toHaveBeenCalled();
        expect(add).not.toHaveBeenCalled();
        act(() => trigger.blur());
    }
});
