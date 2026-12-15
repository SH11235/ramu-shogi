import {
    applyStudyOps,
    applyUsiMoveStrict,
    buildStudyLayerSpec,
    createInitialPositionState,
    createStudyDocumentFromMoves,
    createStudyLayerRef,
    positionToBookKey,
    type StudyAnalysisResult,
    type StudyDocument,
    type StudyLayerSpec,
    type StudyOp,
    type StudyScore,
    studyLayerId,
} from "@shogi/app-core";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useEffect, useState } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { useIsMobile } from "./shogi-match/hooks/useMediaQuery";
import { DEFAULT_ANALYSIS_SETTINGS, type Message } from "./shogi-match/types";
import { StudyWorkspaceView } from "./study-workspace";
import type { StudyWorkspaceSaveStatus } from "./study-workspace/StudySaveStatus";
import {
    cp,
    createTestStudy,
    putScoreOp,
    TEST_LAYER_SPEC,
} from "./study-workspace/study-test-support";
import { buildStudyViewTree } from "./study-workspace/studyView";
import {
    countStudyAnalysisTargets,
    type StudyAnalysisController,
    type StudyLiveSearch,
    studyWorkspaceDisplayLayer,
} from "./study-workspace/useStudyAnalysis";
import type { StudyMateController, StudyMateState } from "./study-workspace/useStudyMate";

// 研究ノートの画面を、解析・詰み探索の状態ごとに並べる。解析と詰み探索は模擬で、押しても動かない
// （押したことは Actions に出る）。

const SYNCED: StudyWorkspaceSaveStatus = {
    state: "synced",
    reason: null,
    limit: null,
    retrying: false,
};

const createAnalysis = (
    overrides: Partial<StudyAnalysisController> = {},
): StudyAnalysisController => ({
    mode: null,
    isPreparing: false,
    isPreparingFull: false,
    progress: null,
    completedRuns: 0,
    live: null,
    settingsSummary: { aiName: "RAMU", threads: 4 },
    fullTargetCount: 5,
    startFull: fn(async () => {}),
    startDeep: fn(async () => {}),
    continuableDeepNodeId: null,
    continueDeep: fn(async () => {}),
    cancel: fn(async () => {}),
    form: {
        settings: DEFAULT_ANALYSIS_SETTINGS,
        onSettingsChange: fn(),
        nnueSelection: { presetKey: null, nnueId: "ramu" },
        onNnueSelectionChange: fn(),
        presets: [],
        nnueList: [
            {
                id: "ramu",
                displayName: "RAMU",
                originalFileName: "ramu.nnue",
                fvScale: 24,
                contentHashSha256: "a".repeat(64),
                size: 1,
                source: "user-uploaded",
                createdAt: 1,
                verified: true,
            },
        ],
        builtinEngine: { kind: "wasm", name: "rshogi", version: "0.8.1", appVersion: "0.0.0" },
        isNnueListLoading: false,
        engines: [{ id: "wasm", label: "内蔵エンジン", kind: "internal" }],
        engineId: "wasm",
        maxThreads: 8,
        onEngineIdChange: fn(),
    },
    ...overrides,
});

const createMate = (overrides: Partial<StudyMateController> = {}): StudyMateController => ({
    supported: true,
    results: new Map(),
    shortestResults: new Map(),
    runningNodeId: null,
    runningKind: null,
    start: fn(),
    startShortest: fn(),
    stop: fn(),
    ...overrides,
});

/** 読んでいる途中の候補（最善手・評価値・深さ）。 */
const preview = (score: StudyScore, depth: number, pv: string[]): StudyAnalysisResult => ({
    runId: "preview",
    completion: "aborted",
    depth,
    nodes: 1_000_000,
    timeMs: 4_000,
    execution: { threads: null, hashMb: null, parallelWorkers: null },
    candidates: [{ rank: 1, score, depth, seldepth: null, pv }],
});

const live = (nodeId: string, options: Partial<StudyLiveSearch> = {}): StudyLiveSearch => ({
    nodeId,
    depth: 18,
    startedAt: Date.now() - 6_000,
    preview: null,
    ...options,
});

const unanalyzed = createTestStudy();
function analyzedStudy(spec: StudyLayerSpec = TEST_LAYER_SPEC) {
    const base = createTestStudy();
    const scores = [cp(30), cp(45), cp(20), cp(80), cp(-150)];
    const pvs = [
        ["2g2f", "8c8d"],
        ["3c3d", "2g2f"],
        ["2g2f", "8c8d"],
        ["8c8d", "2f2e"],
        ["2f2e", "8d8e"],
    ];
    const ops: StudyOp[] = [
        { type: "ensureLayer", spec, display: { label: "RAMU・1 秒", nnueName: "RAMU" } },
        ...base.ids.map((id, index) =>
            putScoreOp(id, scores[index], { layerId: studyLayerId(spec), pv: pvs[index] }),
        ),
    ];
    return { doc: applyStudyOps(base.doc, ops), ids: base.ids };
}
const analyzed = analyzedStudy();
const threeSeconds = { ...TEST_LAYER_SPEC, limits: { ...TEST_LAYER_SPEC.limits, timeMs: 3000 } };
const read = {
    ...TEST_LAYER_SPEC,
    limits: { ...TEST_LAYER_SPEC.limits, timeMs: 30_000, depth: 64 },
    multiPv: 3,
};
const mixedTimes = applyStudyOps(analyzed.doc, [
    { type: "ensureLayer", spec: threeSeconds, display: { label: "RAMU・3 秒", nnueName: "RAMU" } },
    { type: "ensureLayer", spec: read, display: { label: "RAMU・30 秒", nnueName: "RAMU" } },
    putScoreOp(analyzed.ids[1], cp(40), {
        layerId: studyLayerId(threeSeconds),
        depth: 18,
        pv: ["3c3d"],
    }),
    putScoreOp(analyzed.ids[3], cp(50), {
        layerId: studyLayerId(threeSeconds),
        depth: 17,
        pv: ["8c8d"],
    }),
    putScoreOp(analyzed.ids[3], cp(95), { layerId: studyLayerId(read), depth: 28, pv: ["8c8d"] }),
]);
/** 詰みを含む候補（4 手目の局面に 3 つ、3 手目の局面は手数の分からない詰み）。 */
const mateCandidates = (() => {
    const op = (
        nodeId: string,
        candidates: Array<{ score: StudyScore; pv: string[] }>,
    ): StudyOp => ({
        type: "putAnalysis",
        layerId: studyLayerId(read),
        nodeId,
        result: {
            runId: "mate",
            completion: "completed",
            depth: 28,
            nodes: null,
            timeMs: null,
            execution: { threads: null, hashMb: null, parallelWorkers: null },
            candidates: candidates.map((candidate, index) => ({
                rank: index + 1,
                score: candidate.score,
                depth: 28,
                seldepth: null,
                pv: candidate.pv,
            })),
        },
    });
    return applyStudyOps(analyzed.doc, [
        { type: "ensureLayer", spec: read, display: { label: "RAMU・30 秒", nnueName: "RAMU" } },
        op(analyzed.ids[4], [
            { score: { kind: "mate", winner: "sente", plies: 7 }, pv: ["2f2e", "8d8e", "2e2d"] },
            { score: cp(350), pv: ["6i7h", "8d8e"] },
            { score: { kind: "mate", winner: "gote", plies: 16 }, pv: ["5i4h", "8d8e"] },
        ]),
        op(analyzed.ids[3], [
            { score: { kind: "mate", winner: "gote", plies: null }, pv: ["8c8d", "2f2e"] },
        ]),
    ]);
})();
const materialRead = buildStudyLayerSpec({
    engine: TEST_LAYER_SPEC.engine,
    appVersion: "0.0.0",
    nnue: null,
    limits: read.limits,
    multiPv: 3,
});
const anotherAi = applyStudyOps(analyzed.doc, [
    { type: "ensureLayer", spec: materialRead, display: { label: "簡易AI（駒得）・30 秒" } },
    putScoreOp(analyzed.ids[2], cp(160), {
        layerId: studyLayerId(materialRead),
        depth: 24,
        pv: ["2g2f", "3a4b"],
    }),
]);

const comparisonName = "my_halfka_hm_1536x16x32_epoch400_lr5e-4_finetune_v3.bin";
const comparisonSpec = buildStudyLayerSpec({
    ...TEST_LAYER_SPEC,
    appVersion: "0.0.0",
    nnue: { sha256: "b".repeat(64), fvScale: 24 },
});
const comparisonDoc = applyStudyOps(anotherAi, [
    { type: "addMoves", parentId: analyzed.ids[4], moves: ["8h2b", "8d8e", "2b1a+"] },
    ...analyzed.ids.map(
        (id, i): StudyOp => ({
            type: "setSource",
            nodeId: id,
            value: { kind: "kif", score: cp(25 * i), pv: null, elapsedMs: null },
        }),
    ),
    {
        type: "ensureLayer",
        spec: comparisonSpec,
        display: { label: comparisonName, nnueName: comparisonName },
    },
    ...analyzed.ids.map((id, i) =>
        putScoreOp(id, cp(-30 - i * 10), {
            layerId: studyLayerId(comparisonSpec),
            pv: [
                ["7g7f", "3c3d"],
                ["8c8d", "2g2f"],
                ["5g5f", "8c8d"],
                ["3a4b", "2f2e"],
                ["2f2e", "8d8e"],
            ][i],
        }),
    ),
    putScoreOp(analyzed.ids[1], cp(65), {
        layerId: studyLayerId(materialRead),
        pv: ["3c3d", "2g2f"],
    }),
]);

interface StoryHarnessProps {
    doc: StudyDocument;
    analysis?: StudyAnalysisController;
    /** 渡すと、描いた直後に解析の状態をこれに替える（終わったときの知らせなど、移り変わりで出る表示）。 */
    nextAnalysis?: StudyAnalysisController;
    mate?: StudyMateController;
    nextMate?: StudyMateController;
    message?: Message | null;
    saveStatus?: StudyWorkspaceSaveStatus;
    retryable?: boolean;
    locked?: boolean;
    readOnly?: boolean;
    /** 最初に開く局面（本譜の手数）。 */
    initialPly?: number;
}

function StoryHarness({
    doc: initialDoc,
    analysis = createAnalysis(),
    nextAnalysis,
    mate = createMate(),
    nextMate,
    message: initialMessage = null,
    saveStatus = SYNCED,
    retryable = false,
    locked,
    readOnly,
    initialPly = 0,
}: StoryHarnessProps) {
    const [doc, setDoc] = useState(initialDoc);
    const [message, setMessage] = useState<Message | null>(initialMessage);
    const [currentAnalysis, setCurrentAnalysis] = useState(analysis);
    const [currentMate, setCurrentMate] = useState(mate);
    useEffect(() => {
        const timer = setTimeout(() => {
            if (nextAnalysis) setCurrentAnalysis(nextAnalysis);
            if (nextMate) setCurrentMate(nextMate);
        }, 300);
        return () => clearTimeout(timer);
    }, [nextAnalysis, nextMate]);
    const isMobile = useIsMobile();
    const displayLayerId = studyWorkspaceDisplayLayer(doc, currentAnalysis, !isMobile);
    const { tree } = buildStudyViewTree(doc, displayLayerId);
    const initialNodeId = ((): string | undefined => {
        let id = tree.rootId;
        for (let ply = 0; ply < initialPly; ply++) {
            const next = tree.nodes.get(id)?.children[0];
            if (!next) break;
            id = next;
        }
        return id;
    })();
    return (
        <div className="h-dvh">
            <StudyWorkspaceView
                doc={doc}
                tree={tree}
                initialNodeId={initialNodeId}
                onApplyOps={(ops) => {
                    setDoc((previous) => applyStudyOps(previous, ops));
                    return undefined;
                }}
                saveStatus={saveStatus}
                onRetrySave={retryable ? () => {} : undefined}
                locked={locked}
                readOnly={readOnly}
                displayLayerId={displayLayerId}
                analysis={{
                    ...currentAnalysis,
                    fullTargetCount: countStudyAnalysisTargets(doc, currentAnalysis.form, tree),
                }}
                mate={currentMate}
                message={message}
                onMessageChange={setMessage}
                onPlayFromPosition={() => {}}
                onSaveKifuFile={() => {}}
                shareDialog={{ open: false, onOpen: () => {} }}
                newNote={{ onCreateFromNote: async () => {}, onImport: async () => {} }}
            />
        </div>
    );
}

/** 読み方の「読む」か「停止」か（端末に保存される）を、story ごとに決める。 */
const withAutoAnalyze = (enabled: boolean) => (): void => {
    localStorage.setItem("shogi:studyReadMode", JSON.stringify(enabled ? "read" : "stop"));
};

const meta = {
    title: "研究ノート/画面の状態",
    component: StoryHarness,
    beforeEach: withAutoAnalyze(false),
} satisfies Meta<typeof StoryHarness>;

export default meta;
type Story = StoryObj<typeof meta>;

const ids = unanalyzed.ids;
const analyzedIds = analyzed.ids;

export const 未解析: Story = {
    args: { doc: unanalyzed.doc },
};

export const 解析結果あり: Story = {
    args: { doc: analyzed.doc, initialPly: 3 },
};

/** PC（xl）で解析した局面と未解析の局面を送って行き来しても、棋譜の欄が動かない。 */
export const 解析済みと未解析を行き来する: Story = {
    args: {
        doc: createTestStudy([cp(30), cp(-20), cp(45), null, null]).doc,
        initialPly: 2,
    },
    globals: { viewport: { value: "desktop", isRotated: false } },
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);
        const list = canvas.getByRole("region", { name: "棋譜と変化" });
        const place = () => {
            const { left, top } = list.getBoundingClientRect();
            return { left, top };
        };
        await expect(canvas.queryByText("未解析")).toBeNull();
        const analyzedPlace = place();
        await userEvent.click(canvas.getByRole("button", { name: "1 手進む（→）" }));
        await expect(canvas.getByText("未解析")).toBeVisible();
        await expect(place()).toEqual(analyzedPlace);
        await userEvent.click(canvas.getByRole("button", { name: "1 手戻る（←）" }));
        await expect(place()).toEqual(analyzedPlace);
    },
};

export const 設定を変えたあと: Story = {
    args: {
        doc: analyzed.doc,
        analysis: createAnalysis({
            form: {
                ...createAnalysis().form,
                settings: { ...DEFAULT_ANALYSIS_SETTINGS, batchAnalysisTimeMs: 2000 },
            },
        }),
    },
};

const LONG_AI = "Suisho5_halfkp_256x2-32-32_20211123";
const longAiForm = {
    ...createAnalysis().form,
    nnueList: createAnalysis().form.nnueList.map((meta) => ({ ...meta, displayName: LONG_AI })),
};

export const 長い評価関数名_時間を変えた: Story = {
    args: {
        doc: {
            ...analyzed.doc,
            layers: analyzed.doc.layers.map((layer) => ({
                ...layer,
                display: { label: `${LONG_AI}・1 秒`, nnueName: LONG_AI },
            })),
        },
        initialPly: 3,
        analysis: createAnalysis({
            form: {
                ...longAiForm,
                settings: { ...DEFAULT_ANALYSIS_SETTINGS, batchAnalysisTimeMs: 2000 },
            },
            settingsSummary: { aiName: LONG_AI, threads: 4 },
        }),
    },
};

export const 長い評価関数名_AIを変えた: Story = {
    args: {
        doc: analyzed.doc,
        initialPly: 3,
        analysis: createAnalysis({
            form: {
                ...longAiForm,
                nnueList: longAiForm.nnueList.map((meta) => ({
                    ...meta,
                    contentHashSha256: "b".repeat(64),
                })),
            },
            settingsSummary: { aiName: LONG_AI, threads: 4 },
        }),
    },
};

export const 全体の解析中: Story = {
    args: {
        doc: unanalyzed.doc,
        analysis: createAnalysis({ mode: "full", progress: { completed: 2, total: 5 } }),
    },
};

export const 全体の解析が終わった: Story = {
    args: {
        doc: analyzed.doc,
        analysis: createAnalysis({ mode: "full", progress: { completed: 4, total: 5 } }),
        nextAnalysis: createAnalysis({
            completedRuns: 1,
            fullOutcome: { kind: "completed", detail: "全体の解析が終わりました" },
        }),
    },
};

export const 詰みを含む候補: Story = {
    args: { doc: mateCandidates, initialPly: 4 },
    globals: { viewport: { value: "desktop", isRotated: false } },
};

export const 詰みを含む候補_スマホ: Story = {
    args: { doc: mateCandidates, initialPly: 4 },
    globals: { viewport: { value: "phone", isRotated: false } },
};

export const 読む_読み始め: Story = {
    beforeEach: withAutoAnalyze(true),
    args: {
        doc: unanalyzed.doc,
        analysis: createAnalysis({ mode: "deep", live: live(ids[0], { depth: null }) }),
    },
};

export const 読む_読んでいる: Story = {
    beforeEach: withAutoAnalyze(true),
    args: {
        doc: unanalyzed.doc,
        initialPly: 2,
        analysis: createAnalysis({
            mode: "deep",
            live: live(ids[2], { preview: preview(cp(120), 22, ["2g2f", "8c8d", "2f2e"]) }),
        }),
    },
};

export const 読む_記録より浅い読み直し: Story = {
    beforeEach: withAutoAnalyze(true),
    args: {
        doc: analyzed.doc,
        analysis: createAnalysis({
            mode: "deep",
            live: live(analyzedIds[0], { preview: preview(cp(12), 8, ["2g2f", "8c8d"]) }),
        }),
    },
};

/** 解析帯の狭幅確認: 保存した深い解析・異なる今回の候補・詰み評価を並べる。 */
export const 解析帯_深い記録と今回: Story = {
    beforeEach: withAutoAnalyze(true),
    args: {
        doc: applyStudyOps(analyzed.doc, [
            putScoreOp(analyzedIds[2], cp(1284), {
                depth: 32,
                pv: ["8h2b+", "3a2b", "2g2f"],
            }),
        ]),
        initialPly: 2,
        analysis: createAnalysis({
            mode: "deep",
            live: live(analyzedIds[2], {
                depth: 8,
                preview: preview({ kind: "mate", winner: "gote", plies: 127 }, 8, ["2g2f", "8c8d"]),
            }),
        }),
    },
};

export const 解析帯_今回だけ: Story = {
    beforeEach: withAutoAnalyze(true),
    args: {
        doc: unanalyzed.doc,
        initialPly: 2,
        analysis: createAnalysis({
            mode: "deep",
            live: live(ids[2], {
                depth: 18,
                preview: preview(cp(126), 18, ["2g2f", "8c8d"]),
            }),
        }),
    },
};

/** 幅が最小でも、記録と今回の手が上下に重なったり、成・不成が切れたりしない。 */
export const 解析帯_狭幅で成と不成: Story = {
    ...解析帯_深い記録と今回,
    args: {
        ...解析帯_深い記録と今回.args,
        analysis: createAnalysis({
            mode: "deep",
            live: live(analyzedIds[2], {
                depth: 8,
                preview: preview(cp(-31998), 8, ["8h2b", "3a2b"]),
            }),
        }),
    },
    parameters: {
        viewport: {
            options: { narrow: { name: "320×667", styles: { width: "320px", height: "667px" } } },
        },
    },
    globals: { viewport: { value: "narrow", isRotated: false } },
    play: async ({ canvasElement }) => {
        const rows = canvasElement.querySelectorAll<HTMLElement>("[data-study-band-row]");
        await expect(rows).toHaveLength(2);
        for (const [index, title] of ["☗2二角成(88)", "☗2二角不成(88)"].entries()) {
            const move = within(rows[index]).getByTitle(title);
            await expect(move).toBeVisible();
            const field = move.parentElement;
            if (!field) throw new Error("指し手の欄がありません");
            await expect(field.scrollWidth).toBeLessThanOrEqual(field.clientWidth + 1);
            await expect(move.getBoundingClientRect().height).toBeLessThanOrEqual(
                rows[index].clientHeight,
            );
        }
    },
};

export const 解析帯_切: Story = {
    args: { ...解析帯_深い記録と今回.args, analysis: createAnalysis() },
};

export const 解析帯_詰み探索完了: Story = {
    beforeEach: () => {
        localStorage.setItem("shogi:studyReadMode", JSON.stringify("mate"));
    },
    args: {
        ...解析帯_深い記録と今回.args,
        analysis: createAnalysis(),
        mate: createMate({
            results: new Map([
                [
                    analyzedIds[2],
                    {
                        status: "done",
                        mate: { kind: "noMate" },
                        mateMs: 144,
                        threat: null,
                        threatMs: null,
                    },
                ],
            ]),
        }),
    },
};

export const 読む_記録を超えて読んでいる: Story = {
    beforeEach: withAutoAnalyze(true),
    args: {
        doc: analyzed.doc,
        analysis: createAnalysis({
            mode: "deep",
            live: live(analyzedIds[0], { preview: preview(cp(45), 22, ["2g2f", "8c8d"]) }),
        }),
    },
};

export const 読む_読み終えた: Story = {
    beforeEach: withAutoAnalyze(true),
    args: {
        doc: analyzed.doc,
        analysis: createAnalysis({ mode: "deep", live: live(analyzedIds[0]) }),
        nextAnalysis: createAnalysis(),
    },
};

export const 読む_準備中: Story = {
    beforeEach: withAutoAnalyze(true),
    args: { doc: unanalyzed.doc, analysis: createAnalysis({ isPreparing: true }) },
};

export const 読むを停止にして全体を解析: Story = {
    args: {
        doc: unanalyzed.doc,
        analysis: createAnalysis({ mode: "full", progress: { completed: 0, total: 5 } }),
        message: {
            text: "読み方を「停止」にしました（読んだ分は残っています）。",
            type: "warning",
        },
    },
};

export const 別の局面を深く解析中: Story = {
    args: {
        doc: analyzed.doc,
        analysis: createAnalysis({ mode: "deep", live: live(analyzedIds[3]) }),
    },
};

export const 別の局面の深く解析が終わった: Story = {
    args: {
        doc: analyzed.doc,
        analysis: createAnalysis({ mode: "deep", live: live(analyzedIds[3]) }),
        nextAnalysis: createAnalysis(),
    },
};

const mateRunning: StudyMateState = {
    status: "running",
    phase: "mate",
    nodes: 120_000,
    elapsedMs: 4_200,
};

export const 別の局面で詰みを調べている: Story = {
    args: {
        doc: analyzed.doc,
        mate: createMate({
            runningNodeId: analyzedIds[3],
            results: new Map([[analyzedIds[3], mateRunning]]),
        }),
    },
};

/** 後手番で、先手に金を打たれると詰む局面（☗5二金打までの詰めろ）。 */
const threatened = createStudyDocumentFromMoves({
    id: "22222222-2222-4222-8222-222222222222",
    title: "詰めろの見本",
    origin: { kind: "paste", ref: null },
    startSfen: "4k4/9/4G4/9/9/9/9/9/4K4 w G 1",
    moves: [],
    meta: { blackName: "先手", whiteName: "後手" },
});

export const 詰めろの結果: Story = {
    args: {
        doc: threatened,
        mate: createMate({
            results: new Map<string, StudyMateState>([
                [
                    threatened.tree.rootId,
                    {
                        status: "done",
                        mate: { kind: "noMate" },
                        mateMs: 500,
                        threat: { kind: "mate", pv: ["G*5b"] },
                        threatMs: 500,
                    },
                ],
            ]),
        }),
    },
};

export const 解析エンジンが変わって止めた: Story = {
    args: {
        doc: analyzed.doc,
        message: { text: "解析エンジンが変わったため、解析を止めました。", type: "error" },
    },
};

export const 解析に失敗した局面がある: Story = {
    args: {
        doc: analyzed.doc,
        message: {
            text: "解析に失敗した局面があります。ページを読み込み直してから、もう一度お試しください。",
            type: "error",
        },
    },
};

export const 編集できない: Story = {
    args: { doc: analyzed.doc, locked: true },
};

export const 保存を待っている: Story = {
    args: {
        doc: analyzed.doc,
        saveStatus: { state: "pending", reason: null, limit: null, retrying: false },
    },
};

/** 同じ送信が続けて失敗し、再送の間隔を空けている。 */
const STALLED: StudyWorkspaceSaveStatus = {
    state: "pending",
    reason: null,
    limit: null,
    retrying: true,
    stalled: true,
};

export const 保存できていない_PC: Story = {
    args: { doc: analyzed.doc, saveStatus: STALLED, retryable: true },
};

export const 保存できていない_スマホ: Story = {
    args: { doc: analyzed.doc, saveStatus: STALLED, retryable: true },
    globals: { viewport: { value: "phone", isRotated: false } },
};

export const 上限を超えた_PC: Story = {
    args: {
        retryable: true,
        doc: analyzed.doc,
        saveStatus: {
            state: "limit_exceeded",
            reason: null,
            limit: "nodesPerStudy",
            retrying: false,
        },
    },
};

/** パスを含む手順（CSA にできないので、形式の切り替えで CSA を選べない）。 */
export const CSAにできない手順: Story = {
    args: {
        doc: createStudyDocumentFromMoves({
            id: "77777777-7777-4777-8777-777777777777",
            title: "パス権の研究",
            origin: { kind: "paste", ref: null },
            startSfen: "startpos",
            moves: ["7g7f", "pass", "2g2f"],
            meta: {},
        }),
        initialPly: 2,
    },
};

export const 閲覧のみ: Story = {
    args: { doc: analyzed.doc, readOnly: true, initialPly: 3 },
};

/** 対局情報のあるノート（畳んだ「対局情報」は出典と同じ行に置き、盤の高さを変えない）。 */
export const 対局情報つき: Story = {
    args: {
        doc: {
            ...analyzed.doc,
            meta: { ...analyzed.doc.meta, event: "テスト棋戦", timeControl: "10分" },
        },
        initialPly: 3,
    },
};

/** 本譜 4 手に、1 手目から分かれる変化と、3 手目のあとで分かれる変化を足したノート。 */
const withVariations = applyStudyOps(analyzed.doc, [
    { type: "addMoves", parentId: analyzedIds[1], moves: ["8c8d", "2g2f"] },
    { type: "addMoves", parentId: analyzedIds[3], moves: ["4c4d"] },
]);

export const 棋譜の変化_スマホ: Story = {
    args: { doc: withVariations, initialPly: 2 },
    globals: { viewport: { value: "phone", isRotated: false } },
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);
        await userEvent.click(canvas.getByRole("tab", { name: "棋譜" }));
        const panel = within(canvas.getByRole("region", { name: "棋譜と変化" }));
        const headingTop = panel.getByText("指し手").getBoundingClientRect().top;
        await userEvent.click(panel.getAllByRole("button", { name: /^変化 .*手$/ })[0]);
        await expect(panel.getByText("変化を表示中")).toBeVisible();
        await expect(panel.getByText("指し手").getBoundingClientRect().top).toBe(headingTop);
    },
};

// モーダルとメニューは body に描かれるので、中の操作は文書全体から探す。
const inDialog = () => within(document.body);
/** PC は表題の行の「新しいノート」、スマートフォンは「操作」の中の「新しいノート」から開く。 */
const openNewNote = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
    const canvas = within(canvasElement);
    const header = canvas.queryByRole("button", { name: "新しいノート" });
    if (header) {
        await userEvent.click(header);
        return;
    }
    await userEvent.click(canvas.getByRole("button", { name: "研究ノートの操作" }));
    await userEvent.click(await inDialog().findByRole("button", { name: "新しいノート" }));
};

export const 新しいノート_いまのノートから: Story = {
    args: { doc: withVariations, initialPly: 2 },
    play: openNewNote,
};

export const 新しいノート_ノートまるごと: Story = {
    args: { doc: withVariations, initialPly: 2 },
    play: async (context) => {
        await openNewNote(context);
        await userEvent.click(inDialog().getByRole("radio", { name: /ノートまるごと/ }));
    },
};

export const 新しいノート_この局面だけ: Story = {
    args: { doc: withVariations, initialPly: 2 },
    play: async (context) => {
        await openNewNote(context);
        await userEvent.click(inDialog().getByRole("radio", { name: /この局面だけ/ }));
    },
};

/** スマートフォンの幅（768px 未満）で、表示の切り替えの行のボタンから下の一覧を開く。 */
const openPhoneSheet =
    (name: string) =>
    async ({ canvasElement }: { canvasElement: HTMLElement }) => {
        await userEvent.click(await within(canvasElement).findByRole("button", { name }));
    };

export const スマートフォンのメニュー: Story = {
    args: { doc: analyzed.doc, initialPly: 3 },
    globals: { viewport: { value: "phone", isRotated: false } },
    play: openPhoneSheet("研究ノートの操作"),
};

export const スマートフォンのコピー保存: Story = {
    args: { doc: analyzed.doc, initialPly: 3 },
    globals: { viewport: { value: "phone", isRotated: false } },
    play: openPhoneSheet("コピー・保存・対局"),
};

export const 別のAIに替えた直後: Story = {
    args: {
        doc: anotherAi,
        initialPly: 2,
        analysis: createAnalysis({
            form: { ...createAnalysis().form, nnueSelection: { presetKey: null, nnueId: null } },
            settingsSummary: { aiName: "簡易AI（駒得）", threads: 4 },
        }),
    },
    play: async ({ canvasElement }) => {
        await expect(canvasElement.querySelectorAll("[data-isolated-point]")).toHaveLength(1);
        await expect(
            within(canvasElement).getByRole("button", { name: "全体を解析" }),
        ).toBeVisible();
    },
};

export const 同じAIで時間と読むが混ざる: Story = {
    args: { doc: mixedTimes, initialPly: 3 },
    play: async ({ canvasElement }) => {
        const candidates = within(canvasElement).getByRole("region", { name: "候補手" });
        await expect(candidates).toHaveTextContent("RAMU・読む（深さ 28）");
    },
};

const previousEngineStudy = analyzedStudy({
    ...TEST_LAYER_SPEC,
    engine: { ...TEST_LAYER_SPEC.engine, version: "0.8.1+aaaa" },
});
export const rshogiCoreを更新したあと: Story = {
    name: "rshogi-coreを更新したあと",
    args: {
        doc: previousEngineStudy.doc,
        analysis: createAnalysis({
            form: {
                ...createAnalysis().form,
                engines: [{ id: "wasm", label: "rshogi-core 0.8.2+bbbb", kind: "internal" }],
            },
        }),
    },
    play: async ({ canvasElement }) => {
        await expect(
            within(canvasElement).queryByRole("button", { name: "全体を解析" }),
        ).toBeNull();
    },
};

export const 解析結果が複数ある_閲覧のみ: Story = {
    args: { doc: anotherAi, initialPly: 3, readOnly: true },
};

export const 新しいノート_棋譜を読む: Story = {
    args: { doc: withVariations, initialPly: 2 },
    play: async (context) => {
        await openNewNote(context);
        await userEvent.click(inDialog().getByRole("tab", { name: "棋譜・局面を読む" }));
    },
};

function exitExample(includeSource: boolean) {
    const moves: StudyOp[] = [];
    for (let first = 1; first <= 9; first++) {
        for (let reply = 1; reply <= 9; reply++)
            moves.push({
                type: "addMoves",
                parentId: analyzed.doc.tree.rootId,
                moves: [`${first}g${first}f`, `${reply}c${reply}d`],
            });
    }
    for (const continuation of [
        ["2g2f", "2c2d"],
        ["2g2f", "3c3d"],
        ["2g2f", "4c4d"],
        ["3g3f"],
        ["4g4f"],
    ]) {
        moves.push({
            type: "addMoves",
            parentId: analyzed.doc.tree.rootId,
            moves: ["1g1f", "1c1d", ...continuation],
        });
    }
    const doc = applyStudyOps(analyzed.doc, moves);
    const scores: StudyOp[] = [];
    Object.entries(doc.tree.nodes)
        .filter(([, node]) => !node.children.length)
        .forEach(([id], index) => {
            if (index % 4) scores.push(putScoreOp(id, cp(((index * 37) % 500) - 250)));
            if (includeSource && index % 5)
                scores.push({
                    type: "setSource",
                    nodeId: id,
                    value: {
                        kind: "kif",
                        score: cp(((index * 53) % 600) - 300),
                        elapsedMs: null,
                        pv: null,
                    },
                });
        });
    return applyStudyOps(doc, scores);
}
const exitStory = (
    doc: StudyDocument,
    viewport: "desktop" | "phone",
    passEnabled = false,
): Story => ({
    beforeEach: () => {
        localStorage.setItem("shogi:studyPassEnabled", JSON.stringify(passEnabled));
        const restore = resetTreePanels();
        return () => {
            restore();
            localStorage.removeItem("shogi:studyPassEnabled");
        };
    },
    args: { doc },
    globals: { viewport: { value: viewport, isRotated: false } },
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);
        const modes = within(await canvas.findByRole("group", { name: "読み方" }));
        await expect(modes.getAllByRole("button")).toHaveLength(passEnabled ? 4 : 3);
        if (viewport === "phone") await userEvent.click(canvas.getByRole("tab", { name: "棋譜" }));
        await userEvent.click(await canvas.findByRole("button", { name: "木で見る" }));
        const dialog = within(await inDialog().findByRole("dialog", { name: "変化の木" }));
        const list = dialog.getByRole("button", { name: "一覧" });
        if (list.getAttribute("aria-pressed") === "false") await userEvent.click(list);
        await userEvent.click(dialog.getByRole("button", { name: "出口" }));
        if (viewport === "phone") {
            const trail = dialog.getByRole("navigation", { name: "選んだ手までの道筋" });
            await expect(trail.getBoundingClientRect().width).toBeGreaterThan(175);
            const panel = dialog.getByRole("dialog", { name: "局面へ移動" });
            const dock = dialog.getByRole("complementary", { name: "局面" });
            await expect(panel.getBoundingClientRect().bottom).toBeLessThanOrEqual(
                dock.getBoundingClientRect().top,
            );
            await expect(within(dock).getByRole("button", { name: "読む" })).toBeVisible();
            const status = within(panel).getByRole("status");
            await expect(status.scrollHeight).toBeLessThanOrEqual(status.clientHeight);
            const table = within(panel).getByRole("table");
            const scroller = table.parentElement;
            if (!scroller) throw new Error("出口の表のスクロール領域が見つかりません");
            const right = scroller.getBoundingClientRect().left + scroller.clientWidth;
            const range = document.createRange();
            for (const cell of table.querySelectorAll("tbody td:last-child")) {
                range.selectNodeContents(cell.querySelector("span") ?? cell);
                await expect(range.getBoundingClientRect().right).toBeLessThan(right);
            }
        }
    },
});
const manyExits = exitExample(true);
const passExits = applyStudyOps(analyzed.doc, [
    { type: "addMoves", parentId: analyzed.doc.tree.rootId, moves: ["pass", "3c3d", "5g5f"] },
]);
const analysisExits = exitExample(false);
export const 出口_PC = exitStory(manyExits, "desktop");
export const 出口_スマホ = exitStory(manyExits, "phone");
export const パスを使う_PC = exitStory(passExits, "desktop", true);
export const パスを隠す_PC = exitStory(passExits, "desktop");
export const パスを使う_スマホ = exitStory(passExits, "phone", true);
export const パスを隠す_スマホ = exitStory(passExits, "phone");
export const 取込値のない出口_PC = exitStory(analysisExits, "desktop");
export const 取込値のない出口_スマホ = exitStory(analysisExits, "phone");

function resetTreePanels() {
    const keys = ["shogi:studyTreeList", "shogi:studyTreePosition"];
    const saved = keys.map((key) => localStorage.getItem(key));
    for (const key of keys) localStorage.removeItem(key);
    return () => {
        keys.forEach((key, index) => {
            if (saved[index] === null) localStorage.removeItem(key);
            else localStorage.setItem(key, saved[index]);
        });
    };
}

async function openTreeForMeasurement(canvasElement: HTMLElement) {
    await userEvent.click(await within(canvasElement).findByRole("button", { name: "木で見る" }));
    const dialog = await inDialog().findByRole("dialog", { name: "変化の木" });
    await Promise.all(dialog.getAnimations().map((animation) => animation.finished));
    return within(dialog);
}

function treeColumns(position: boolean, list: boolean): Story {
    return {
        args: 読む_読んでいる.args,
        globals: { viewport: { value: "desktop", isRotated: false } },
        beforeEach: () => {
            withAutoAnalyze(true)();
            return resetTreePanels();
        },
        play: async ({ canvasElement }) => {
            const dialog = await openTreeForMeasurement(canvasElement);
            async function show(name: string, visible: boolean) {
                const button = dialog.getByRole("button", { name });
                if (button.getAttribute("aria-pressed") !== String(visible))
                    await userEvent.click(button);
            }
            const trail = dialog.getByRole("navigation", { name: "選んだ手までの道筋" });
            const toolbar = trail.parentElement;
            if (!toolbar) throw new Error("木のツールバーが見つかりません");
            const toolbarHeight = toolbar.getBoundingClientRect().height;
            await show("局面", false);
            await expect(toolbar.getBoundingClientRect().height).toBe(toolbarHeight);
            await show("局面", position);
            await show("一覧", true);
            const tree = dialog.getByRole("region", { name: "変化の木" });
            const bounds = tree.getBoundingClientRect();
            const column = dialog.getByRole("complementary", { name: "局面へ移動" });
            await expect(column.getBoundingClientRect().left).toBeCloseTo(bounds.right, 1);
            if (position) {
                const dock = dialog.getByRole("complementary", { name: "局面" });
                const controls = dialog.getByRole("button", { name: "縮小" }).parentElement;
                if (!controls) throw new Error("拡大・縮小の操作欄が見つかりません");
                await expect(dock.getBoundingClientRect().right).toBeLessThan(
                    controls.getBoundingClientRect().left,
                );
            }
            if (!list) {
                await show("一覧", false);
                await expect(tree.getBoundingClientRect().width).toBeGreaterThan(bounds.width);
            }
            if (!position)
                await expect(dialog.getByText("読んでいます", { exact: true })).toBeVisible();
        },
    };
}
export const 変化の木_両方表示 = treeColumns(true, true);
export const 変化の木_局面のみ = treeColumns(true, false);
export const 変化の木_一覧のみ = treeColumns(false, true);
export const 変化の木_両方非表示 = treeColumns(false, false);

export const 変化の木_読みの枠: Story = {
    args: { ...読む_読んでいる.args, doc: createTestStudy([null, cp(30)]).doc },
    globals: { viewport: { value: "desktop", isRotated: false } },
    beforeEach: resetTreePanels,
    play: async ({ canvasElement }) => {
        const dialog = await openTreeForMeasurement(canvasElement);
        await userEvent.click(dialog.getByRole("button", { name: "局面" }));
        const trail = dialog.getByRole("navigation", { name: "選んだ手までの道筋" });
        const toolbar = trail.parentElement;
        if (!toolbar) throw new Error("木のツールバーが見つかりません");
        const summary = { name: "局面の読み" };
        await expect(dialog.getByRole("status", summary)).toHaveTextContent("読んでいます");
        const height = toolbar.getBoundingClientRect().height;
        await expect(height).toBeGreaterThan(0);
        const graph = within(dialog.getByRole("region", { name: "変化の木" }));
        await userEvent.click(graph.getByRole("button", { name: /7六歩.*評価値/ }));
        await expect(dialog.getByRole("status", summary)).toHaveTextContent("記録");
        await expect(toolbar.getBoundingClientRect().height).toBe(height);
        await userEvent.click(within(trail).getByRole("button", { name: "開始" }));
        await expect(dialog.queryByRole("status", summary)).toBeNull();
        await expect(toolbar.getBoundingClientRect().height).toBe(height);
    },
};

function comparisonStory(width: number): Story {
    return {
        args: { doc: comparisonDoc, initialPly: 2 },
        parameters: {
            viewport: {
                options: {
                    comparison: {
                        name: `PC（${width}×800）`,
                        styles: { width: `${width}px`, height: "800px" },
                    },
                },
            },
        },
        globals: { viewport: { value: "comparison", isRotated: false } },
        play: async ({ canvasElement }) => {
            const canvas = within(canvasElement);
            const list = canvas.getByRole("region", { name: "棋譜と変化" });
            const checks = within(list).getAllByRole<HTMLInputElement>("checkbox");
            await expect(checks).toHaveLength(2);
            await expect(checks.filter((box) => box.checked)).toHaveLength(width === 800 ? 1 : 2);
            await expect(within(list).getByText(/角不成\(88\)/)).toBeVisible();
            if (width === 800) {
                const other = checks.find((box) => !box.checked);
                if (!other) throw new Error("比較に追加できる AI がありません");
                await userEvent.click(other);
                await expect(other).toBeChecked();
                await expect(checks.filter((box) => box.checked)).toHaveLength(1);
            }
            if (width === 1024) {
                await userEvent.click(checks[0]);
                await userEvent.click(checks[0]);
                const originalWidth = list.style.width;
                try {
                    list.style.width = "24rem";
                    await waitFor(() =>
                        expect(checks.map((box) => box.checked)).toEqual([false, true]),
                    );
                } finally {
                    list.style.width = originalWidth;
                }
                await waitFor(() =>
                    expect(list.getBoundingClientRect().width).toBeGreaterThan(384),
                );
                await waitFor(() => expect(checks[0]).toBeChecked());
                await expect(checks.filter((box) => box.checked)).toHaveLength(2);
                try {
                    list.style.width = "24rem";
                    await waitFor(() => expect(checks[0]).not.toBeChecked());
                    await userEvent.click(checks[1]);
                } finally {
                    list.style.width = originalWidth;
                }
                await waitFor(() =>
                    expect(checks.map((box) => box.checked)).toEqual([true, false]),
                );
            }
            await expect(canvas.queryByRole("table", { name: /の最善手$/ })).toBeNull();
            for (const section of [
                list,
                canvas.getByRole("region", { name: "候補手" }),
                canvas.getByRole("region", { name: "評価値グラフ" }),
            ]) {
                await expect(section.scrollWidth).toBeLessThanOrEqual(section.clientWidth + 1);
            }
            for (const row of list.querySelectorAll("ol > li > button")) {
                const label = row.querySelector(".shrink-0.whitespace-nowrap");
                if (label?.parentElement)
                    await expect(label.getBoundingClientRect().right).toBeLessThanOrEqual(
                        label.parentElement.getBoundingClientRect().right + 1,
                    );
            }
        },
    };
}
export const AI比較_PC1280 = comparisonStory(1280);
export const AI比較_PC1024 = comparisonStory(1024);
export const AI比較_PC800 = comparisonStory(800);

const variationDoc = applyStudyOps(comparisonDoc, [
    { type: "addMoves", parentId: analyzed.ids[1], moves: ["8c8d", "2g2f", "8d8e"] },
    { type: "addMoves", parentId: analyzed.ids[2], moves: ["5g5f"] },
]);

/** 列見出しの右端と、各行の値の右端が同じ位置に並ぶ（スクロールバーや行の枠で列がずれない）。 */
async function expectAlignedColumns(list: HTMLElement) {
    const header = list.querySelector<HTMLElement>("[data-move-list-header]");
    const rows = [...list.querySelectorAll<HTMLElement>("ol > li > button")];
    if (!header || rows.length === 0) throw new Error("棋譜の見出しか行が見つかりません");
    const rights = (row: HTMLElement) =>
        [...row.children].slice(-3).map((cell) => Math.round(cell.getBoundingClientRect().right));
    for (const row of rows) await expect(rights(row)).toEqual(rights(header));
}

export const AI比較_変化を表示中: Story = {
    args: { doc: variationDoc, initialPly: 2 },
    globals: { viewport: { value: "desktop", isRotated: false } },
    play: async ({ canvasElement }) => {
        const list = within(canvasElement).getByRole("region", { name: "棋譜と変化" });
        await expect(within(list).getByText("本譜を表示中")).toBeVisible();
        const scroller = () => list.querySelector("ol")?.parentElement?.getBoundingClientRect().top;
        const before = scroller();
        await userEvent.click(within(list).getByRole("button", { name: /^変化 .*8四歩.* 手$/ }));
        await expect(within(list).getByText("変化を表示中")).toBeVisible();
        await expect(within(list).getByRole("button", { name: "本譜と入れ替える" })).toBeVisible();
        // 表示中の手順の帯は本譜でも同じ高さで出ているので、変化へ移っても一覧は動かない。
        await expect(scroller()).toBe(before);
        await expectAlignedColumns(list);
    },
};

export const 読む_途中の値で悪手が付く: Story = {
    beforeEach: withAutoAnalyze(true),
    args: {
        doc: analyzed.doc,
        initialPly: 3,
        analysis: createAnalysis({
            mode: "deep",
            live: live(analyzedIds[3], {
                preview: preview(cp(-600), 24, ["8c8d", "2f2e", "8d8e"]),
            }),
        }),
    },
    play: async ({ canvasElement }) => {
        const list = within(canvasElement).getByRole("region", { name: "棋譜と変化" });
        const thirdMove = within(list).getByRole("button", { name: /^3\s/ });
        await expect(within(thirdMove).getByRole("img", { name: "悪手" })).toBeVisible();
    },
};

export const 読む_浅い途中の値では印が付かない: Story = {
    beforeEach: withAutoAnalyze(true),
    args: {
        doc: analyzed.doc,
        initialPly: 3,
        analysis: createAnalysis({
            mode: "deep",
            live: live(analyzedIds[3], {
                depth: 8,
                preview: preview(cp(-600), 8, ["8c8d", "2f2e", "8d8e"]),
            }),
        }),
    },
    play: async ({ canvasElement }) => {
        const list = within(canvasElement).getByRole("region", { name: "棋譜と変化" });
        const thirdMove = within(list).getByRole("button", { name: /^3\s/ });
        await expect(
            within(thirdMove).queryByRole("img", { name: "悪手" }),
        ).not.toBeInTheDocument();
    },
};

export const 読む_別のAIの途中の値では印が付かない: Story = {
    beforeEach: withAutoAnalyze(true),
    args: {
        doc: analyzed.doc,
        initialPly: 3,
        analysis: createAnalysis({
            mode: "deep",
            live: live(analyzedIds[3], {
                layer: createStudyLayerRef(
                    materialRead,
                    { label: "簡易AI（駒得）・30 秒" },
                    "read",
                ),
                preview: preview(cp(-600), 24, ["8c8d", "2f2e", "8d8e"]),
            }),
        }),
    },
    play: async ({ canvasElement }) => {
        const list = within(canvasElement).getByRole("region", { name: "棋譜と変化" });
        const thirdMove = within(list).getByRole("button", { name: /^3\s/ });
        await expect(
            within(thirdMove).queryByRole("img", { name: "悪手" }),
        ).not.toBeInTheDocument();
    },
};

/** 平手から `moves` を指した局面の、定跡のキー（盤面・手番・持ち駒）。 */
const bookKeyAfter = (...moves: string[]): string => {
    let state = createInitialPositionState();
    for (const move of moves) {
        const result = applyUsiMoveStrict(state, move);
        if (!result.ok) throw new Error(move);
        state = result.next;
    }
    return positionToBookKey(state);
};

/** やねうら王形式の定跡ファイル（局面の順に並べる）。値は指した側から見た値。 */
const sampleBook = (() => {
    const entries: Record<string, string[]> = {
        [bookKeyAfter("7g7f", "3c3d", "2g2f")]: [
            "8c8d none -45 32 1520",
            "4c4d none -62 30 830",
            "3a4b none -70 28 214",
            "9c9d none 12 24 35",
        ],
        [bookKeyAfter("7g7f", "3c3d", "2g2f", "8c8d")]: [
            "2f2e none 48 30 1210",
            "6i7h none 40 28 402",
        ],
    };
    return [
        "#YANEURAOU-DB2016 1.00",
        ...Object.keys(entries)
            .sort()
            .flatMap((key) => [`sfen ${key} 1`, ...entries[key]]),
        "",
    ].join("\n");
})();

/** 研究ノートの画面の「定跡ファイルを選ぶ」で、ファイルを選んだことにする。 */
const openBookFile =
    (text: string, name = "standard_book.db") =>
    async ({ canvasElement }: { canvasElement: HTMLElement }) => {
        const input = await waitFor(() => {
            const found = canvasElement.querySelector<HTMLInputElement>(
                'input[type="file"][accept=".db"]',
            );
            if (!found) throw new Error("定跡ファイルの入力が無い");
            return found;
        });
        const transfer = new DataTransfer();
        transfer.items.add(new File([text], name));
        input.files = transfer.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
        await within(canvasElement).findByRole("button", { name: /へ進む$/ });
    };

/** 定跡ファイルを開いた局面。定跡の手は先手から見た評価値で並び、ノートにある手は太字。 */
export const 定跡_pc: Story = {
    args: { doc: analyzed.doc, initialPly: 3 },
    globals: { viewport: { value: "desktop", isRotated: false } },
    play: openBookFile(sampleBook),
};

export const 定跡_スマホ: Story = {
    args: { doc: analyzed.doc, initialPly: 3 },
    globals: { viewport: { value: "phone", isRotated: false } },
    play: openBookFile(sampleBook),
};

/** 定跡に無い局面へ進んだとき。 */
export const 定跡にない局面_pc: Story = {
    args: { doc: analyzed.doc, initialPly: 1 },
    globals: { viewport: { value: "desktop", isRotated: false } },
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);
        const input = await waitFor(() => {
            const found = canvasElement.querySelector<HTMLInputElement>(
                'input[type="file"][accept=".db"]',
            );
            if (!found) throw new Error("定跡ファイルの入力が無い");
            return found;
        });
        const transfer = new DataTransfer();
        transfer.items.add(new File([sampleBook], "standard_book.db"));
        input.files = transfer.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
        await canvas.findByText("定跡にない局面");
    },
};
