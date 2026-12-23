import { applyStudyOps } from "@shogi/app-core";
import { createTranslator, loadCatalog, setActiveTranslator } from "@shogi/i18n";
import { installSourceTranslatorForTests } from "@shogi/i18n/testing";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TooltipProvider } from "../tooltip";
import { StudyCandidatesPanel } from "./StudyCandidatesPanel";
import { cp, createTestStudy, putScoreOp, TEST_LAYER_ID } from "./study-test-support";
import { buildStudyViewTree, studyDisplayResults } from "./studyView";

afterEach(() => installSourceTranslatorForTests());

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

it("詰めた欄では、定跡の木への印を候補手の一覧の後ろに置く", () => {
    const { doc, ids } = createTestStudy([cp(1)]);
    const note = applyStudyOps(doc, [putScoreOp(ids[0], cp(2), { pv: ["7g7f"] })]);
    const node = buildStudyViewTree(note, TEST_LAYER_ID).tree.nodes.get(ids[0]);
    if (!node) throw Error("開始局面がありません");
    const view = (compact: boolean) => (
        <TooltipProvider>
            <StudyCandidatesPanel
                compact={compact}
                node={node}
                source={null}
                positionResult={studyDisplayResults(note, TEST_LAYER_ID).get(ids[0]) ?? null}
                visibleMainLine={new Set([ids[0]])}
                analysisMode={null}
                isPreparing={false}
                live={undefined}
                showLivePreview={false}
                treeRequest={{ enabled: false, toggle: vi.fn() }}
                onCancel={vi.fn()}
                onDisabledReason={vi.fn()}
                onPreviewPv={vi.fn()}
                onAddPvAsVariation={vi.fn()}
            />
        </TooltipProvider>
    );
    const treeFollowsList = () => {
        const tree = screen.getByRole("button", { name: "この先を木で読む" });
        const list = screen.getByRole("list");
        return Boolean(list.compareDocumentPosition(tree) & Node.DOCUMENT_POSITION_FOLLOWING);
    };
    const { rerender } = render(view(false));
    expect(treeFollowsList()).toBe(false);
    rerender(view(true));
    expect(treeFollowsList()).toBe(true);
});

it("読み筋をたどっている間は、上下のキーを読み筋の送りに譲り、元の局面に木の印を付けさせない", () => {
    const { doc, ids } = createTestStudy([cp(1)]);
    const pv = ["7g7f"];
    const note = applyStudyOps(doc, [putScoreOp(ids[0], cp(2), { pv })]);
    const node = buildStudyViewTree(note, TEST_LAYER_ID).tree.nodes.get(ids[0]);
    if (!node) throw Error("開始局面がありません");
    const view = (walking: boolean) => (
        <TooltipProvider>
            <StudyCandidatesPanel
                compact
                scrollable
                node={node}
                source={null}
                positionResult={studyDisplayResults(note, TEST_LAYER_ID).get(ids[0]) ?? null}
                visibleMainLine={new Set([ids[0]])}
                analysisMode={null}
                isPreparing={false}
                live={undefined}
                showLivePreview={false}
                walkingPv={walking ? { nodeId: ids[0], pv, index: 1, playing: false } : undefined}
                treeRequest={{ enabled: false, toggle: vi.fn() }}
                onCancel={vi.fn()}
                onDisabledReason={vi.fn()}
                onPreviewPv={vi.fn()}
                onAddPvAsVariation={vi.fn()}
            />
        </TooltipProvider>
    );
    const { container, rerender } = render(view(false));
    const mark = () => screen.getByRole<HTMLButtonElement>("button", { name: /木で読む/ });
    expect(container.querySelector("[data-kifu-scroll]")).not.toBeNull();
    expect(mark().disabled).toBe(false);
    rerender(view(true));
    expect(container.querySelector("[data-kifu-scroll]")).toBeNull();
    expect(mark().disabled).toBe(true);
});

it("英語では、候補手と読み筋を棋譜の一覧と同じ表記にする", async () => {
    setActiveTranslator(createTranslator("en", await loadCatalog("en")));
    const { doc, ids } = createTestStudy([cp(1)]);
    const note = applyStudyOps(doc, [putScoreOp(ids[0], cp(2), { pv: ["7g7f", "3c3d", "8h2b+"] })]);
    const node = buildStudyViewTree(note, TEST_LAYER_ID).tree.nodes.get(ids[0]);
    if (!node) throw Error("開始局面がありません");
    render(
        <TooltipProvider>
            <StudyCandidatesPanel
                node={node}
                source={null}
                positionResult={studyDisplayResults(note, TEST_LAYER_ID).get(ids[0]) ?? null}
                visibleMainLine={null}
                analysisMode={null}
                isPreparing={false}
                live={undefined}
                showLivePreview={false}
                onCancel={vi.fn()}
                onDisabledReason={vi.fn()}
                onPreviewPv={vi.fn()}
                onAddPvAsVariation={vi.fn()}
            />
        </TooltipProvider>,
    );
    expect(screen.getByText("☗ P-76")).toBeTruthy();
    expect(screen.getByText("☖ P-34 ☗ Bx22+")).toBeTruthy();
});
