import { applyStudyOps, type StudyCandidate } from "@shogi/app-core";
import { createTranslator, loadCatalog, setActiveTranslator } from "@shogi/i18n";
import { installSourceTranslatorForTests } from "@shogi/i18n/testing";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { TooltipProvider } from "../tooltip";
import { StudyCandidatesPanel } from "./StudyCandidatesPanel";
import { cp, createTestStudy, putScoreOp, TEST_LAYER_ID } from "./study-test-support";
import { buildStudyStructureTree, buildStudyViewTree, studyDisplayResults } from "./studyView";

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
                positionResult={
                    studyDisplayResults(
                        note,
                        TEST_LAYER_ID,
                        buildStudyStructureTree(note).tree,
                    ).get(ids[0]) ?? null
                }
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
        "棋譜の読み筋を見る",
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

it("定跡の木への印は、送らずに押せるよう候補手の一覧より前の見出しの行に置く", () => {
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
                positionResult={
                    studyDisplayResults(
                        note,
                        TEST_LAYER_ID,
                        buildStudyStructureTree(note).tree,
                    ).get(ids[0]) ?? null
                }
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
    const { rerender } = render(view(false));
    for (const compact of [false, true]) {
        rerender(view(compact));
        const tree = screen.getByRole("button", { name: "この先を木で読む" });
        const list = screen.getByRole("list");
        expect(Boolean(tree.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(
            true,
        );
    }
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
                positionResult={
                    studyDisplayResults(
                        note,
                        TEST_LAYER_ID,
                        buildStudyStructureTree(note).tree,
                    ).get(ids[0]) ?? null
                }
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
    expect(screen.getByTitle("☗ P-76")).toBeTruthy();
    expect(screen.getByText("☖ P-34 ☗ Bx22+")).toBeTruthy();
});

const panelFor = (
    candidates: readonly Partial<StudyCandidate>[],
    props: Partial<ComponentProps<typeof StudyCandidatesPanel>> = {},
) => {
    const { doc, ids } = createTestStudy([null]);
    const op = putScoreOp(ids[0], cp(2));
    const ops =
        candidates.length === 0
            ? []
            : [
                  {
                      ...op,
                      result: {
                          ...op.result,
                          candidates: candidates.map((candidate, index) => ({
                              rank: index + 1,
                              score: cp(10),
                              depth: op.result.depth,
                              seldepth: null,
                              pv: ["7g7f"],
                              ...candidate,
                          })),
                      },
                  },
              ];
    const note = applyStudyOps(doc, ops);
    const node = buildStudyViewTree(note, TEST_LAYER_ID).tree.nodes.get(ids[0]);
    if (!node) throw Error("開始局面がありません");
    return (
        <TooltipProvider>
            <StudyCandidatesPanel
                node={node}
                source={null}
                positionResult={
                    candidates.length > 0
                        ? (studyDisplayResults(
                              note,
                              TEST_LAYER_ID,
                              buildStudyStructureTree(note).tree,
                          ).get(ids[0]) ?? null)
                        : null
                }
                analysisMode={null}
                isPreparing={false}
                live={undefined}
                showLivePreview={false}
                rowCount={3}
                empty={{ text: "始め方の案内" }}
                onCancel={vi.fn()}
                onDisabledReason={vi.fn()}
                onPreviewPv={vi.fn()}
                onAddPvAsVariation={vi.fn()}
                {...props}
            />
        </TooltipProvider>
    );
};
const slots = () => document.querySelectorAll("[data-candidate-slot]").length;
const rows = () => document.querySelectorAll("[data-candidate-rank]").length;

it("候補手が何本届いていても、設定の数だけ行の場所を取っておく", () => {
    const { rerender } = render(panelFor([]));
    expect([slots(), rows()]).toEqual([3, 0]);
    rerender(panelFor([{}]));
    expect([slots(), rows()]).toEqual([3, 1]);
    rerender(panelFor([{}, { pv: ["2g2f"] }, { pv: ["5g5f"] }]));
    expect([slots(), rows()]).toEqual([3, 3]);
    // 合法手の数より多い行は、埋まることが無い。
    rerender(panelFor([{}], { rootMoveCount: 2 }));
    expect([slots(), rows()]).toEqual([2, 1]);
});

it("記録も読みも無いときだけ、始め方の案内を出す", () => {
    const { rerender } = render(panelFor([]));
    expect(screen.getByText("始め方の案内")).toBeTruthy();
    rerender(panelFor([{}]));
    expect(screen.queryByText("始め方の案内")).toBeNull();
});

it("選んでいる読み方の答えだけを出し、「読む」に戻せば候補手に戻る", () => {
    const mate: ComponentProps<typeof StudyCandidatesPanel>["mate"] = {
        state: {
            status: "done",
            mate: { kind: "noMate" },
            mateMs: 10,
            threat: null,
            threatMs: null,
        },
        moveLabel: null,
        shortest: { state: undefined, onStart: vi.fn(), onStop: vi.fn() },
    };
    const heading = () => screen.queryByRole("region", { name: "詰み探索" });
    const { rerender } = render(panelFor([{}], { mate, readKind: "mate" }));
    expect(heading()).toBeTruthy();
    expect(rows()).toBe(0);
    rerender(panelFor([{}], { mate, readKind: "read" }));
    expect(heading()).toBeNull();
    expect(rows()).toBe(1);
});

it("「詰み」を選んでいても、詰みの結果が無い局面では、保存した候補手を出し続ける", () => {
    const mate: ComponentProps<typeof StudyCandidatesPanel>["mate"] = {
        state: undefined,
        moveLabel: null,
        shortest: { state: undefined, onStart: vi.fn(), onStop: vi.fn() },
    };
    const { rerender } = render(panelFor([{}], { mate, readKind: "mate" }));
    expect(rows()).toBe(1);
    expect(screen.queryByText("始め方の案内")).toBeNull();
    // 候補手も無いときだけ、始め方を案内する。
    rerender(panelFor([], { mate, readKind: "mate" }));
    expect(screen.getByText("始め方の案内")).toBeTruthy();
    // 詰み探索がすぐ始まるときは、始まるまでの一瞬だけ候補手を挟まない。
    rerender(panelFor([{}], { mate, readKind: "mate", mateStarting: true }));
    expect(rows()).toBe(0);
});

it("詰みまで読み切った候補は深さの数を出さず、前の段の値と詰みでない候補は深さを出す", () => {
    const mate = { kind: "mate", winner: "sente", plies: 5 } as const;
    render(panelFor([{ score: mate }, { pv: ["2g2f"] }, { score: mate, depth: 14, pv: ["5g5f"] }]));
    const text = (rank: number) =>
        document.querySelector(`[data-candidate-rank="${rank}"]`)?.textContent ?? "";
    expect(text(1)).toContain("読み切り");
    expect(text(1)).not.toContain("深さ");
    expect(text(2)).toContain("深さ 15");
    expect(text(3)).toContain("深さ 14（前の段）");
    expect(screen.getByText(/全体の解析（読み切り）/)).toBeTruthy();
});
