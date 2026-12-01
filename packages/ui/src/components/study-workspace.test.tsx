import {
    applyStudyOps,
    buildStudyLayerSpec,
    createStudyDocumentFromMoves,
    createStudyLayerRef,
    STUDY_LIMITS,
    type StudyDocument,
    type StudyOp,
    type StudyScore,
    studyChildNodeId,
    studyLayerId,
} from "@shogi/app-core";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type ComponentProps, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NnueLibraryDialog } from "./nnue-library/NnueLibraryDialog";
import { useIsMobile } from "./shogi-match/hooks/useMediaQuery";
import { DEFAULT_ANALYSIS_SETTINGS, type Message } from "./shogi-match/types";
import { StudyWorkspace, StudyWorkspaceView } from "./study-workspace";
import type { StudyCommentDraftChange } from "./study-workspace/StudyCommentBox";
import type { StudyWorkspaceSaveStatus } from "./study-workspace/StudySaveStatus";
import {
    cp,
    createTestStudy,
    createTwoLayerTestStudy,
    putScoreOp,
    TEST_LAYER_ID,
    TEST_LAYER_SPEC,
} from "./study-workspace/study-test-support";
import * as studyGraph from "./study-workspace/studyTreeGraph";
import * as studyView from "./study-workspace/studyView";
import { buildStudyViewTree } from "./study-workspace/studyView";
import * as analysisHooks from "./study-workspace/useStudyAnalysis";
import {
    countStudyAnalysisTargets,
    type StudyAnalysisController,
    type StudyFullStartOptions,
    studyWorkspaceDisplayLayer,
} from "./study-workspace/useStudyAnalysis";
import type { StudyMateController, StudyMateState } from "./study-workspace/useStudyMate";

const LOCAL_STATUS: StudyWorkspaceSaveStatus = {
    state: "local",
    reason: "anonymous",
    limit: null,
    retrying: false,
};

const SYNCED_STATUS: StudyWorkspaceSaveStatus = {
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
    // 始められると分かったら `onCommit` を呼ぶ（画面はそこで自動で読むを切る）。
    startFull: vi.fn(async (options?: StudyFullStartOptions) => {
        options?.onCommit?.();
    }),
    startDeep: vi.fn(async () => {}),
    continuableDeepNodeId: null,
    continueDeep: vi.fn(async () => {}),
    cancel: vi.fn(async () => {}),
    form: {
        settings: DEFAULT_ANALYSIS_SETTINGS,
        onSettingsChange: vi.fn(),
        nnueSelection: { presetKey: "ramu", nnueId: null },
        onNnueSelectionChange: vi.fn(),
        presets: [],
        nnueList: [
            {
                id: "nnue-a",
                displayName: "RAMU",
                originalFileName: "ramu.nnue",
                size: 1,
                contentHashSha256: "a".repeat(64),
                source: "preset",
                presetKey: "ramu",
                fvScale: 24,
                createdAt: 1,
                verified: true,
            },
        ],
        builtinEngine: { kind: "wasm", name: "rshogi", version: "0.8.1", appVersion: "0.0.0" },
        isNnueListLoading: false,
        engines: [{ id: "wasm", label: "内蔵エンジン", kind: "internal" }],
        engineId: "wasm",
        maxThreads: 8,
        onEngineIdChange: vi.fn(),
    },
    ...overrides,
});

function ReadingSettingsHarness({
    doc,
    reading,
    start,
}: {
    doc: StudyDocument;
    reading: StudyAnalysisController;
    start: (id: string, form: StudyAnalysisController["form"]) => void;
}) {
    const [settings, onSettingsChange] = useState(reading.form.settings);
    const [nnueSelection, onNnueSelectionChange] = useState(reading.form.nnueSelection);
    const form = {
        ...reading.form,
        settings,
        onSettingsChange,
        nnueSelection,
        onNnueSelectionChange,
    };
    return (
        <Harness
            initialDoc={doc}
            analysis={{
                ...reading,
                form,
                startDeep: async (id) => start(id, form),
            }}
        />
    );
}

const createMate = (overrides: Partial<StudyMateController> = {}): StudyMateController => ({
    supported: true,
    results: new Map(),
    shortestResults: new Map(),
    runningNodeId: null,
    runningKind: null,
    start: vi.fn(),
    startShortest: vi.fn(),
    stop: vi.fn(),
    ...overrides,
});

interface HarnessProps {
    initialDoc: StudyDocument;
    initialNodeId?: string;
    analysis?: StudyAnalysisController;
    saveStatus?: StudyWorkspaceSaveStatus;
    onOps?: (ops: StudyOp[]) => void;
    onOpenNnueLibrary?: () => void;
    onLogin?: () => void;
    localOnly?: boolean;
    onRetrySave?: () => void;
    onDiscard?: () => void;
    fetchLegalMoves?: (sfen: string, moves: string[]) => Promise<string[]>;
    /** 保存層が操作を受け付けなかった場合の模擬（文書を変えず、理由を通知する）。 */
    rejectOps?: boolean;
    locked?: boolean;
    readOnly?: boolean;
    initialCommentDrafts?: { nodeId: string; text: string; base?: string | null }[];
    onCommentDraftChange?: (nodeId: string, change: StudyCommentDraftChange) => void;
    /**
     * 保存層の応答を手で進めるための差し込み。Promise を返した操作は、文書には反映せず、
     * その Promise を保存の結果として返す。
     */
    interceptOps?: (ops: StudyOp[]) => Promise<boolean> | undefined;
    /** 他のタブ・端末からの変更を模擬するための口（文書に操作を適用する関数を受け取る）。 */
    onExternal?: (apply: (ops: StudyOp[]) => void) => void;
    /** 文書のコメントが最新だと確かめられているか（サーバーの最新の内容を取り込めたか）。 */
    commentBaseConfirmed?: boolean;
    onPlayFromPosition?: (position: { sfen: string; moves: string[] }) => void;
    onSaveKifuFile?: (file: { fileName: string; text: string }) => void;
    shareDialog?: { open: boolean; onOpen: () => void };
    newNote?: ComponentProps<typeof StudyWorkspaceView>["newNote"];
    mate?: StudyMateController;
}

/** 呼び出し側（ページ）の代わりに、操作を文書へ適用して画面に渡し直す。 */
function Harness({
    initialDoc,
    initialNodeId,
    analysis = createAnalysis(),
    saveStatus = LOCAL_STATUS,
    onOps,
    onOpenNnueLibrary,
    onLogin,
    localOnly,
    onRetrySave,
    onDiscard,
    fetchLegalMoves,
    rejectOps = false,
    locked,
    readOnly,
    initialCommentDrafts,
    onCommentDraftChange,
    interceptOps,
    onExternal,
    commentBaseConfirmed,
    onPlayFromPosition,
    onSaveKifuFile,
    shareDialog,
    newNote,
    mate,
}: HarnessProps) {
    const [doc, setDoc] = useState(initialDoc);
    const [message, setMessage] = useState<Message | null>(null);
    const isMobile = useIsMobile();
    const displayLayerId = studyWorkspaceDisplayLayer(doc, analysis, !isMobile);
    onExternal?.((ops) => setDoc((previous) => applyStudyOps(previous, ops)));
    const { tree } = buildStudyViewTree(doc, displayLayerId);
    return (
        <StudyWorkspaceView
            initialNodeId={initialNodeId}
            doc={doc}
            tree={tree}
            localOnly={localOnly}
            onApplyOps={(ops) => {
                onOps?.(ops);
                const intercepted = interceptOps?.(ops);
                if (intercepted) return intercepted;
                if (rejectOps) {
                    setMessage({ text: "このノートの局面の数が上限に達しました。", type: "error" });
                    return Promise.resolve(false);
                }
                setDoc((previous) => applyStudyOps(previous, ops));
                return undefined;
            }}
            saveStatus={saveStatus}
            onOpenNnueLibrary={onOpenNnueLibrary}
            onLogin={onLogin}
            onRetrySave={onRetrySave}
            onDiscard={onDiscard}
            fetchLegalMoves={fetchLegalMoves}
            locked={locked}
            readOnly={readOnly}
            initialCommentDrafts={initialCommentDrafts}
            onCommentDraftChange={onCommentDraftChange}
            commentBaseConfirmed={commentBaseConfirmed}
            displayLayerId={displayLayerId}
            onPlayFromPosition={onPlayFromPosition}
            onSaveKifuFile={onSaveKifuFile}
            shareDialog={shareDialog}
            newNote={newNote}
            analysis={{
                ...analysis,
                fullTargetCount: countStudyAnalysisTargets(doc, analysis.form, tree),
            }}
            mate={mate}
            message={message}
            onMessageChange={setMessage}
        />
    );
}

function WorkspaceWithLibrary({ doc }: { doc: StudyDocument }) {
    const [open, setOpen] = useState(false);
    return (
        <>
            <Harness initialDoc={doc} onOpenNnueLibrary={() => setOpen(true)} />
            <NnueLibraryDialog open={open} onOpenChange={setOpen} />
        </>
    );
}

function expectModalAbove(upper: Element, lower: Element) {
    const overlay = upper.previousElementSibling;
    if (!overlay) throw new Error("ダイアログの幕がありません");
    expect(overlay.classList.contains("bg-overlay")).toBe(true);
    for (const layer of [lower.previousElementSibling, lower, overlay, upper]) {
        expect(
            layer?.classList.contains(layer === lower || layer === upper ? "z-modal" : "z-overlay"),
        ).toBe(true);
        expect(layer?.parentElement).toBe(document.body);
    }
    expect(lower.compareDocumentPosition(overlay) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
}

const graphRegion = () => screen.getByRole("region", { name: "評価値グラフ" });
const openFullAnalysisDialog = (): HTMLElement => {
    fireEvent.click(within(graphRegion()).getByRole("button", { name: "全体を解析" }));
    return screen.getByRole("dialog", { name: "全体を解析" });
};
const fullAnalysisStartButton = (name: string | RegExp): HTMLButtonElement =>
    within(openFullAnalysisDialog()).getByRole("button", { name }) as HTMLButtonElement;
const confirmFullAnalysis = (name: string | RegExp = /^\d+ 局面を解析する$/): void => {
    fireEvent.click(fullAnalysisStartButton(name));
};
/** 読み方のグループの枠（読む・パス・詰み・停止）。 */
const readModeButton = (
    label: "読む" | "パス" | "詰み" | "停止",
    container: HTMLElement = document.body,
): HTMLButtonElement => within(container).getByRole("button", { name: label }) as HTMLButtonElement;
const isSelected = (button: HTMLElement): boolean => button.getAttribute("aria-pressed") === "true";
const moveList = () => screen.getByRole("region", { name: "棋譜と変化" });
/** 棋譜の欄で、表記にその文字列を含む手を押す。 */
const selectMove = (label: string): void => {
    const button = within(moveList())
        .getAllByRole("button")
        .find((element) => element.textContent?.includes(label));
    if (!button) throw new Error(`棋譜に ${label} がありません`);
    fireEvent.click(button);
};
const currentMove = () =>
    within(moveList()).getAllByRole("button", { current: true })[0]?.textContent ?? "";

/**
 * コメントの入力欄。コメント欄は普段は畳んであるので、閉じていれば盤の上のボタンで開いてから返す。
 */
const commentTextbox = (): HTMLElement => {
    const open = screen.queryByRole("button", { name: /^コメントを開く/ });
    if (open && !(open as HTMLButtonElement).disabled) fireEvent.click(open);
    return screen.getByRole("textbox", { name: "コメント" });
};

describe("StudyWorkspaceView", () => {
    beforeEach(() => {
        localStorage.clear();
    });

    function comparisonView(name: string, loading = false) {
        const { doc, ids } = createTestStudy([cp(10), cp(20)]);
        const compared = applyStudyOps(
            doc,
            ["b", "c"].flatMap((name): StudyOp[] => {
                const spec = buildStudyLayerSpec({
                    ...TEST_LAYER_SPEC,
                    appVersion: "0.0.0",
                    nnue: { sha256: name.repeat(64), fvScale: 24 },
                });
                return [
                    { type: "ensureLayer", spec, display: { label: name } },
                    putScoreOp(ids[0], cp(30), { layerId: studyLayerId(spec) }),
                ];
            }),
        );
        const analysis = createAnalysis();
        const form = {
            ...analysis.form,
            nnueList: [{ ...analysis.form.nnueList[0], contentHashSha256: name.repeat(64) }],
        };
        return (
            <Harness
                initialDoc={compared}
                analysis={{
                    ...analysis,
                    form: { ...form, isNnueListLoading: loading },
                }}
            />
        );
    }

    it("一覧の読み込みが終わると、3 つの AI のチェックを保って使う AI を先頭に移す", () => {
        const expectOrder = (names: string[]) => {
            const boxes = within(moveList()).getAllByRole<HTMLInputElement>("checkbox");
            expect(boxes.map((box) => box.getAttribute("aria-label"))).toEqual(
                names.map((name) => `${name} を並べる`),
            );
            expect(boxes.every((box) => box.checked)).toBe(true);
            expect(boxes[0].disabled).toBe(true);
            expect(
                within(screen.getByRole("table", { name: "開始局面の最善手" })).getAllByRole(
                    "rowheader",
                ),
            ).toHaveLength(3);
        };
        const { rerender } = render(comparisonView("c", true));
        expectOrder(["RAMU", "b", "c"]);
        rerender(comparisonView("c"));
        expectOrder(["c", "RAMU", "b"]);
    });

    it("凡例で外した AI は、使う AI として一時的に表示しても元に戻すと並ばない", () => {
        const { rerender } = render(comparisonView("a"));
        const check = (name: string) =>
            within(moveList()).getByRole("checkbox", { name: `${name} を並べる` });
        const displayed = () =>
            within(screen.getByRole("table", { name: "開始局面の最善手" }))
                .getAllByRole("rowheader")
                .map((cell) => cell.textContent);

        fireEvent.click(check("b"));
        rerender(comparisonView("b"));
        expect(displayed()).toEqual(["1 b", "3 c"]);
        fireEvent.click(check("c"));
        rerender(comparisonView("a"));
        expect(displayed()).toEqual(["1 RAMU"]);
    });

    it("4 つの AI の選択を棋譜・線・最善手で揃える", () => {
        const { doc, ids } = createTestStudy([cp(40), cp(10)]);
        const ops: StudyOp[] = [putScoreOp(ids[0], cp(41), { depth: 20, pv: ["7g7f"] })];
        for (const [i, hash] of ["b", "c", "d"].entries()) {
            const spec = buildStudyLayerSpec({
                ...TEST_LAYER_SPEC,
                appVersion: "0.0.0",
                nnue: { sha256: hash.repeat(64), fvScale: 24 },
            });
            ops.push(
                { type: "ensureLayer", spec, display: { label: hash } },
                putScoreOp(ids[0], cp(-20 - i), {
                    layerId: studyLayerId(spec),
                    pv: ["2g2f", "8c8d", "2f2e", "8d8e", "2e2d", "8e8f"],
                }),
            );
        }
        render(<Harness initialDoc={applyStudyOps(doc, ops)} />);
        const list = within(screen.getByRole("region", { name: "棋譜と変化" }));
        const boxes = list.getAllByRole<HTMLInputElement>("checkbox");
        expect(boxes.map((box) => box.checked)).toEqual([true, true, true, false]);
        const header = list.getByText("指し手").parentElement;
        expect(header?.querySelector('[title="b"]')?.textContent).toBe("2 b");
        expect(boxes[0].disabled).toBe(true);
        const table = () => within(screen.getByRole("table", { name: "開始局面の最善手" }));
        expect(
            table()
                .getAllByRole("columnheader")
                .map((cell) => cell.textContent),
        ).toEqual(["AI", "最善手", "深さ", "読み筋"]);
        expect(
            boxes[3].parentElement
                ?.querySelector("[title]")
                ?.classList.contains("text-muted-foreground"),
        ).toBe(true);
        expect(list.getByRole("button", { name: /bの評価値 -20/ })).toBeTruthy();
        expect(table().getAllByRole("row")).toHaveLength(4);
        const cells = within(table().getAllByRole("row")[2]).getAllByRole("cell");
        expect(cells[0].classList.contains("text-wafuu-shu")).toBe(true);
        expect(cells[0].textContent).not.toContain("(");
        expect(cells[2].textContent).toBe("☖8四歩 ☗2五歩 ☖8五歩 ☗2四歩");
        expect(within(table().getAllByRole("row")[1]).getAllByRole("cell")[2].textContent).toBe("");
        expect(list.getByText("-20").classList.contains("font-bold")).toBe(true);
        fireEvent.click(list.getByRole("checkbox", { name: "d を並べる" }));
        expect(boxes.map((box) => box.checked)).toEqual([true, false, true, true]);
        expect(list.queryByText("-20")).toBeNull();
        expect(list.getByText("-22")).toBeTruthy();
        expect(table().getByTitle("d")).toBeTruthy();
        selectMove("7六歩");
        const rows = (ply: number) =>
            within(screen.getByRole("table", { name: new RegExp(`^${ply}手目 .*の最善手$`) }))
                .getAllByRole("row")
                .slice(1)
                .map((row) =>
                    within(row)
                        .getAllByRole("cell")
                        .map((cell) => cell.textContent),
                );
        expect(rows(1)).toEqual([
            ["－", "深さ 15", ""],
            ["－", "－", "－"],
            ["－", "－", "－"],
        ]);
        selectMove("3四歩");
        expect(screen.getAllByText("未解析").length).toBeGreaterThanOrEqual(3);
        expect(rows(2)).toEqual(Array(3).fill(["－", "－", "－"]));
        fireEvent.click(boxes[2]);
        fireEvent.click(boxes[3]);
        expect(rows(2)).toEqual([["－", "－", "－"]]);
    });

    it("まだ結果のない AI で読み始めると、比較を保ったまま途中の最善手を反映する", () => {
        const { doc, ids } = createTestStudy([cp(10)]);
        const spec = {
            ...TEST_LAYER_SPEC,
            evaluation: { ...TEST_LAYER_SPEC.evaluation, fvScale: 32 },
        };
        const note = applyStudyOps(doc, [
            { type: "ensureLayer", spec, display: { label: "別の AI" } },
            putScoreOp(ids[0], cp(-10), { layerId: studyLayerId(spec), pv: ["2g2f"] }),
        ]);
        const base = createAnalysis();
        const analysis = {
            ...base,
            settingsSummary: { ...base.settingsSummary, aiName: "駒得" },
            form: { ...base.form, nnueSelection: { presetKey: null, nnueId: null } },
        };
        const view = render(<Harness initialDoc={note} analysis={analysis} />);
        const table = screen.getByRole("table", { name: "開始局面の最善手" });
        const first = within(table).getAllByRole("row")[1];
        expect(within(first).getByRole("rowheader").textContent).toContain("1 駒得未解析");
        const saved = doc.layers[0].results[ids[0]];
        const live = {
            nodeId: ids[0],
            startedAt: null,
            depth: 28,
            preview: {
                ...saved,
                depth: 28,
                candidates: [
                    { ...saved.candidates[0], depth: 28, score: cp(90), pv: ["7g7f", "3c3d"] },
                ],
            },
        };
        view.rerender(<Harness initialDoc={note} analysis={{ ...analysis, mode: "deep", live }} />);
        expect(screen.getByRole("table", { name: "開始局面の最善手" })).toBe(table);
        expect(
            within(first)
                .getAllByRole("cell")
                .map((cell) => cell.textContent),
        ).toEqual(["☗7六歩", "深さ 28", "☖3四歩"]);
        expect(within(table).getByText("☗2六歩").classList.contains("text-wafuu-shu")).toBe(true);
        expect(within(moveList()).getByRole("button", { name: /駒得の評価値 \+90/ })).toBeTruthy();
    });

    it("結果がある AI が一つなら比較を表示しない", () => {
        render(<Harness initialDoc={createTestStudy([cp(10)]).doc} />);
        const list = within(screen.getByRole("region", { name: "棋譜と変化" }));
        expect(list.queryByRole("checkbox")).toBeNull();
        expect(list.getByText("解析")).toBeTruthy();
        expect(screen.queryByRole("table", { name: /の最善手$/ })).toBeNull();
    });

    it("候補手の最初の手を盤に矢印で示し、「矢印を表示」を切ると消える", () => {
        const { doc, ids } = createTestStudy();
        const analyzed = applyStudyOps(doc, [
            { type: "ensureLayer", spec: TEST_LAYER_SPEC, display: { label: "テスト" } },
            putScoreOp(ids[0], cp(30), { pv: ["7g7f", "3c3d"] }),
        ]);
        render(<Harness initialDoc={analyzed} />);

        const arrows = () => document.querySelectorAll("[data-arrow]");
        expect(arrows()).toHaveLength(1);
        expect(document.querySelector('[data-arrow-swatch="primary"]')).not.toBeNull();
        fireEvent.click(screen.getByRole("switch", { name: "矢印を表示" }));
        expect(arrows()).toHaveLength(0);
        expect(JSON.parse(localStorage.getItem("shogi-display-settings") ?? "{}")).toMatchObject({
            showCandidateArrows: false,
        });
    });

    it("「矢印を表示」は、別のタブで保存した表示設定を書き戻さない", () => {
        const { doc, ids } = createTestStudy();
        const analyzed = applyStudyOps(doc, [
            { type: "ensureLayer", spec: TEST_LAYER_SPEC, display: { label: "テスト" } },
            putScoreOp(ids[0], cp(30), { pv: ["7g7f", "3c3d"] }),
        ]);
        render(<Harness initialDoc={analyzed} />);
        // 別のタブが着手音を切った（この画面にはまだ届いていない）。
        localStorage.setItem("shogi-display-settings", JSON.stringify({ enableSound: false }));

        fireEvent.click(screen.getByRole("switch", { name: "矢印を表示" }));

        expect(JSON.parse(localStorage.getItem("shogi-display-settings") ?? "{}")).toMatchObject({
            enableSound: false,
            showCandidateArrows: false,
        });
    });

    it("未解析のノートでは「全体を解析」が主操作として出る", () => {
        const analysis = createAnalysis();
        render(<Harness initialDoc={createTestStudy().doc} analysis={analysis} />);

        // 使う評価関数と、読むときのスレッド数は、表題の行の「解析の設定」のボタンで見せる。
        expect(screen.getByRole("button", { name: /^解析の設定/ }).textContent).toContain(
            "RAMU・4 スレッド",
        );
        const dialog = openFullAnalysisDialog();
        expect(analysis.startFull).not.toHaveBeenCalled();
        for (const name of ["使う AI", "全体の解析の時間（1 手）", "スレッド数"]) {
            expect(within(dialog).getByRole("group", { name })).toBeTruthy();
        }
        expect(within(dialog).queryByRole("group", { name: "候補手の数" })).toBeNull();
        expect(within(dialog).queryByRole("note")).toBeNull();
        fireEvent.click(within(dialog).getByRole("button", { name: "5 局面を解析する" }));
        expect(analysis.startFull).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole("dialog")).toBeNull();
        // 候補手はまだ無い。
        expect(screen.getByText("この局面はまだ解析していません。")).toBeTruthy();
    });

    it("選んだ AI の局面がすべて解析済みなら開始ボタンを出さない", () => {
        render(<Harness initialDoc={createTestStudy([cp(0), cp(1), cp(2), cp(3), cp(4)]).doc} />);
        expect(within(graphRegion()).queryByRole("button", { name: "全体を解析" })).toBeNull();
    });

    it("解析中は進み具合と止めるを出し、全体を解析は出さない", () => {
        localStorage.setItem("shogi:studyPassEnabled", "true");
        const analysis = createAnalysis({ mode: "full", progress: { completed: 2, total: 5 } });
        render(
            <Harness
                initialDoc={createTestStudy([cp(0), cp(10), null, null, null]).doc}
                analysis={analysis}
            />,
        );

        expect(screen.getByText("解析中 2 / 5 局面")).toBeTruthy();
        expect(screen.queryByRole("button", { name: "全体を解析" })).toBeNull();
        const graph = screen.getByRole("region", { name: "評価値グラフ" });
        fireEvent.click(within(graph).getByRole("button", { name: "止める" }));
        expect(analysis.cancel).toHaveBeenCalledTimes(1);
        // 全体の解析の間は、読み方の「パス」を選べない。
        expect(readModeButton("パス").disabled).toBe(true);
    });

    it("PC は候補手の欄の上に帯を置き、読んでいる間は帯の左でラムを走らせ、読み方の枠には出さない", () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc: base, ids } = createTestStudy([cp(0), cp(0), cp(0), cp(0), cp(0)]);
        // 今の読み（深さ 5）より深い、読み筋のある記録。
        const doc = applyStudyOps(base, [
            putScoreOp(ids[0], cp(120), { depth: 16, pv: ["2g2f", "8c8d"] }),
        ]);
        render(
            <Harness
                initialDoc={doc}
                analysis={createAnalysis({
                    mode: "deep",
                    live: {
                        nodeId: doc.tree.rootId,
                        depth: 5,
                        startedAt: null,
                        preview: {
                            runId: "preview",
                            completion: "aborted",
                            depth: 5,
                            nodes: 1_000,
                            timeMs: 1_000,
                            execution: { threads: null, hashMb: null, parallelWorkers: null },
                            candidates: [
                                {
                                    rank: 1,
                                    score: cp(-300),
                                    depth: 5,
                                    seldepth: null,
                                    pv: ["7g7f"],
                                },
                            ],
                        },
                    },
                })}
            />,
        );
        const panel = screen.getByRole("region", { name: "候補手" });
        const band = within(panel).getByRole("status", { name: "この局面の最善手" });
        const bandBox = band.parentElement as HTMLElement;
        // 帯は欄のいちばん上（読み方のグループより前）にある。
        const group = within(panel).getByRole("group", { name: "読み方" });
        expect(
            bandBox.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
        expect(bandBox.querySelector("svg.animate-ram-run")).not.toBeNull();
        expect(group.querySelector("svg")).toBeNull();
        // 「今の読み」は見出しとして見せず、読み上げ向けにだけ残す。
        for (const label of within(panel).getAllByText("今の読み")) {
            expect(label.classList.contains("sr-only")).toBe(true);
        }
        // 記録の段にだけ ▷ が付いても、今の読みの段にも同じ幅を空けて右端をそろえる。
        const slots = bandBox.querySelectorAll("span.w-4");
        expect(slots).toHaveLength(2);
        expect(slots[0].querySelector("svg")).toBeNull();
        expect(slots[1].querySelector("svg")).not.toBeNull();
    });

    it("読んでいる間の候補手の欄は今の読みだけを出し、それより深い記録は欄の上の帯の下の段に出す", () => {
        const { doc } = createTestStudy([cp(120), cp(0), cp(0), cp(0), cp(0)]);
        const preview = (depth: number) => ({
            runId: "preview",
            completion: "aborted" as const,
            depth,
            nodes: 1_000,
            timeMs: 1_000,
            execution: { threads: null, hashMb: null, parallelWorkers: null },
            candidates: [{ rank: 1, score: cp(-300), depth, seldepth: null, pv: ["7g7f"] }],
        });
        const live = (depth: number) => ({
            nodeId: doc.tree.rootId,
            depth,
            startedAt: null,
            preview: preview(depth),
        });
        const view = render(
            <Harness initialDoc={doc} analysis={createAnalysis({ mode: "deep", live: live(5) })} />,
        );
        const panel = screen.getByRole("region", { name: "候補手" });
        expect(panel.textContent).toContain("今の読み");
        expect(panel.textContent).toContain("記録");
        expect(panel.textContent).toContain("+120");
        expect(panel.textContent).not.toContain("保存済みの読み");
        // 今の読みが記録を超えたら、記録の行も消える。
        view.rerender(
            <Harness
                initialDoc={doc}
                analysis={createAnalysis({ mode: "deep", live: live(15) })}
            />,
        );
        expect(panel.textContent).not.toContain("記録");
        expect(panel.textContent).not.toContain("+120");
        expect(panel.textContent).toContain("-300");
    });

    it("選択した AI の初回の読みは、別の AI の深い記録があっても帯・候補手・グラフ・棋譜に同じ値を出す", () => {
        const { doc } = createTestStudy([cp(120), cp(321)]);
        const analysis = createAnalysis();
        analysis.form.nnueSelection = { presetKey: null, nnueId: null };
        const layer = createStudyLayerRef(
            buildStudyLayerSpec({
                engine: TEST_LAYER_SPEC.engine,
                appVersion: "",
                nnue: null,
                multiPv: 1,
                limits: { timeMs: 30000, depth: 64 },
            }),
            { label: "簡易AI" },
        );
        const preview = {
            ...doc.layers[0].results[doc.tree.rootId],
            depth: 3,
            candidates: [{ rank: 1, score: cp(777), depth: 3, seldepth: null, pv: ["7g7f"] }],
        };
        analysis.mode = "deep";
        analysis.live = {
            nodeId: doc.tree.rootId,
            depth: 3,
            startedAt: Date.now(),
            preview,
            layer,
        };
        const graphPoints = () =>
            Array.from(graphRegion().querySelectorAll("polyline"), (point) =>
                point.getAttribute("points"),
            );
        const reference = render(<Harness initialDoc={createTestStudy([cp(777)]).doc} />);
        const expectedPoints = graphPoints();
        expect(expectedPoints.length).toBeGreaterThan(0);
        reference.unmount();
        render(<Harness initialDoc={doc} analysis={analysis} />);
        const panel = within(screen.getByRole("region", { name: "候補手" }));
        expect(panel.getByRole("status", { name: "この局面の最善手" }).textContent).toContain(
            "+777",
        );
        expect(panel.getByRole("list").textContent).toContain("+777");
        expect(graphPoints()).toEqual(expectedPoints);
        expect(within(moveList()).getByRole("button", { name: /開始局面/ }).textContent).toContain(
            "+777",
        );
        expect(moveList().textContent).not.toContain("+321");
        fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));
        expect(graphPoints()).toEqual(expectedPoints);
        expect(panel.queryByText("+321")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "1 手戻る（←）" }));
        fireEvent.click(panel.getByRole("button", { name: "止める" }));
        expect(analysis.cancel).toHaveBeenCalledOnce();
    });

    it("以前「自動で読む」を入れていた端末は、読み方を「読む」から始める", () => {
        localStorage.setItem("shogi:studyAutoAnalyze", "true");
        render(<Harness initialDoc={createTestStudy().doc} />);
        expect(isSelected(readModeButton("読む"))).toBe(true);
    });

    it("読み方を「読む」にすると、見ている局面を読み始める", async () => {
        const { doc } = createTestStudy();
        const analysis = createAnalysis();
        render(<Harness initialDoc={doc} analysis={analysis} />);
        expect(isSelected(readModeButton("停止"))).toBe(true);
        fireEvent.click(readModeButton("読む"));
        await waitFor(() => expect(analysis.startDeep).toHaveBeenCalledWith(doc.tree.rootId));
    });

    it("読む間は、何を読んでいるかを読み上げ向けに添え、「停止」にすると止める", () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy();
        const analysis = createAnalysis({
            mode: "deep",
            live: {
                nodeId: doc.tree.rootId,
                depth: 18,
                startedAt: null,
                preview: null,
            },
        });
        render(<Harness initialDoc={doc} analysis={analysis} />);
        expect(isSelected(readModeButton("読む"))).toBe(true);
        // 選んでいる読み方の説明に、読んでいる局面と、読んでいる段（読み終えた深さ 18 の次）を添える。
        expect(
            screen.getByText("開いている局面を読み続けます。開始局面を読んでいます・深さ 19"),
        ).toBeTruthy();
        // 読む間の止めるボタンは無い（「停止」を選べば止まる）。
        const candidates = screen.getByRole("region", { name: "候補手" });
        expect(within(candidates).queryByRole("button", { name: "止める" })).toBeNull();
        fireEvent.click(readModeButton("停止"));
        expect(analysis.cancel).toHaveBeenCalledTimes(1);
        expect(isSelected(readModeButton("停止"))).toBe(true);
    });

    it("読む間に「詰み」を選ぶと、読みを止めてから詰みを探し、知らせは出さない", async () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy();
        const analysis = createAnalysis({
            mode: "deep",
            live: {
                nodeId: doc.tree.rootId,
                depth: 18,
                startedAt: null,
                preview: null,
            },
        });
        const mate = createMate();
        const view = render(<Harness initialDoc={doc} analysis={analysis} mate={mate} />);
        fireEvent.click(readModeButton("詰み"));
        expect(analysis.cancel).toHaveBeenCalled();
        expect(isSelected(readModeButton("詰み"))).toBe(true);
        // 読みが止まってから詰みを探し始める。
        expect(mate.start).not.toHaveBeenCalled();
        view.rerender(
            <Harness
                initialDoc={doc}
                analysis={{ ...analysis, mode: null, live: null }}
                mate={mate}
            />,
        );
        await waitFor(() => expect(mate.start).toHaveBeenCalledTimes(1));
        expect(screen.queryByText(/読み方を「停止」にしました/)).toBeNull();
    });

    it("自動で読む間に区切りまで読んだら、同じ局面の続きを読む", async () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy();
        const analysis = createAnalysis({ continuableDeepNodeId: null });
        const { rerender } = render(<Harness initialDoc={doc} analysis={analysis} />);
        await waitFor(() => expect(analysis.startDeep).toHaveBeenCalledWith(doc.tree.rootId));
        const paused = { ...analysis, continuableDeepNodeId: doc.tree.rootId };
        rerender(<Harness initialDoc={doc} analysis={paused} />);
        await waitFor(() => expect(analysis.continueDeep).toHaveBeenCalled());
    });

    it("全体を解析を押したあと、始まる前に自動で読むを入れたら、その全体の解析は始めない", () => {
        const { doc } = createTestStudy();
        const analysis = createAnalysis();
        render(<Harness initialDoc={doc} analysis={analysis} />);
        confirmFullAnalysis();
        const options = vi.mocked(analysis.startFull).mock.calls[0]?.[0];
        expect(options?.isWanted?.()).toBe(true);
        fireEvent.click(readModeButton("読む"));
        expect(options?.isWanted?.()).toBe(false);
    });

    it("読む間も全体を解析を押せ、押すと読み方を「停止」にしてから始める", async () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy();
        const analysis = createAnalysis({
            mode: "deep",
            live: {
                nodeId: doc.tree.rootId,
                depth: 18,
                startedAt: null,
                preview: null,
            },
        });
        render(<Harness initialDoc={doc} analysis={analysis} />);
        const dialog = openFullAnalysisDialog();
        expect(within(dialog).getByRole("note").textContent).toBe(
            "始めると、いまの局面の「読む」は止まります。",
        );
        const start = within(dialog).getByRole("button", {
            name: "5 局面を解析する",
        }) as HTMLButtonElement;
        expect(start.disabled).toBe(false);
        fireEvent.click(start);
        // 読みを止めるのは全体の解析を始める側（止め終わるのを待ってから始める）。切った知らせも、
        // 始めるときに消されないよう、始める側が出す。
        expect(analysis.startFull).toHaveBeenCalledTimes(1);
        expect(analysis.startFull).toHaveBeenCalledWith(
            expect.objectContaining({
                notice: expect.objectContaining({
                    text: expect.stringMatching(/読み方を「停止」にしました/),
                }),
            }),
        );
        expect(isSelected(readModeButton("停止"))).toBe(true);
        // このタブで切ったので、別のタブで切ったときのように読みを止めない（止めるのは全体の解析の側）。
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(analysis.cancel).not.toHaveBeenCalled();
    });

    it("続きから読めない読みが深さの上限に届いて読み終えたら、読み直し続けず、終わったことを出す", async () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy();
        const reading = createAnalysis({
            mode: "deep",
            live: {
                nodeId: doc.tree.rootId,
                depth: 64,
                startedAt: null,
                preview: null,
            },
        });
        const { rerender } = render(<Harness initialDoc={doc} analysis={reading} />);
        // 自動で読むは付けてから 1 拍おいて、読んでいる局面を覚える。
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        const finished = { ...reading, mode: null, live: null, continuableDeepNodeId: null };
        rerender(<Harness initialDoc={doc} analysis={finished} />);
        expect(
            await screen.findByText("この局面は読み終えました。局面を移ると読みます"),
        ).toBeTruthy();
        expect(reading.startDeep).not.toHaveBeenCalled();
        expect(reading.continueDeep).not.toHaveBeenCalled();
    });

    it("自動で読む間に全体を解析を押し、始められずに終わったら、自動で読むを入れ直す", async () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy();
        const analysis = createAnalysis({
            mode: "deep",
            live: {
                nodeId: doc.tree.rootId,
                depth: 18,
                startedAt: null,
                preview: null,
            },
            // AI のダウンロードを断った、など。
            startFull: vi.fn(async (options?: StudyFullStartOptions) => {
                options?.onCommit?.();
                options?.onNotStarted?.();
            }),
        });
        render(<Harness initialDoc={doc} analysis={analysis} />);
        confirmFullAnalysis();
        await waitFor(() => expect(isSelected(readModeButton("読む"))).toBe(true));
    });

    it("別のタブで自動で読むを切ったら、このタブの読みも止める", () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy();
        const analysis = createAnalysis({
            mode: "deep",
            live: {
                nodeId: doc.tree.rootId,
                depth: 18,
                startedAt: null,
                preview: null,
            },
        });
        render(<Harness initialDoc={doc} analysis={analysis} />);
        act(() => {
            localStorage.setItem("shogi:studyReadMode", '"stop"');
            window.dispatchEvent(
                new StorageEvent("storage", { key: "shogi:studyReadMode", newValue: '"stop"' }),
            );
        });
        expect(analysis.cancel).toHaveBeenCalledTimes(1);
    });

    it("自動で読むを入れてから最初の読みが届くまで、ラムを走らせ、今の読みの枠に準備中と出す", () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy();
        const panel = () => screen.getByRole("region", { name: "候補手" });
        const ramRuns = () =>
            panel().querySelector("svg.animate-ram-run")?.closest("span.invisible") === null;
        // AI を読み込んでいる間（読みはまだ始まっていない）。
        const view = render(
            <Harness initialDoc={doc} analysis={createAnalysis({ isPreparing: true })} />,
        );
        expect(within(panel()).getByText("今の読み")).toBeTruthy();
        expect(within(panel()).getByText("AI を準備しています…")).toBeTruthy();
        expect(within(panel()).queryByText("この局面はまだ解析していません。")).toBeNull();
        expect(ramRuns()).toBe(true);

        // エンジンを起動している間（読みは始まったが、途中の値がまだ無い）も同じ。
        view.rerender(
            <Harness
                initialDoc={doc}
                analysis={createAnalysis({
                    mode: "deep",
                    live: {
                        nodeId: doc.tree.rootId,
                        depth: null,
                        startedAt: null,
                        preview: null,
                    },
                })}
            />,
        );
        expect(within(panel()).getByText("AI を準備しています…")).toBeTruthy();
        expect(ramRuns()).toBe(true);
    });

    it("途中の候補を出せない AI で深さが届いたら、準備中とは出さない", () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy();
        render(
            <Harness
                initialDoc={doc}
                analysis={createAnalysis({
                    mode: "deep",
                    live: {
                        nodeId: doc.tree.rootId,
                        depth: 12,
                        startedAt: null,
                        preview: null,
                    },
                })}
            />,
        );
        const panel = screen.getByRole("region", { name: "候補手" });
        expect(within(panel).getByText("今の読み")).toBeTruthy();
        expect(within(panel).queryByText("AI を準備しています…")).toBeNull();
        // 途中の候補が無くても、届いた深さから読んでいる段を見出しに出す。
        expect(panel.textContent).toContain("深さ 13 を読んでいます");
    });

    it("前に深く読んだ記録のある局面では、準備中の間も今の読みの枠に記録を添える", () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy([cp(120), cp(0), cp(0), cp(0), cp(0)]);
        render(<Harness initialDoc={doc} analysis={createAnalysis({ isPreparing: true })} />);
        const panel = screen.getByRole("region", { name: "候補手" });
        expect(within(panel).getByText("AI を準備しています…")).toBeTruthy();
        expect(panel.textContent).toContain("記録");
        expect(panel.textContent).toContain("+120");
    });

    it("読み終えた局面で「停止」から「読む」に選び直したら、読み終えた知らせを消す", async () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy();
        const reading = createAnalysis({
            mode: "deep",
            live: {
                nodeId: doc.tree.rootId,
                depth: 18,
                startedAt: null,
                preview: null,
            },
        });
        const { rerender } = render(<Harness initialDoc={doc} analysis={reading} />);
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        const finished = { ...reading, mode: null, live: null, continuableDeepNodeId: null };
        rerender(<Harness initialDoc={doc} analysis={finished} />);
        await screen.findByText("この局面は読み終えました。局面を移ると読みます");
        fireEvent.click(readModeButton("停止"));
        fireEvent.click(readModeButton("読む"));
        expect(screen.queryByText("この局面は読み終えました。局面を移ると読みます")).toBeNull();
        await waitFor(() => expect(reading.startDeep).toHaveBeenCalledWith(doc.tree.rootId));
    });

    it("別のタブで自動で読むを切ったら、読む準備をしている途中でも止める", () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy();
        const analysis = createAnalysis({ isPreparing: true });
        render(<Harness initialDoc={doc} analysis={analysis} />);
        act(() => {
            localStorage.setItem("shogi:studyReadMode", '"stop"');
            window.dispatchEvent(
                new StorageEvent("storage", { key: "shogi:studyReadMode", newValue: '"stop"' }),
            );
        });
        expect(analysis.cancel).toHaveBeenCalledTimes(1);
    });

    it.each(["候補手の数", "使う AI", "スレッド数"])(
        "読み直しを確定すると、新しい%sで同じ局面を読み始める",
        async (field) => {
            using _threads = vi.spyOn(navigator, "hardwareConcurrency", "get").mockReturnValue(8);
            localStorage.setItem("shogi:studyReadMode", '"read"');
            const { doc } = createTestStudy();
            const start = vi.fn();
            const reading = createAnalysis({
                mode: "deep",
                live: {
                    nodeId: doc.tree.rootId,
                    depth: 12,
                    startedAt: Date.now(),
                    preview: null,
                    threads: 4,
                    layer: {
                        layerId: TEST_LAYER_ID,
                        spec: TEST_LAYER_SPEC,
                        display: { label: "RAMU" },
                    },
                },
            });
            render(<ReadingSettingsHarness doc={doc} reading={reading} start={start} />);
            fireEvent.click(screen.getByRole("button", { name: /^解析の設定/ }));
            if (field === "候補手の数") {
                fireEvent.click(
                    within(screen.getByRole("group", { name: field })).getByRole("button", {
                        name: "5",
                    }),
                );
            } else {
                fireEvent.change(screen.getByRole("combobox", { name: field }), {
                    target: { value: field === "使う AI" ? "material" : "2" },
                });
            }
            expect(screen.getByRole("alertdialog").textContent).toContain(
                "ここまでの値は保存されています。",
            );
            expect(start).not.toHaveBeenCalled();
            fireEvent.click(screen.getByRole("button", { name: "読み直す" }));
            const expected =
                field === "使う AI"
                    ? { nnueSelection: { presetKey: null, nnueId: null } }
                    : {
                          settings: expect.objectContaining(
                              field === "候補手の数" ? { deepMultiPv: 5 } : { studyThreads: 2 },
                          ),
                      };
            await waitFor(() =>
                expect(start).toHaveBeenCalledWith(
                    doc.tree.rootId,
                    expect.objectContaining(expected),
                ),
            );
            expect(start).toHaveBeenCalledTimes(1);
        },
    );

    it.each(["局面の移動", "読むを切る", "全体の解析", "最短手順", "編集のロック"])(
        "%sで確認を閉じ、候補手数を保存しない",
        async (action) => {
            localStorage.setItem("shogi:studyReadMode", '"read"');
            const { doc } = createTestStudy();
            const reading = createAnalysis({
                mode: "deep",
                live: {
                    nodeId: doc.tree.rootId,
                    depth: 12,
                    startedAt: Date.now(),
                    preview: null,
                    threads: 4,
                    layer: {
                        layerId: TEST_LAYER_ID,
                        spec: TEST_LAYER_SPEC,
                        display: { label: "RAMU" },
                    },
                },
            });
            const { rerender } = render(<Harness initialDoc={doc} analysis={reading} />);
            const next = screen.getByRole("button", { name: "1 手進む（→）" });
            fireEvent.click(screen.getByRole("button", { name: /^解析の設定/ }));
            fireEvent.click(
                within(screen.getByRole("group", { name: "候補手の数" })).getByRole("button", {
                    name: "5",
                }),
            );
            expect(screen.getByRole("alertdialog")).toBeTruthy();
            if (action === "局面の移動") fireEvent.click(next);
            else if (action === "読むを切る") {
                act(() => {
                    localStorage.setItem("shogi:studyReadMode", '"stop"');
                    window.dispatchEvent(
                        new StorageEvent("storage", {
                            key: "shogi:studyReadMode",
                            newValue: '"stop"',
                        }),
                    );
                });
            } else if (action === "最短手順") {
                rerender(
                    <Harness
                        initialDoc={doc}
                        analysis={reading}
                        mate={createMate({
                            runningKind: "shortest",
                            runningNodeId: doc.tree.rootId,
                        })}
                    />,
                );
            } else {
                rerender(
                    <Harness
                        initialDoc={doc}
                        locked={action === "編集のロック"}
                        analysis={
                            action === "全体の解析"
                                ? { ...reading, isPreparing: true, isPreparingFull: true }
                                : reading
                        }
                    />,
                );
            }
            await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
            expect(reading.form.onSettingsChange).not.toHaveBeenCalled();
        },
    );

    it("読むを入れたまま読み終えたら、候補手の数の変更だけで同じ局面を読み直す", async () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy();
        const start = vi.fn();
        const reading = createAnalysis({
            mode: "deep",
            live: { nodeId: doc.tree.rootId, depth: 12, startedAt: Date.now(), preview: null },
        });
        const { rerender } = render(
            <ReadingSettingsHarness doc={doc} reading={reading} start={start} />,
        );
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        rerender(
            <ReadingSettingsHarness
                doc={doc}
                reading={{ ...reading, mode: null, live: null }}
                start={start}
            />,
        );
        await screen.findByText("この局面は読み終えました。局面を移ると読みます");
        fireEvent.click(screen.getByRole("button", { name: /^解析の設定/ }));
        fireEvent.click(
            within(screen.getByRole("group", { name: "候補手の数" })).getByRole("button", {
                name: "5",
            }),
        );
        expect(screen.queryByRole("alertdialog")).toBeNull();
        await waitFor(() =>
            expect(start).toHaveBeenCalledWith(
                doc.tree.rootId,
                expect.objectContaining({ settings: expect.objectContaining({ deepMultiPv: 5 }) }),
            ),
        );
    });

    it("自動で読む間に解析エンジンが変わって読みが止まったら、読み終えたことにせず読み直す", async () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy();
        const reading = createAnalysis({
            mode: "deep",
            live: {
                nodeId: doc.tree.rootId,
                depth: 18,
                startedAt: null,
                preview: null,
            },
        });
        const { rerender } = render(<Harness initialDoc={doc} analysis={reading} />);
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        // エンジンが変わり、そのあとの描画で読みが手放されて止まる。
        const switched = { ...reading, form: { ...reading.form, engineId: "other" } };
        rerender(<Harness initialDoc={doc} analysis={switched} />);
        const released = { ...switched, mode: null, live: null, continuableDeepNodeId: null };
        rerender(<Harness initialDoc={doc} analysis={released} />);
        await waitFor(() => expect(reading.startDeep).toHaveBeenCalledWith(doc.tree.rootId));
        expect(screen.queryByText("この局面は読み終えました。局面を移ると読みます")).toBeNull();
    });

    it("自動で読むで読み終えて止まったあとに解析エンジンが変わったら、新しいエンジンで読み直す", async () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy();
        const reading = createAnalysis({
            mode: "deep",
            live: {
                nodeId: doc.tree.rootId,
                depth: 18,
                startedAt: null,
                preview: null,
            },
        });
        const { rerender } = render(<Harness initialDoc={doc} analysis={reading} />);
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        const finished = { ...reading, mode: null, live: null, continuableDeepNodeId: null };
        rerender(<Harness initialDoc={doc} analysis={finished} />);
        await screen.findByText("この局面は読み終えました。局面を移ると読みます");
        const switched = { ...finished, form: { ...finished.form, engineId: "other" } };
        rerender(<Harness initialDoc={doc} analysis={switched} />);
        await waitFor(() => expect(reading.startDeep).toHaveBeenCalledWith(doc.tree.rootId));
    });

    it("「停止」にして止め終わる前に「読む」に戻したら、止めた読みを読み終えたことにせず読み直す", async () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy();
        let finishCancel = (): void => {};
        const reading = createAnalysis({
            mode: "deep",
            live: {
                nodeId: doc.tree.rootId,
                depth: 18,
                startedAt: null,
                preview: null,
            },
            cancel: vi.fn(
                () =>
                    new Promise<void>((resolve) => {
                        finishCancel = resolve;
                    }),
            ),
        });
        const { rerender } = render(<Harness initialDoc={doc} analysis={reading} />);
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        fireEvent.click(readModeButton("停止"));
        fireEvent.click(readModeButton("読む"));
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        // 1 回だけの読み（Desktop）は、止めると続きを読めない。
        await act(async () => {
            finishCancel();
        });
        const stopped = { ...reading, mode: null, live: null, continuableDeepNodeId: null };
        rerender(<Harness initialDoc={doc} analysis={stopped} />);
        await waitFor(() => expect(reading.startDeep).toHaveBeenCalledWith(doc.tree.rootId));
        expect(screen.queryByText("この局面は読み終えました。局面を移ると読みます")).toBeNull();
    });

    it("「詰み」を選んだまま局面を移ると、移った先の詰みを探し、調べ終えた局面は調べ直さない", async () => {
        const { doc, ids } = createTestStudy();
        const done: StudyMateState = {
            status: "done",
            mate: { kind: "noMate" },
            mateMs: 500,
            threat: null,
            threatMs: null,
        };
        const mate = createMate({ results: new Map([[ids[1], done]]) });
        render(<Harness initialDoc={doc} mate={mate} />);
        fireEvent.click(readModeButton("詰み"));
        await waitFor(() =>
            expect(mate.start).toHaveBeenCalledWith(
                expect.objectContaining({ id: doc.tree.rootId }),
            ),
        );
        // 1 手目は調べ終えているので、調べ直さない。
        fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(mate.start).toHaveBeenCalledTimes(1);
        fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));
        await waitFor(() =>
            expect(mate.start).toHaveBeenLastCalledWith(expect.objectContaining({ id: ids[2] })),
        );
        // 探し終えても読み方は「詰み」のまま。
        expect(isSelected(readModeButton("詰み"))).toBe(true);
    });

    it("全体の解析を最後まで読み終えたら終わったと知らせ、途中で止まったときは知らせない", () => {
        const { doc } = createTestStudy();
        const running = createAnalysis({ mode: "full", progress: { completed: 2, total: 5 } });
        const view = render(<Harness initialDoc={doc} analysis={running} />);
        const panel = screen.getByRole("region", { name: "候補手" });
        // エンジンが変わった・保存できずに止めた、など（読み終えた回数は増えない）。
        view.rerender(<Harness initialDoc={doc} analysis={createAnalysis()} />);
        expect(panel.textContent).not.toContain("全体の解析が終わりました");
        view.rerender(<Harness initialDoc={doc} analysis={running} />);
        view.rerender(<Harness initialDoc={doc} analysis={createAnalysis({ completedRuns: 1 })} />);
        expect(panel.textContent).toContain("全体の解析が終わりました");
    });

    it("候補手の欄には読み方の 4 つの枠を並べ、調べる前に詰みの見出しを出さない", () => {
        localStorage.setItem("shogi:studyPassEnabled", "true");
        render(<Harness initialDoc={createTestStudy().doc} mate={createMate()} />);
        const candidates = screen.getByRole("region", { name: "候補手" });
        // 局面を読むのは読み方のグループだけにし、1 回だけ読むボタンは出さない。
        for (const label of ["読む", "パス", "詰み", "停止"] as const) {
            readModeButton(label, candidates);
        }
        expect(
            within(candidates).queryByRole("button", { name: /深く解析|続けて読む/ }),
        ).toBeNull();
        expect(within(candidates).queryByText(/詰めろ/)).toBeNull();
    });

    it("詰み探索の間は全体の解析を始められず、「読む」を選ぶと詰み探索を止めて読む", async () => {
        const { doc, ids } = createTestStudy();
        const analysis = createAnalysis();
        const mate = createMate({ runningNodeId: ids[3] });
        render(<Harness initialDoc={doc} analysis={analysis} mate={mate} />);
        expect(fullAnalysisStartButton("5 局面を解析する").disabled).toBe(true);
        fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "やめる" }));
        fireEvent.click(readModeButton("読む"));
        await waitFor(() => expect(analysis.startDeep).toHaveBeenCalledWith(doc.tree.rootId));
        expect(mate.stop).toHaveBeenCalled();
    });

    it("詰めろの結果には、この局面に至った手を添える（開始局面では添えない）", () => {
        const { doc, ids } = createTestStudy();
        const done: StudyMateState = {
            status: "done",
            mate: { kind: "noMate" },
            mateMs: 500,
            threat: { kind: "mate", pv: ["8h2b+"] },
            threatMs: 500,
        };
        const mate = createMate({
            results: new Map<string, StudyMateState>([
                [doc.tree.rootId, { ...done, threat: { kind: "mate", pv: ["2b8h+"] } }],
                [ids[1], done],
            ]),
        });
        render(<Harness initialDoc={doc} mate={mate} />);
        const candidates = screen.getByRole("region", { name: "候補手" });
        within(candidates).getByText("☗が受けないと、次の手順で詰まされる");
        fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));
        within(screen.getByRole("region", { name: "候補手" })).getByText(
            /^☗7六歩.* は詰めろ。☖が受けないと、次の手順で詰まされる$/,
        );
    });

    it("別の局面の詰み探索は、どの局面かを伝え、その局面へ移る・止めることができる", () => {
        const { doc, ids } = createTestStudy();
        const mate = createMate({
            runningNodeId: ids[3],
            results: new Map<string, StudyMateState>([
                [
                    doc.tree.rootId,
                    {
                        status: "done",
                        mate: { kind: "noMate" },
                        mateMs: 500,
                        threat: null,
                        threatMs: null,
                    },
                ],
                [ids[3], { status: "running", phase: "mate", nodes: 10, elapsedMs: 4_200 }],
            ]),
        });
        render(<Harness initialDoc={doc} mate={mate} />);
        const candidates = screen.getByRole("region", { name: "候補手" });
        within(candidates).getByText("なし");
        expect(candidates.textContent).toContain("3手目：詰みを調べ中（4 / 10 秒）");
        fireEvent.click(within(candidates).getByRole("button", { name: "止める" }));
        expect(mate.stop).toHaveBeenCalledTimes(1);
        fireEvent.click(within(candidates).getByRole("button", { name: "その局面へ" }));
        expect(currentMove()).toContain("☗2六歩(27)");
    });

    it("別の局面を読んでいる間に「詰み」を選ぶと、その読みが止まってから詰みを探す", async () => {
        const { doc, ids } = createTestStudy();
        const analysis = createAnalysis({
            mode: "deep",
            live: {
                nodeId: ids[3],
                depth: 12,
                startedAt: Date.now(),
                preview: null,
            },
        });
        const mate = createMate();
        const view = render(<Harness initialDoc={doc} analysis={analysis} mate={mate} />);
        fireEvent.click(readModeButton("詰み"));
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(mate.start).not.toHaveBeenCalled();
        view.rerender(<Harness initialDoc={doc} analysis={createAnalysis()} mate={mate} />);
        await waitFor(() =>
            expect(mate.start).toHaveBeenCalledWith(
                expect.objectContaining({ id: doc.tree.rootId }),
            ),
        );
    });

    it("別の局面で詰みを調べている間に「詰み」を選ぶと、この局面に切り替える", async () => {
        const { doc, ids } = createTestStudy();
        const mate = createMate({ runningNodeId: ids[3] });
        render(<Harness initialDoc={doc} mate={mate} />);
        const candidates = screen.getByRole("region", { name: "候補手" });
        fireEvent.click(readModeButton("詰み", candidates));
        await waitFor(() => expect(mate.stop).toHaveBeenCalled());
        await waitFor(() =>
            expect(mate.start).toHaveBeenCalledWith(
                expect.objectContaining({ id: doc.tree.rootId }),
            ),
        );
    });

    it("別の局面で調べている間に「最短手順を求める」を押すと、止めてこの局面の最短手順を求める", async () => {
        const { doc, ids } = createTestStudy();
        const mate = createMate({
            runningNodeId: ids[3],
            results: new Map<string, StudyMateState>([
                [
                    doc.tree.rootId,
                    {
                        status: "done",
                        mate: { kind: "mate", pv: ["7g7f"] },
                        mateMs: 500,
                        threat: null,
                        threatMs: null,
                    },
                ],
            ]),
        });
        render(<Harness initialDoc={doc} mate={mate} />);
        const candidates = screen.getByRole("region", { name: "候補手" });
        fireEvent.click(within(candidates).getByRole("button", { name: "最短手順を求める" }));
        expect(mate.stop).toHaveBeenCalled();
        await waitFor(() =>
            expect(mate.startShortest).toHaveBeenCalledWith(
                expect.objectContaining({ id: doc.tree.rootId }),
            ),
        );
        expect(mate.start).not.toHaveBeenCalled();
    });

    it("別の局面で最短手順を求めている間は、その経過を出す", () => {
        const { doc, ids } = createTestStudy();
        const mate = createMate({
            runningNodeId: ids[3],
            runningKind: "shortest",
            shortestResults: new Map([
                [ids[3], { status: "running", nodes: 10, elapsedMs: 4_200, line: null }],
            ]),
        });
        render(<Harness initialDoc={doc} mate={mate} />);
        const candidates = screen.getByRole("region", { name: "候補手" });
        expect(candidates.textContent).toContain("3手目：最短手順を求め中（4 / 120 秒）");
    });

    it("詰み探索の結果は、候補手の一覧より上（ボタンのすぐ下）に出す", () => {
        const { doc } = createTestStudy([cp(30), cp(40), cp(20), cp(-900), cp(-880)]);
        const mate = createMate({
            results: new Map<string, StudyMateState>([
                [
                    doc.tree.rootId,
                    {
                        status: "done",
                        mate: { kind: "noMate" },
                        mateMs: 500,
                        threat: null,
                        threatMs: null,
                    },
                ],
            ]),
        });
        render(<Harness initialDoc={doc} mate={mate} />);
        const candidates = screen.getByRole("region", { name: "候補手" });
        const mateSection = within(candidates).getByRole("region", { name: "詰み探索" });
        const firstCandidate = within(candidates).getAllByRole("listitem")[0];
        expect(
            mateSection.compareDocumentPosition(firstCandidate) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
    });

    it("全体の解析の間は、読み方の「詰み」を選べない", () => {
        render(
            <Harness
                initialDoc={createTestStudy().doc}
                analysis={createAnalysis({ mode: "full", progress: { completed: 1, total: 5 } })}
                mate={createMate()}
            />,
        );
        const candidates = screen.getByRole("region", { name: "候補手" });
        expect(readModeButton("詰み", candidates).disabled).toBe(true);
        expect(candidates.textContent).toContain("全体を解析中（1 / 5 局面）");
    });

    it("解析後は悪手に棋譜とグラフの印が付き、グラフの印を押すとその局面へ移る", () => {
        // 3 手目（☗2六歩）で先手が大きく損をした、という評価値。
        const { doc } = createTestStudy([cp(30), cp(40), cp(20), cp(-900), cp(-880)]);
        render(<Harness initialDoc={doc} />);

        expect(within(moveList()).getByRole("img", { name: "悪手" })).toBeTruthy();
        expect(currentMove()).toContain("開始局面");

        fireEvent.click(
            within(graphRegion()).getByRole("button", { name: "3手目 ☗2六歩(27)（悪手）へ移動" }),
        );

        expect(currentMove()).toContain("☗2六歩(27)");
        expect(screen.getByText("3手目 ☗2六歩(27)", { selector: "output span" })).toBeTruthy();
        // その局面の候補手（表示中の解析の結果）が出る。
        expect(screen.getByText("RAMU・全体の解析（深さ 15）")).toBeTruthy();
    });

    describe("評価値グラフ: 対局時の評価値と解析", () => {
        const withSource = (doc: StudyDocument, ids: string[]): StudyDocument =>
            applyStudyOps(
                doc,
                [50, 60, 40, -300].map((value, index) => ({
                    type: "setSource" as const,
                    nodeId: ids[index + 1],
                    value: { kind: "csa", score: cp(value), pv: null, elapsedMs: null },
                })),
            );
        const graph = () => screen.getByRole("region", { name: "評価値グラフ" });
        const dashedLines = () => graph().querySelectorAll('polyline[data-series="secondary"]');

        it("解析前は対局時の評価値だけを描き、切り替えは出さない", () => {
            const { doc, ids } = createTestStudy();
            render(<Harness initialDoc={withSource(doc, ids)} />);

            expect(within(graph()).getByText("対局時")).toBeTruthy();
            expect(within(graph()).queryByRole("button", { name: /対局時/ })).toBeNull();
            expect(dashedLines()).toHaveLength(0);
        });

        it("解析後も対局時の線を残して重ね、主に描く線を切り替えられる。悪手の印は解析の線に載せる", () => {
            const { doc, ids } = createTestStudy([cp(30), cp(40), cp(20), cp(-900), cp(-880)]);
            render(<Harness initialDoc={withSource(doc, ids)} />);

            const sourceButton = within(graph()).getByRole("button", { name: "対局時" });
            const analysisButton = within(graph()).getByRole("button", {
                name: "解析（RAMU）",
            });
            // 既定は対局時が主の線で、解析の線は破線で重ねる。
            expect(sourceButton.getAttribute("aria-pressed")).toBe("true");
            expect(analysisButton.getAttribute("aria-pressed")).toBe("false");
            expect(dashedLines().length).toBeGreaterThan(0);
            expect(within(graph()).getByRole("button", { name: /悪手）へ移動/ })).toBeTruthy();

            fireEvent.click(analysisButton);

            expect(analysisButton.getAttribute("aria-pressed")).toBe("true");
            expect(sourceButton.getAttribute("aria-pressed")).toBe("false");
            expect(dashedLines().length).toBeGreaterThan(0);
        });
        it("解析の結果がまだ無くても、自動で読んでいる途中の値があれば解析の線を重ねる", () => {
            const { doc, ids } = createTestStudy();
            const preview = {
                runId: "preview",
                completion: "aborted" as const,
                depth: 12,
                nodes: 1_000,
                timeMs: 1_000,
                execution: { threads: null, hashMb: null, parallelWorkers: null },
                candidates: [{ rank: 1, score: cp(80), depth: 12, seldepth: null, pv: [] }],
            };
            render(
                <Harness
                    initialDoc={withSource(doc, ids)}
                    analysis={createAnalysis({
                        mode: "deep",
                        live: {
                            nodeId: ids[0],
                            depth: 12,
                            startedAt: null,
                            preview,
                            layer: {
                                layerId: "first-read",
                                spec: buildStudyLayerSpec({
                                    engine: { kind: "wasm", name: "rshogi", version: "0.8.1" },
                                    appVersion: "0.0.0",
                                    nnue: { sha256: "a".repeat(64), fvScale: 24 },
                                    limits: { timeMs: 30_000, depth: 64 },
                                    multiPv: 3,
                                }),
                                display: { label: "RAMU・30 秒" },
                            },
                        },
                    })}
                />,
            );

            expect(within(graph()).getByRole("button", { name: "対局時" })).toBeTruthy();
            // 解析の値は開始局面の 1 点だけなので、現在位置の線に隠れないよう線より後に点で描く。
            const dot = graph().querySelector('[data-isolated-point="secondary"]');
            expect(dot).not.toBeNull();
            expect(dot?.compareDocumentPosition(graph().querySelector("svg g") as Node)).toBe(
                Node.DOCUMENT_POSITION_PRECEDING,
            );
        });
    });

    describe("深く読んだ結果での、悪手・疑問手の判定し直し", () => {
        const DEEP_SPEC = buildStudyLayerSpec({
            engine: { kind: "wasm", name: "rshogi", version: "0.8.1" },
            appVersion: "0.0.0",
            nnue: { sha256: "a".repeat(64), fvScale: 24 },
            limits: { timeMs: 30_000, depth: 64 },
            multiPv: 3,
        });
        const DEEP_ID = studyLayerId(DEEP_SPEC);

        it("深く読んで悪手ではなかった手には、悪手の印も判定の経緯も出さない", () => {
            // 3 手目（☗2六歩）は、全体の解析（1 秒）では +20 → -900 の悪手。
            const { doc, ids } = createTestStudy([cp(30), cp(40), cp(20), cp(-900), cp(-880)]);
            const deep = applyStudyOps(doc, [
                { type: "ensureLayer", spec: DEEP_SPEC, display: { label: "RAMU・30 秒" } },
                putScoreOp(ids[3], cp(10), { depth: 25, layerId: DEEP_ID }),
            ]);
            render(<Harness initialDoc={deep} />);

            expect(within(moveList()).queryByRole("img", { name: /悪手/ })).toBeNull();
            expect(
                within(graphRegion()).queryByRole("button", { name: /悪手）へ移動/ }),
            ).toBeNull();

            selectMove("☗2六歩(27)");
            const candidates = screen.getByRole("region", { name: "候補手" });
            expect(candidates.textContent).not.toContain("悪手");
        });
    });

    describe("評価値グラフ: 帯と同じ値の線と、別の AI の値", () => {
        const DEEP_SPEC = buildStudyLayerSpec({
            engine: { kind: "wasm", name: "rshogi", version: "0.8.1" },
            appVersion: "0.0.0",
            nnue: { sha256: "a".repeat(64), fvScale: 24 },
            limits: { timeMs: 30_000, depth: 64 },
            multiPv: 3,
        });
        const DEEP_ID = studyLayerId(DEEP_SPEC);
        const OTHER_SPEC = buildStudyLayerSpec({
            engine: { kind: "wasm", name: "rshogi", version: "0.8.1" },
            appVersion: "0.0.0",
            nnue: null,
            limits: { timeMs: 10_000, depth: 64 },
            multiPv: 3,
        });
        const OTHER_ID = studyLayerId(OTHER_SPEC);
        const VALUES = [cp(-6), cp(40), cp(20), cp(30), cp(10)];
        const withDeepRead = () => {
            const { doc, ids } = createTestStudy(VALUES);
            return {
                ids,
                doc: applyStudyOps(doc, [
                    { type: "ensureLayer", spec: DEEP_SPEC, display: { label: "RAMU・30 秒" } },
                    putScoreOp(ids[0], cp(61), { depth: 22, layerId: DEEP_ID }),
                ]),
            };
        };
        const withOtherAi = () => {
            const { doc, ids } = createTestStudy(VALUES);
            return {
                ids,
                doc: applyStudyOps(doc, [
                    {
                        type: "ensureLayer",
                        spec: OTHER_SPEC,
                        display: { label: "簡易AI（駒得）・10 秒" },
                    },
                    putScoreOp(ids[0], cp(61), { depth: 22, layerId: OTHER_ID }),
                ]),
            };
        };
        const linePoints = () =>
            Array.from(graphRegion().querySelectorAll("polyline:not([data-isolated-point])"))
                .filter((line) => !line.closest("[data-series]"))
                .map((line) => line.getAttribute("points"))
                .join("|");
        const plainLinePoints = () => {
            const view = render(<Harness initialDoc={createTestStudy(VALUES).doc} />);
            const points = linePoints();
            view.unmount();
            return points;
        };

        it("「読む」の結果を候補手に出すときは、読み方と深さを添える", () => {
            render(<Harness initialDoc={withDeepRead().doc} />);
            const candidates = screen.getByRole("region", { name: "候補手" }).textContent;
            expect(candidates).toContain("読む（深さ 22）");
        });

        it("別の AI に替えると、その AI で読んだ局面だけを表示する", () => {
            const { doc } = withOtherAi();
            const base = createAnalysis();
            const analysis = createAnalysis({
                form: { ...base.form, nnueSelection: { presetKey: null, nnueId: null } },
            });
            render(<Harness initialDoc={doc} analysis={analysis} />);
            const points = Array.from(
                graphRegion().querySelectorAll("[data-isolated-point]"),
                (dot) => dot.getAttribute("points"),
            );
            expect(new Set(points).size).toBe(1);
            expect(within(graphRegion()).getByRole("button", { name: "全体を解析" })).toBeTruthy();
            expect(screen.getByRole("region", { name: "候補手" }).textContent).toContain("+61");
            fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));
            expect(screen.getByRole("region", { name: "候補手" }).textContent).toContain(
                "この局面はまだ解析していません",
            );
        });

        it("同じ AI で深く読んだ値は、印にせず線に入れる", () => {
            const before = plainLinePoints();
            render(<Harness initialDoc={withDeepRead().doc} />);

            expect(linePoints()).not.toBe(before);
            expect(within(graphRegion()).queryByRole("button", { name: /深さ22/ })).toBeNull();
            expect(graphRegion().textContent).not.toContain("30秒");
        });

        it("別の AI の値を追加の線に描き、帯には使う AI の値を残す", () => {
            const before = plainLinePoints();
            render(<Harness initialDoc={withOtherAi().doc} />);
            expect(linePoints()).toBe(before);
            expect(
                graphRegion().querySelector(
                    '[data-isolated-point][stroke="hsl(var(--study-ai-2))"]',
                ),
            ).not.toBeNull();
            expect(
                screen.getByRole("status", { name: "この局面の最善手" }).textContent,
            ).not.toContain("+61");
        });

        it("この局面を自動で読んでいる間は、記録より深い途中の値を線に入れる", () => {
            const { doc, ids } = withDeepRead();
            const preview = {
                runId: "preview",
                completion: "aborted" as const,
                depth: 30,
                nodes: 1_000,
                timeMs: 1_000,
                execution: { threads: null, hashMb: null, parallelWorkers: null },
                candidates: [{ rank: 1, score: cp(-400), depth: 30, seldepth: null, pv: [] }],
            };
            const view = render(<Harness initialDoc={doc} />);
            const saved = linePoints();
            view.unmount();
            render(
                <Harness
                    initialDoc={doc}
                    analysis={createAnalysis({
                        mode: "deep",
                        live: {
                            nodeId: ids[0],
                            depth: 30,
                            startedAt: null,
                            preview,
                        },
                    })}
                />,
            );

            expect(linePoints()).not.toBe(saved);
            expect(within(graphRegion()).queryByRole("button", { name: /深さ30/ })).toBeNull();
        });

        it("全体の解析の途中の値は、線にも印にもしない", () => {
            const { doc, ids } = createTestStudy(VALUES);
            const preview = {
                runId: "preview",
                completion: "aborted" as const,
                depth: 9,
                nodes: 1_000,
                timeMs: 1_000,
                execution: { threads: null, hashMb: null, parallelWorkers: null },
                candidates: [{ rank: 1, score: cp(-400), depth: 9, seldepth: null, pv: [] }],
            };
            const before = plainLinePoints();
            render(
                <Harness
                    initialDoc={doc}
                    analysis={createAnalysis({
                        mode: "full",
                        live: {
                            nodeId: ids[0],
                            depth: 9,
                            startedAt: null,
                            preview,
                        },
                    })}
                />,
            );

            expect(linePoints()).toBe(before);
            expect(within(graphRegion()).queryByRole("button", { name: /深さ9/ })).toBeNull();
        });

        it("別の AI で読み始めたばかりで保存がまだ無くても、途中の値を表示しない", () => {
            const { doc, ids } = createTestStudy(VALUES);
            const preview = {
                runId: "preview",
                completion: "aborted" as const,
                depth: 30,
                nodes: 1_000,
                timeMs: 1_000,
                execution: { threads: null, hashMb: null, parallelWorkers: null },
                candidates: [{ rank: 1, score: cp(-400), depth: 30, seldepth: null, pv: [] }],
            };
            const before = plainLinePoints();
            render(
                <Harness
                    initialDoc={doc}
                    analysis={createAnalysis({
                        mode: "deep",
                        live: {
                            nodeId: ids[0],
                            depth: 30,
                            startedAt: null,
                            preview,
                            layer: {
                                layerId: OTHER_ID,
                                spec: OTHER_SPEC,
                                display: { label: "簡易AI（駒得）・30 秒" },
                            },
                        },
                    })}
                />,
            );

            expect(linePoints()).toBe(before);
            expect(graphRegion().textContent).not.toContain("-400");
            expect(screen.getByRole("region", { name: "候補手" }).textContent).not.toContain(
                "-400",
            );
        });

        it("表示中の設定の結果のほうが深ければ、線は表示中の設定の値のまま", () => {
            const { doc, ids } = createTestStudy(VALUES);
            const shallowDeep = applyStudyOps(doc, [
                { type: "ensureLayer", spec: DEEP_SPEC, display: { label: "RAMU・30 秒" } },
                putScoreOp(ids[0], cp(61), { depth: 10, layerId: DEEP_ID }),
            ]);
            const before = plainLinePoints();
            render(<Harness initialDoc={shallowDeep} />);

            expect(linePoints()).toBe(before);
        });
    });

    it("閲覧専用でも棋譜と変化をたどれ、端末で選んだ AI の結果を表示する", async () => {
        const { doc, ids } = createTestStudy([cp(0), cp(20)]);
        const branched = applyStudyOps(doc, [
            { type: "addMoves", parentId: ids[0], moves: ["5g5f"] },
        ]);
        const layer = branched.layers[0];
        const fewer = {
            ...layer,
            results: Object.fromEntries(Object.entries(layer.results).slice(0, 1)),
        };
        const second = {
            ...layer,
            id: "another-layer",
            spec: {
                ...layer.spec,
                evaluation: { ...layer.spec.evaluation, nnueSha256: "b".repeat(64) },
            },
            display: { ...layer.display, label: "別の解析" },
        };
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const analysis = createAnalysis();
        const onOps = vi.fn();
        const fetchLegalMoves = vi.fn(async () => ["4g4f"]);
        render(
            <Harness
                initialDoc={{ ...branched, layers: [fewer, second] }}
                readOnly
                analysis={analysis}
                onOps={onOps}
                fetchLegalMoves={fetchLegalMoves}
            />,
        );

        expect(screen.queryByRole("textbox", { name: "研究ノートの表題" })).toBeNull();
        expect(screen.queryByRole("button", { name: "この局面を深く解析" })).toBeNull();
        expect(screen.queryByRole("button", { name: "全体を解析" })).toBeNull();

        fireEvent.click(screen.getByRole("button", { name: /^4g 先手の歩/ }));
        fireEvent.click(screen.getByRole("button", { name: /^4f 空マス/ }));
        expect(fetchLegalMoves).not.toHaveBeenCalled();
        expect(onOps).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));
        expect(currentMove()).toContain("☗7六歩");
        fireEvent.click(within(moveList()).getByRole("button", { name: /変化\s*☗5六歩/ }));
        expect(within(moveList()).getByText("変化を表示中")).toBeTruthy();
        expect(within(moveList()).queryByRole("button", { name: "本譜と入れ替える" })).toBeNull();
        expect(within(moveList()).queryByRole("button", { name: /削除/ })).toBeNull();

        expect(screen.queryByRole("combobox", { name: "表示する解析" })).toBeNull();
        expect(within(graphRegion()).getByText("別の解析")).toBeTruthy();
        expect(within(graphRegion()).getByText("RAMU")).toBeTruthy();
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(analysis.startDeep).not.toHaveBeenCalled();
    });

    it("盤上で駒を動かすと変化ができ、操作が保存層へ流れる", async () => {
        const { doc, ids } = createTestStudy();
        const onOps = vi.fn();
        const fetchLegalMoves = vi.fn(async () => ["7g7f", "2g2f", "5g5f"]);
        render(<Harness initialDoc={doc} onOps={onOps} fetchLegalMoves={fetchLegalMoves} />);

        // 開始局面で、本譜（☗7六歩）と違う手（☗5六歩）を指す。
        fireEvent.click(screen.getByRole("button", { name: /^5g 先手の歩/ }));
        await act(async () => {
            fireEvent.click(screen.getByRole("button", { name: /^5f 空マス/ }));
        });

        await waitFor(() =>
            expect(onOps).toHaveBeenCalledWith([
                { type: "addMoves", parentId: ids[0], moves: ["5g5f"] },
            ]),
        );
        expect(currentMove()).toContain("☗5六歩(57)");
        expect(within(moveList()).getByText("変化を表示中")).toBeTruthy();

        // 本譜に戻ると、足した変化が枝として見える。
        fireEvent.click(within(moveList()).getByRole("button", { name: "本譜に戻る" }));
        expect(within(moveList()).queryByText("変化を表示中")).toBeNull();
        expect(
            within(moveList()).getByRole("button", { name: /変化\s*☗5六歩\(57\)\s*1 手/ }),
        ).toBeTruthy();
    });

    it("木で見ると本譜と変化が図に並び、木で選んだ手が研究ノートの局面になる", async () => {
        const { doc, ids } = createTestStudy();
        const branched = applyStudyOps(doc, [
            { type: "addMoves", parentId: ids[0], moves: ["5g5f"] },
        ]);
        render(<Harness initialDoc={branched} />);
        // クリックでボタンにフォーカスが移らないブラウザと同じく、フォーカスは移さずに押す。
        fireEvent.click(within(moveList()).getByRole("button", { name: "木で見る" }));
        const dialog = screen.getByRole("dialog", { name: "変化の木" });
        const graph = within(dialog).getByRole("region", { name: "変化の木" });
        fireEvent.click(within(graph).getByRole("button", { name: /^☗5六歩/ }));
        expect(within(dialog).getByText("1手目 ☗5六歩(57)", { selector: "output" })).toBeTruthy();
        // ↑ で同じ局面からの別の手（本譜の ☗7六歩）へ、→ でその先の手へ移る。
        fireEvent.keyDown(graph, { key: "ArrowUp" });
        fireEvent.keyDown(graph, { key: "ArrowRight" });
        expect(within(dialog).getByText("2手目 ☖3四歩(33)", { selector: "output" })).toBeTruthy();
        fireEvent.click(within(dialog).getByRole("button", { name: "盤に戻る" }));
        expect(screen.queryByRole("dialog", { name: "変化の木" })).toBeNull();
        expect(currentMove()).toContain("☖3四歩(33)");
        // 開くボタンを Radix の Trigger にしていないので、閉じたら自分で戻す。
        await waitFor(() => expect(document.activeElement?.textContent).toBe("木で見る"));
    });

    it("読みの途中経過で研究ノートと図の木を写し直さない", () => {
        const { doc, ids } = createTestStudy([cp(10)]);
        const controller = createAnalysis();
        const analysis = vi.spyOn(analysisHooks, "useStudyAnalysis").mockReturnValue({
            controller,
            switchToSimpleAi: vi.fn(),
            download: {
                presets: [],
                busy: false,
                progress: null,
                completedBytes: 0,
                error: null,
                cancel: vi.fn(),
                download: vi.fn(),
                ensureMatchNnue: vi.fn(),
            },
        });
        const layer = vi.spyOn(studyView, "applyStudyLayerToTree");
        const graph = vi.spyOn(studyGraph, "studyGraphFromKifuTree");
        try {
            const props = {
                doc,
                onApplyOps: vi.fn(),
                saveStatus: LOCAL_STATUS,
                engineOptions: [],
                manifestUrl: "",
                engine: { kind: "wasm" as const, name: "rshogi", version: null, appVersion: "1" },
            };
            const view = render(<StudyWorkspace {...props} />);
            fireEvent.click(within(moveList()).getByRole("button", { name: "木で見る" }));
            expect(layer).toHaveBeenCalled();
            expect(graph).toHaveBeenCalled();
            layer.mockClear();
            graph.mockClear();
            controller.live = {
                nodeId: ids[0],
                startedAt: null,
                depth: 5,
                preview: { ...doc.layers[0].results[ids[0]], depth: 20 },
            };
            view.rerender(<StudyWorkspace {...props} />);
            expect(
                within(screen.getByRole("dialog", { name: "変化の木" })).getByRole("button", {
                    name: /評価値 \+10、読み中/,
                }),
            ).toBeTruthy();
            expect(layer).not.toHaveBeenCalled();
            expect(graph).not.toHaveBeenCalled();
        } finally {
            analysis.mockRestore();
            layer.mockRestore();
            graph.mockRestore();
        }
    });

    it("木の帯から開く読み筋の幕と盤が木に重なり、閉じると帯に戻る", async () => {
        const { doc, ids } = createTestStudy([cp(120)]);
        const withPv = applyStudyOps(doc, [
            putScoreOp(ids[0], cp(120), { depth: 16, pv: ["2g2f", "8c8d"] }),
        ]);
        render(<Harness initialDoc={withPv} />);
        fireEvent.click(within(moveList()).getByRole("button", { name: "木で見る" }));
        const tree = screen.getByRole("dialog", { name: "変化の木" });
        const button = within(tree).getByRole("button", { name: /記録.*読み筋を盤で見る/ });
        button.focus();
        fireEvent.click(button);
        const preview = screen.getByRole("dialog", { name: /開始局面からの読み筋/ });
        expectModalAbove(preview, tree);
        fireEvent.click(within(preview).getByRole("button", { name: "閉じる" }));
        await waitFor(() => expect(document.activeElement).toBe(button));
    });

    it("読んでいる出口のカードと表に途中の値を出し、停止すると保存値に戻す", () => {
        const { doc: base, ids } = createTestStudy([null, cp(30)]);
        const doc = applyStudyOps(base, [{ type: "deleteSubtree", nodeId: ids[2] }]);
        const nodeId = ids[1];
        const preview = doc.layers[0].results[nodeId];
        const analysis = createAnalysis({
            mode: "deep",
            live: {
                nodeId,
                startedAt: null,
                depth: 16,
                preview: {
                    ...preview,
                    depth: 16,
                    candidates: [{ ...preview.candidates[0], depth: 16, score: cp(90) }],
                },
            },
        });
        const view = render(<Harness initialDoc={doc} analysis={analysis} />);
        fireEvent.click(within(moveList()).getByRole("button", { name: "木で見る" }));
        const dialog = within(screen.getByRole("dialog", { name: "変化の木" }));
        const graph = within(dialog.getByRole("region", { name: "変化の木" }));
        expect(
            graph
                .getByRole("button", { name: /評価値 \+90、読み中/ })
                .classList.contains("border-dotted"),
        ).toBe(true);
        fireEvent.click(dialog.getByRole("button", { name: "出口" }));
        const table = within(dialog.getByRole("table"));
        expect(table.getByRole("cell", { name: /読み中 \+90/ })).toBeTruthy();
        view.rerender(<Harness initialDoc={doc} analysis={createAnalysis()} />);
        expect(
            graph.getByRole("button", { name: /評価値 \+30/ }).classList.contains("border-dotted"),
        ).toBe(false);
        expect(table.getByRole("cell", { name: "+30" })).toBeTruthy();
        expect(dialog.getByText(/並びはそのまま/)).toBeTruthy();
    });

    it("木の出口を並べ替えて選び、最後の手で絞り込み、設定でパスの出口を表示できる", async () => {
        const { doc, ids } = createTestStudy([null, null, null, null, cp(-40)]);
        const branched = applyStudyOps(doc, [
            { type: "addMoves", parentId: ids[0], moves: ["5g5f", "3c3d"] },
            { type: "addMoves", parentId: ids[0], moves: ["pass", "3c3d", "2g2f"] },
        ]);
        render(<WorkspaceWithLibrary doc={branched} />);
        fireEvent.click(within(moveList()).getByRole("button", { name: "木で見る" }));
        const tree = screen.getByRole("dialog", { name: "変化の木" });
        const dialog = within(tree);
        const jump = within(dialog.getByRole("complementary", { name: "局面へ移動" }));
        fireEvent.click(jump.getByRole("button", { name: "出口" }));
        expect(jump.queryByRole("row", { name: /3 ☗2六歩/ })).toBeNull();
        expect(jump.getByRole("button", { name: "解析 ▼" })).toBeTruthy();
        fireEvent.click(jump.getByRole("button", { name: "手数・指し手" }));
        const first = () => within(jump.getByRole("table")).getAllByRole("row")[1];
        expect(first().textContent).toContain("4 ☖8四歩");
        fireEvent.click(jump.getByRole("button", { name: "手数・指し手 ▼" }));
        fireEvent.click(within(first()).getByRole("button", { name: /2 ☖3四歩/ }));
        expect(dialog.getByRole("complementary", { name: "局面へ移動" })).toBeTruthy();
        expect(dialog.getByText("2手目 ☖3四歩(33)", { selector: "output" })).toBeTruthy();
        fireEvent.change(jump.getByRole("combobox", { name: "最後の手" }), {
            target: { value: "sente" },
        });
        expect(jump.getByText("先手の手で終わる出口はありません")).toBeTruthy();
        const settings = dialog.getByRole("button", { name: /解析の設定/ });
        fireEvent.click(settings);
        const panel = screen.getByRole("dialog", { name: "解析の設定" });
        expectModalAbove(panel, tree);
        expect(within(panel).getByText(/このノートのパスの変化 1 本を隠しています/)).toBeTruthy();
        fireEvent.click(within(panel).getByRole("switch", { name: "パスを使う" }));
        const add = within(panel).getByRole("button", { name: /自分の評価関数/ });
        fireEvent.click(add);
        const library = screen.getByRole("dialog", { name: "AI（評価関数）" });
        expectModalAbove(library, panel);
        fireEvent.click(within(library).getByRole("button", { name: "閉じる" }));
        await waitFor(() => expect(document.activeElement).toBe(add));
        fireEvent.keyDown(panel, { key: "Escape" });
        await waitFor(() => expect(document.activeElement).toBe(settings));
        expect(dialog.getByRole("row", { name: /3 ☗2六歩/ })).toBeTruthy();
        const filter = jump.getByRole("combobox");
        filter.focus();
        fireEvent.keyDown(filter, { key: "Escape" });
        await waitFor(() => expect(tree.isConnected).toBe(false));
        expect(localStorage.getItem("shogi:studyTreeList")).toBe("true");
    });

    it("木を開いている間に別の画面で手が足されても、選んでいる手のまま新しい手を描く", () => {
        const { doc, ids } = createTestStudy();
        const branched = applyStudyOps(doc, [
            { type: "addMoves", parentId: ids[0], moves: ["5g5f"] },
        ]);
        let external: (ops: StudyOp[]) => void = () => {};
        render(
            <Harness
                initialDoc={branched}
                onExternal={(apply) => {
                    external = apply;
                }}
            />,
        );
        fireEvent.click(within(moveList()).getByRole("button", { name: "木で見る" }));
        const dialog = screen.getByRole("dialog", { name: "変化の木" });
        const graph = within(dialog).getByRole("region", { name: "変化の木" });
        fireEvent.click(within(graph).getByRole("button", { name: /^☗5六歩/ }));
        const before = within(graph).queryAllByRole("button", { name: /^☖8四歩/ }).length;
        // 本譜の枝（木の番号で前にある枝）に手が増え、☗5六歩の番号がずれる。
        act(() => external([{ type: "addMoves", parentId: ids[1], moves: ["8c8d"] }]));
        expect(within(dialog).getByText("1手目 ☗5六歩(57)", { selector: "output" })).toBeTruthy();
        expect(within(graph).getAllByRole("button", { name: /^☖8四歩/ })).toHaveLength(before + 1);
        expect(within(dialog).getByRole("complementary", { name: "局面" }).textContent).toContain(
            "☗5六歩(57)",
        );
    });

    it("見ている変化を本譜と入れ替えると、子の並びを入れ替える操作が流れ、元の本譜は変化として残る", async () => {
        const { doc, ids } = createTestStudy();
        const onOps = vi.fn();
        const fetchLegalMoves = vi.fn(async () => ["7g7f", "2g2f", "5g5f"]);
        render(<Harness initialDoc={doc} onOps={onOps} fetchLegalMoves={fetchLegalMoves} />);
        // 本譜の上では出さない。
        expect(within(moveList()).queryByRole("button", { name: "本譜と入れ替える" })).toBeNull();

        fireEvent.click(screen.getByRole("button", { name: /^5g 先手の歩/ }));
        await act(async () => {
            fireEvent.click(screen.getByRole("button", { name: /^5f 空マス/ }));
        });
        await waitFor(() => expect(within(moveList()).getByText("変化を表示中")).toBeTruthy());
        onOps.mockClear();

        fireEvent.click(within(moveList()).getByRole("button", { name: "本譜と入れ替える" }));

        expect(onOps).toHaveBeenCalledWith([
            {
                type: "reorderChildren",
                parentId: ids[0],
                value: [studyChildNodeId(ids[0], "5g5f"), ids[1]],
            },
        ]);
        // 見ている手順が本譜になり、元の本譜（☗7六歩）が変化として並ぶ。
        await waitFor(() => expect(within(moveList()).queryByText("変化を表示中")).toBeNull());
        expect(currentMove()).toContain("☗5六歩(57)");
        expect(
            within(moveList()).getByRole("button", { name: /変化\s*☗7六歩\(77\)\s*\d+ 手/ }),
        ).toBeTruthy();
    });

    describe("盤の下の操作（棋譜の書き出しと、いまの局面）", () => {
        const kifuGroup = () => screen.getByRole("group", { name: /^書き出す/ });
        // 局面の SFEN のコピーも、書き出しのまとまりに入る。
        const positionGroup = kifuGroup;
        afterEach(() => {
            localStorage.clear();
        });

        it("表示中の手順を KIF で、いま見ている局面までを SFEN でコピーし、押したボタンの文字で知らせる", async () => {
            const writeText = vi.fn(async (_text: string) => {});
            vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
            try {
                render(<Harness initialDoc={createTestStudy().doc} />);
                // 2 手目まで進める。
                fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));
                fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));
                expect(screen.getAllByText(/2手目 ☖3四歩\(33\)/).length).toBeGreaterThan(0);

                fireEvent.click(
                    within(kifuGroup()).getByRole("button", { name: "棋譜をコピー（KIF）" }),
                );
                await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
                // KIF は、見ている局面より先も含めた、表示中の手順の全体。
                expect(writeText.mock.calls[0][0]).toContain("先手：先手太郎");
                expect(writeText.mock.calls[0][0]).toContain("８四歩");
                expect(await within(kifuGroup()).findByText("コピーしました")).toBeTruthy();
                // ボタンの名前は、コピーしたあとも何をコピーするかのまま。
                expect(
                    within(kifuGroup()).getByRole("button", { name: "棋譜をコピー（KIF）" }),
                ).toBeTruthy();
                // コピーしたあとに形式を切り替えたら、コピーしていない形式を「コピーしました」と言わない。
                fireEvent.click(within(kifuGroup()).getByRole("radio", { name: "CSA" }));
                expect(
                    within(kifuGroup()).getByRole("button", { name: "棋譜をコピー（CSA）" }),
                ).toBeTruthy();
                fireEvent.click(within(kifuGroup()).getByRole("radio", { name: "KIF" }));
                // 画面の上の通知は出さない（ボタンの文字と二重に知らせない）。
                expect(screen.queryByText(/KIF でコピーしました/)).toBeNull();

                fireEvent.click(
                    within(positionGroup()).getByRole("button", { name: "局面をコピー（SFEN）" }),
                );
                await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
                expect(writeText.mock.calls[1][0]).toBe("position startpos moves 7g7f 3c3d");
            } finally {
                vi.unstubAllGlobals();
            }
        });

        it("「コピーしました」は 2 秒ほどで「コピー」に戻る", async () => {
            vi.useFakeTimers({ shouldAdvanceTime: true });
            vi.stubGlobal("navigator", {
                ...navigator,
                clipboard: { writeText: async () => {} },
            });
            try {
                render(<Harness initialDoc={createTestStudy().doc} />);
                fireEvent.click(
                    within(positionGroup()).getByRole("button", { name: "局面をコピー（SFEN）" }),
                );
                expect(await within(positionGroup()).findByText("コピーしました")).toBeTruthy();
                // 局面を進めたら、コピーしていない局面を「コピーしました」と言わない。
                fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));
                expect(within(positionGroup()).queryByText("コピーしました")).toBeNull();
                fireEvent.click(screen.getByRole("button", { name: "1 手戻る（←）" }));
                await act(async () => {
                    vi.advanceTimersByTime(2100);
                });
                expect(within(positionGroup()).queryByText("コピーしました")).toBeNull();
                for (const status of within(positionGroup()).getAllByRole("status")) {
                    expect(status.textContent).toBe("");
                }
            } finally {
                vi.useRealTimers();
                vi.unstubAllGlobals();
            }
        });

        it("形式の切り替えで CSA を選ぶとコピー・保存が CSA になり、選んだ形式を覚える", async () => {
            const writeText = vi.fn(async (_text: string) => {});
            vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
            try {
                const onSaveKifuFile = vi.fn();
                const view = render(
                    <Harness initialDoc={createTestStudy().doc} onSaveKifuFile={onSaveKifuFile} />,
                );
                // 「保存」だけだと、ノートの保存（クラウドに保存済み）と紛れる。
                expect(within(kifuGroup()).getByText("ファイルに保存")).toBeTruthy();
                fireEvent.click(
                    within(kifuGroup()).getByRole("button", {
                        name: "棋譜をファイルに保存（KIF）",
                    }),
                );
                fireEvent.click(within(kifuGroup()).getByRole("radio", { name: "CSA" }));
                fireEvent.click(
                    within(kifuGroup()).getByRole("button", { name: "棋譜をコピー（CSA）" }),
                );
                await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
                expect(writeText.mock.calls[0][0]).toContain("N+先手太郎");
                expect(writeText.mock.calls[0][0]).toContain("-8384FU");
                fireEvent.click(
                    within(kifuGroup()).getByRole("button", {
                        name: "棋譜をファイルに保存（CSA）",
                    }),
                );
                expect(onSaveKifuFile.mock.calls.map(([file]) => file.fileName)).toEqual([
                    "テストのノート.kif",
                    "テストのノート.csa",
                ]);
                expect(onSaveKifuFile.mock.calls[0][0].text).toContain("先手：先手太郎");
                expect(onSaveKifuFile.mock.calls[1][0].text).toContain("+7776FU");
                expect(await screen.findByText(/4 手）を CSA で保存しました/)).toBeTruthy();
                view.unmount();

                render(<Harness initialDoc={createTestStudy().doc} />);
                expect(
                    (within(kifuGroup()).getByRole("radio", { name: "CSA" }) as HTMLInputElement)
                        .checked,
                ).toBe(true);
            } finally {
                vi.unstubAllGlobals();
            }
        });

        it("保存の口が無い環境では「保存」を出さず、パスを含む手順では CSA を選べず理由を添える", () => {
            localStorage.setItem("shogi:studyKifuFormat", JSON.stringify("csa"));
            const doc = createStudyDocumentFromMoves({
                id: "77777777-7777-4777-8777-777777777777",
                title: "パス",
                origin: { kind: "paste", ref: null },
                startSfen: "startpos",
                moves: ["7g7f", "pass"],
                meta: {},
            });
            render(<Harness initialDoc={doc} />);
            expect(within(kifuGroup()).queryByRole("button", { name: /保存/ })).toBeNull();
            const csa = within(kifuGroup()).getByRole("radio", { name: "CSA" }) as HTMLInputElement;
            expect(csa.disabled).toBe(true);
            // 覚えている形式が CSA でも、書き出せない手順では KIF で書き出す。
            expect(
                (within(kifuGroup()).getByRole("radio", { name: "KIF" }) as HTMLInputElement)
                    .checked,
            ).toBe(true);
            expect(
                within(kifuGroup()).getByRole("button", { name: "棋譜をコピー（KIF）" }),
            ).toBeTruthy();
            expect(screen.getByText("パスを含む手順は CSA にできません")).toBeTruthy();
        });

        it("盤の下に「パスを指す」は出さない（パスは読み方の「パス」で足す）", () => {
            render(<Harness initialDoc={createTestStudy().doc} />);
            expect(screen.queryByRole("button", { name: "パスを指す" })).toBeNull();
        });

        it("コピーできなかったら、そう知らせ、ボタンの文字は変えない", async () => {
            vi.stubGlobal("navigator", {
                ...navigator,
                clipboard: { writeText: () => Promise.reject(new Error("denied")) },
            });
            try {
                render(<Harness initialDoc={createTestStudy().doc} />);
                fireEvent.click(
                    within(positionGroup()).getByRole("button", { name: "局面をコピー（SFEN）" }),
                );
                expect(await screen.findByText("コピーできませんでした。")).toBeTruthy();
                expect(within(positionGroup()).queryByText("コピーしました")).toBeNull();
            } finally {
                vi.unstubAllGlobals();
            }
        });

        it("「ここから対局」は確認のあとで、開始局面といま見ている局面までの手順を渡す。渡し先が無ければ出さない", async () => {
            const onPlayFromPosition = vi.fn();
            const view = render(
                <Harness
                    initialDoc={createTestStudy().doc}
                    onPlayFromPosition={onPlayFromPosition}
                />,
            );
            fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));
            const playButton = screen.getByRole("button", { name: "ここから対局…" });
            // クリックでボタンにフォーカスが移らない環境（Safari）でも、閉じたらボタンへ戻す。
            fireEvent.click(playButton);
            // ページを移る前に確認を出す。開いている間は矢印キーで局面を動かさず、やめれば移らない。
            const confirm = screen.getByRole("alertdialog", { name: "この局面から対局しますか？" });
            expect(within(confirm).getByText("1手目 ☗7六歩(77)")).toBeTruthy();
            fireEvent.keyDown(document, { key: "ArrowRight" });
            expect(within(confirm).getByText("1手目 ☗7六歩(77)")).toBeTruthy();
            fireEvent.click(within(confirm).getByRole("button", { name: "やめる" }));
            expect(onPlayFromPosition).not.toHaveBeenCalled();
            await waitFor(() => expect(document.activeElement).toBe(playButton));
            fireEvent.click(screen.getByRole("button", { name: "ここから対局…" }));
            fireEvent.click(screen.getByRole("button", { name: "対局の画面へ" }));
            expect(onPlayFromPosition).toHaveBeenCalledWith({
                sfen: expect.any(String),
                moves: ["7g7f"],
            });
            view.unmount();

            render(<Harness initialDoc={createTestStudy().doc} />);
            expect(screen.queryByRole("button", { name: "ここから対局…" })).toBeNull();
        });

        it("編集できない間も、棋譜と局面は書き出せる（止めるのは盤と右の列）", () => {
            render(<Harness initialDoc={createTestStudy().doc} locked />);
            expect(kifuGroup().closest("[inert]")).toBeNull();
            expect(
                screen.getByRole("navigation", { name: "局面の移動" }).closest("[inert]"),
            ).not.toBeNull();
            expect(moveList().closest("[inert]")).not.toBeNull();
        });

        it("表題の行の「共有」で公開設定を開く。閲覧のみのノートでは出さない", () => {
            const onOpen = vi.fn();
            const view = render(
                <Harness
                    initialDoc={createTestStudy().doc}
                    shareDialog={{ open: false, onOpen }}
                />,
            );
            expect(screen.queryByRole("button", { name: "その他の操作" })).toBeNull();
            fireEvent.click(screen.getByRole("button", { name: "共有" }));
            expect(onOpen).toHaveBeenCalledTimes(1);
            view.unmount();

            // 編集できない間も開ける（共有できない理由はダイアログの中で知らせる）。
            const lockedView = render(
                <Harness
                    initialDoc={createTestStudy().doc}
                    locked
                    shareDialog={{ open: false, onOpen }}
                />,
            );
            fireEvent.click(screen.getByRole("button", { name: "共有" }));
            expect(onOpen).toHaveBeenCalledTimes(2);
            lockedView.unmount();

            render(
                <Harness
                    initialDoc={createTestStudy().doc}
                    readOnly
                    shareDialog={{ open: false, onOpen }}
                />,
            );
            expect(screen.queryByRole("button", { name: "共有" })).toBeNull();
        });
    });

    describe("新しいノート", () => {
        const openDialog = (): HTMLElement => {
            fireEvent.click(screen.getByRole("button", { name: "新しいノート" }));
            return screen.getByRole("dialog", { name: "新しい研究ノート" });
        };

        it("既定は「開始局面からこの局面まで」で、変化・解析結果とコメントも入れて写す", async () => {
            const { doc, ids } = createTestStudy([cp(30), cp(45), cp(20), cp(80), cp(-150)]);
            doc.tree.nodes[ids[1]].comment = "1 手目のコメント";
            const onCreateFromNote = vi.fn(async (_doc: StudyDocument) => {});
            render(<Harness initialDoc={doc} newNote={{ onCreateFromNote, onImport: vi.fn() }} />);
            fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));
            fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));
            const dialog = openDialog();
            expect(
                (
                    within(dialog).getByRole("radio", {
                        name: /開始局面からこの局面まで/,
                    }) as HTMLInputElement
                ).checked,
            ).toBe(true);
            expect(
                (within(dialog).getByRole("checkbox", { name: /変化も入れる/ }) as HTMLInputElement)
                    .checked,
            ).toBe(true);
            expect(
                (
                    within(dialog).getByRole("checkbox", {
                        name: /解析結果とコメントも入れる/,
                    }) as HTMLInputElement
                ).checked,
            ).toBe(true);
            expect(
                (
                    within(dialog).getByRole("textbox", {
                        name: "新しいノートの表題",
                    }) as HTMLInputElement
                ).value,
            ).toBe("テストのノート（2 手目まで）");
            expect(within(dialog).getByText(/開始局面から 2 手目までの手順/)).toBeTruthy();

            fireEvent.click(within(dialog).getByRole("button", { name: "ノートを作る" }));
            await waitFor(() => expect(onCreateFromNote).toHaveBeenCalledTimes(1));
            const created = onCreateFromNote.mock.calls[0][0];
            expect(Object.keys(created.tree.nodes).sort()).toEqual(ids.slice(0, 3).sort());
            expect(created.tree.nodes[ids[1]].comment).toBe("1 手目のコメント");
            expect(Object.keys(created.layers[0].results).sort()).toEqual(ids.slice(0, 3).sort());
            expect(created.title).toBe("テストのノート（2 手目まで）");
            // 作ったら閉じる。
            await waitFor(() =>
                expect(screen.queryByRole("dialog", { name: "新しい研究ノート" })).toBeNull(),
            );
        });

        it("「この局面だけ」では変化のチェックを押せず、表題は「（N 手目から）」になる", () => {
            render(
                <Harness
                    initialDoc={createTestStudy().doc}
                    newNote={{ onCreateFromNote: vi.fn(), onImport: vi.fn() }}
                />,
            );
            fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));
            const dialog = openDialog();
            fireEvent.click(within(dialog).getByRole("radio", { name: /この局面だけ/ }));
            const variations = within(dialog).getByRole("checkbox", {
                name: /変化も入れる/,
            }) as HTMLInputElement;
            expect(variations.disabled).toBe(true);
            expect(variations.checked).toBe(false);
            expect(
                (
                    within(dialog).getByRole("textbox", {
                        name: "新しいノートの表題",
                    }) as HTMLInputElement
                ).value,
            ).toBe("テストのノート（1 手目から）");
            fireEvent.click(within(dialog).getByRole("radio", { name: /ノートまるごと/ }));
            expect(
                (
                    within(dialog).getByRole("textbox", {
                        name: "新しいノートの表題",
                    }) as HTMLInputElement
                ).value,
            ).toBe("テストのノート（写し）");
        });

        it("閉じて開き直すと、最初の面と既定の選び方に戻る", async () => {
            render(
                <Harness
                    initialDoc={createTestStudy().doc}
                    newNote={{ onCreateFromNote: vi.fn(), onImport: vi.fn() }}
                />,
            );
            let dialog = openDialog();
            fireEvent.click(within(dialog).getByRole("radio", { name: /この局面だけ/ }));
            fireEvent.click(within(dialog).getByRole("tab", { name: "棋譜・局面を読む" }));
            fireEvent.keyDown(dialog, { key: "Escape" });
            await waitFor(() =>
                expect(screen.queryByRole("dialog", { name: "新しい研究ノート" })).toBeNull(),
            );
            dialog = openDialog();
            expect(
                within(dialog)
                    .getByRole("tab", { name: "いまのノートから" })
                    .getAttribute("aria-selected"),
            ).toBe("true");
            expect(
                (
                    within(dialog).getByRole("radio", {
                        name: /開始局面からこの局面まで/,
                    }) as HTMLInputElement
                ).checked,
            ).toBe(true);
        });

        it("左右の矢印キーで面を移る", () => {
            render(
                <Harness
                    initialDoc={createTestStudy().doc}
                    newNote={{ onCreateFromNote: vi.fn(), onImport: vi.fn() }}
                />,
            );
            const dialog = openDialog();
            const first = within(dialog).getByRole("tab", { name: "いまのノートから" });
            fireEvent.keyDown(first, { key: "ArrowRight" });
            const second = within(dialog).getByRole("tab", { name: "棋譜・局面を読む" });
            expect(second.getAttribute("aria-selected")).toBe("true");
            expect(document.activeElement).toBe(second);
        });

        it("長い表題でも、範囲の印は切り詰めで落とさない", async () => {
            const { doc } = createTestStudy();
            const long = "長".repeat(STUDY_LIMITS.titleLength);
            const onCreateFromNote = vi.fn(async (_doc: StudyDocument) => {});
            render(
                <Harness
                    initialDoc={{ ...doc, title: long }}
                    newNote={{ onCreateFromNote, onImport: vi.fn() }}
                />,
            );
            const dialog = openDialog();
            fireEvent.click(within(dialog).getByRole("radio", { name: /ノートまるごと/ }));
            fireEvent.click(within(dialog).getByRole("button", { name: "ノートを作る" }));
            await waitFor(() => expect(onCreateFromNote).toHaveBeenCalledTimes(1));
            const title = onCreateFromNote.mock.calls[0][0].title;
            expect(title.endsWith("（写し）")).toBe(true);
            expect(Array.from(title)).toHaveLength(STUDY_LIMITS.titleLength);
        });

        it("作っている間に閉じて開き直しても、保存が終わるまでは別のノートを作らせない", async () => {
            let finish: () => void = () => {};
            const onCreateFromNote = vi.fn(
                () =>
                    new Promise<void>((resolve) => {
                        finish = resolve;
                    }),
            );
            const onImport = vi.fn(async () => {});
            render(
                <Harness
                    initialDoc={createTestStudy().doc}
                    newNote={{ onCreateFromNote, onImport }}
                />,
            );
            let dialog = openDialog();
            fireEvent.click(within(dialog).getByRole("button", { name: "ノートを作る" }));
            await waitFor(() => expect(onCreateFromNote).toHaveBeenCalledTimes(1));
            // 保存が止まっても閉じられる。
            fireEvent.keyDown(dialog, { key: "Escape" });
            await waitFor(() =>
                expect(screen.queryByRole("dialog", { name: "新しい研究ノート" })).toBeNull(),
            );
            dialog = openDialog();
            expect(
                within(dialog).getByRole<HTMLButtonElement>("button", { name: "作成中…" }).disabled,
            ).toBe(true);
            expect(
                within(dialog).getByRole<HTMLButtonElement>("tab", { name: "棋譜・局面を読む" })
                    .disabled,
            ).toBe(true);
            await act(async () => finish());
            expect(
                within(dialog).getByRole<HTMLButtonElement>("button", { name: "ノートを作る" })
                    .disabled,
            ).toBe(false);
            expect(onImport).not.toHaveBeenCalled();
        });

        it("閉じて開き直したあとに作れなかったときも、理由を出す", async () => {
            let fail: (error: Error) => void = () => {};
            const onCreateFromNote = vi.fn(
                () =>
                    new Promise<void>((_resolve, reject) => {
                        fail = reject;
                    }),
            );
            render(
                <Harness
                    initialDoc={createTestStudy().doc}
                    newNote={{ onCreateFromNote, onImport: vi.fn() }}
                />,
            );
            let dialog = openDialog();
            fireEvent.click(within(dialog).getByRole("button", { name: "ノートを作る" }));
            await waitFor(() => expect(onCreateFromNote).toHaveBeenCalledTimes(1));
            fireEvent.keyDown(dialog, { key: "Escape" });
            await waitFor(() =>
                expect(screen.queryByRole("dialog", { name: "新しい研究ノート" })).toBeNull(),
            );
            dialog = openDialog();
            await act(async () => fail(new Error("保存できませんでした")));
            expect((await within(dialog).findByRole("alert")).textContent).toBe(
                "保存できませんでした",
            );
        });

        it("棋譜から作るのを閉じて開き直したあとに失敗しても、取り込みの面に理由を出す", async () => {
            let fail: (error: Error) => void = () => {};
            const onImport = vi.fn(
                () =>
                    new Promise<void>((_resolve, reject) => {
                        fail = reject;
                    }),
            );
            render(
                <Harness
                    initialDoc={createTestStudy().doc}
                    newNote={{ onCreateFromNote: vi.fn(), onImport }}
                />,
            );
            let dialog = openDialog();
            fireEvent.click(within(dialog).getByRole("tab", { name: "棋譜・局面を読む" }));
            fireEvent.change(within(dialog).getByRole("textbox", { name: "棋譜のテキスト" }), {
                target: { value: "position startpos moves 7g7f" },
            });
            fireEvent.click(within(dialog).getByRole("button", { name: "ノートを作る" }));
            await waitFor(() => expect(onImport).toHaveBeenCalledTimes(1));
            fireEvent.keyDown(dialog, { key: "Escape" });
            await waitFor(() =>
                expect(screen.queryByRole("dialog", { name: "新しい研究ノート" })).toBeNull(),
            );
            dialog = openDialog();
            await act(async () => fail(new Error("取り込めませんでした")));
            fireEvent.click(within(dialog).getByRole("tab", { name: "棋譜・局面を読む" }));
            expect((await within(dialog).findByRole("alert")).textContent).toBe(
                "取り込めませんでした",
            );
        });

        it("保存を待つ間に閉じたら、作り終えても新しいノートを開かせない", async () => {
            let finish: () => void = () => {};
            const onImport = vi.fn(
                (_source: unknown, _options: { shouldOpen: () => boolean }) =>
                    new Promise<void>((resolve) => {
                        finish = resolve;
                    }),
            );
            render(
                <Harness
                    initialDoc={createTestStudy().doc}
                    newNote={{ onCreateFromNote: vi.fn(), onImport }}
                />,
            );
            const dialog = openDialog();
            fireEvent.click(within(dialog).getByRole("tab", { name: "棋譜・局面を読む" }));
            fireEvent.change(within(dialog).getByRole("textbox", { name: "棋譜のテキスト" }), {
                target: { value: "position startpos moves 7g7f" },
            });
            fireEvent.click(within(dialog).getByRole("button", { name: "ノートを作る" }));
            await waitFor(() => expect(onImport).toHaveBeenCalledTimes(1));
            const { shouldOpen } = onImport.mock.calls[0][1];
            expect(shouldOpen()).toBe(true);
            fireEvent.click(within(dialog).getByRole("button", { name: "やめる" }));
            await waitFor(() =>
                expect(screen.queryByRole("dialog", { name: "新しい研究ノート" })).toBeNull(),
            );
            expect(shouldOpen()).toBe(false);
            await act(async () => finish());
            // 開き直しても、閉じる前の作成のぶんは開いてよいことにならない。
            openDialog();
            expect(shouldOpen()).toBe(false);
        });

        it("保存を待つ間に画面ごと消えたら、作り終えても新しいノートを開かせない", async () => {
            const onImport = vi.fn(
                (_source: unknown, _options: { shouldOpen: () => boolean }) =>
                    new Promise<void>(() => {}),
            );
            const view = render(
                <Harness
                    initialDoc={createTestStudy().doc}
                    newNote={{ onCreateFromNote: vi.fn(), onImport }}
                />,
            );
            const dialog = openDialog();
            fireEvent.click(within(dialog).getByRole("tab", { name: "棋譜・局面を読む" }));
            fireEvent.change(within(dialog).getByRole("textbox", { name: "棋譜のテキスト" }), {
                target: { value: "position startpos moves 7g7f" },
            });
            fireEvent.click(within(dialog).getByRole("button", { name: "ノートを作る" }));
            await waitFor(() => expect(onImport).toHaveBeenCalledTimes(1));
            const { shouldOpen } = onImport.mock.calls[0][1];
            view.unmount();
            expect(shouldOpen()).toBe(false);
        });

        it("作れなかったら理由を出し、閉じない", async () => {
            render(
                <Harness
                    initialDoc={createTestStudy().doc}
                    newNote={{
                        onCreateFromNote: async () => {
                            throw new Error("保存できませんでした");
                        },
                        onImport: vi.fn(),
                    }}
                />,
            );
            const dialog = openDialog();
            fireEvent.click(within(dialog).getByRole("button", { name: "ノートを作る" }));
            expect((await within(dialog).findByRole("alert")).textContent).toBe(
                "保存できませんでした",
            );
            expect(screen.getByRole("dialog", { name: "新しい研究ノート" })).toBeTruthy();
        });

        it("「棋譜・局面を読む」で貼り付けた棋譜からも作れる", async () => {
            const onImport = vi.fn(async () => {});
            render(
                <Harness
                    initialDoc={createTestStudy().doc}
                    newNote={{ onCreateFromNote: vi.fn(), onImport }}
                />,
            );
            const dialog = openDialog();
            fireEvent.click(within(dialog).getByRole("tab", { name: "棋譜・局面を読む" }));
            fireEvent.change(within(dialog).getByRole("textbox", { name: "棋譜のテキスト" }), {
                target: { value: "position startpos moves 7g7f" },
            });
            fireEvent.click(within(dialog).getByRole("button", { name: "ノートを作る" }));
            await waitFor(() => expect(onImport).toHaveBeenCalledTimes(1));
            expect(onImport.mock.calls[0]).toEqual([
                expect.objectContaining({ kind: "moves", moves: ["7g7f"] }),
                { shouldOpen: expect.any(Function) },
            ]);
        });

        it("閲覧のみのノートからも作れる。編集できない間と、渡されなければ出さない", () => {
            const view = render(
                <Harness
                    initialDoc={createTestStudy().doc}
                    readOnly
                    newNote={{ onCreateFromNote: vi.fn(), onImport: vi.fn() }}
                />,
            );
            expect(openDialog()).toBeTruthy();
            view.unmount();
            // ログインが切れている間は出さない（持ち主を確かめられないノートを写させない）。
            const lockedView = render(
                <Harness
                    initialDoc={createTestStudy().doc}
                    locked
                    newNote={{ onCreateFromNote: vi.fn(), onImport: vi.fn() }}
                />,
            );
            expect(screen.queryByRole("button", { name: "新しいノート" })).toBeNull();
            lockedView.unmount();
            render(<Harness initialDoc={createTestStudy().doc} />);
            expect(screen.queryByRole("button", { name: "新しいノート" })).toBeNull();
        });
    });

    it("既にある手を指したときは、手を足さずにその手へ移る", async () => {
        const { doc } = createTestStudy();
        const onOps = vi.fn();
        render(<Harness initialDoc={doc} onOps={onOps} fetchLegalMoves={async () => ["7g7f"]} />);

        fireEvent.click(screen.getByRole("button", { name: /^7g 先手の歩/ }));
        await act(async () => {
            fireEvent.click(screen.getByRole("button", { name: /^7f 空マス/ }));
        });

        await waitFor(() => expect(currentMove()).toContain("☗7六歩(77)"));
        expect(onOps).not.toHaveBeenCalled();
    });

    it("コメント欄は畳んでおき、盤の上のボタンで開く。コメントのある手ではボタンに印を付ける", () => {
        const { doc, ids } = createTestStudy();
        doc.tree.nodes[ids[1]].comment = "角道を開ける";
        render(<Harness initialDoc={doc} />);

        // 畳んでいる間も欄は描いたまま（書きかけの保存が進むように）、見えないだけにする。
        expect(screen.queryByRole("textbox", { name: "コメント" })).toBeNull();
        expect(screen.getByRole("button", { name: "コメントを開く" })).toBeTruthy();

        fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));
        const open = screen.getByRole("button", { name: "コメントを開く（コメントあり）" });
        fireEvent.click(open);
        expect(
            (screen.getByRole("textbox", { name: "コメント" }) as HTMLTextAreaElement).value,
        ).toBe("角道を開ける");

        // 開いたままにすれば、手を送っても出続ける。
        fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));
        expect(screen.getByRole("textbox", { name: "コメント" })).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "コメントを閉じる" }));
        expect(screen.queryByRole("textbox", { name: "コメント" })).toBeNull();
    });

    it("コメント欄の「完了」を押すと、入力が止まるのを待たずに保存して閉じ、開いたボタンへ戻る", async () => {
        const onOps = vi.fn();
        const { doc } = createTestStudy();
        render(<Harness initialDoc={doc} onOps={onOps} />);
        fireEvent.change(commentTextbox(), { target: { value: "ここが分岐点" } });
        expect(screen.getByText("入力が止まると保存します")).toBeTruthy();

        fireEvent.click(screen.getByRole("button", { name: "完了" }));
        expect(onOps).toHaveBeenCalledWith([
            expect.objectContaining({ type: "setComment", value: "ここが分岐点" }),
        ]);
        expect(screen.queryByRole("textbox", { name: "コメント" })).toBeNull();
        await waitFor(() =>
            expect(document.activeElement).toBe(
                screen.getByRole("button", { name: /^コメントを開く/ }),
            ),
        );
    });

    it("長すぎて保存できないコメントでは、「完了」を押しても閉じない", () => {
        const onOps = vi.fn();
        const { doc } = createTestStudy();
        render(<Harness initialDoc={doc} onOps={onOps} />);
        fireEvent.change(commentTextbox(), { target: { value: "あ".repeat(2000) } });

        fireEvent.click(screen.getByRole("button", { name: "完了" }));
        expect(screen.getByRole("textbox", { name: "コメント" })).toBeTruthy();
        expect(screen.getByRole("alert").textContent).toContain("コメントが長すぎます");
        expect(onOps).not.toHaveBeenCalledWith([expect.objectContaining({ type: "setComment" })]);
    });

    it("保存できていない書きかけがある手では、畳んでいてもコメント欄を開いて見せ、直している間も開いたままにする", () => {
        const { doc, ids } = createTestStudy();
        const tooLong = "あ".repeat(2000);
        render(
            <Harness
                initialDoc={doc}
                initialCommentDrafts={[{ nodeId: ids[1], text: tooLong, base: "" }]}
            />,
        );

        // 書きかけの無い手では、畳んだまま。
        expect(screen.queryByRole("textbox", { name: "コメント" })).toBeNull();

        // 長すぎる書きかけのある手へ移ると、ボタンを押さなくても欄が開く（閉じることはできない）。
        fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));
        const comment = () =>
            screen.getByRole("textbox", { name: "コメント" }) as HTMLTextAreaElement;
        expect(comment().value).toBe(tooLong);
        expect(
            (
                screen.getByRole("button", {
                    name: "コメント（保存できていない書きかけがあります）",
                }) as HTMLButtonElement
            ).disabled,
        ).toBe(true);

        // 短くして上限に収まっても、入力中の欄は閉じない。
        fireEvent.change(comment(), { target: { value: "短くした" } });
        expect(comment().value).toBe("短くした");
        expect(screen.getByRole("button", { name: "コメントを閉じる" })).toBeTruthy();
    });

    it("保存できなかった書きかけがある手は、欄を畳んでもボタンの名前で分かる", async () => {
        const { doc } = createTestStudy();
        render(<Harness initialDoc={doc} rejectOps />);

        fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));
        const comment = commentTextbox();
        fireEvent.change(comment, { target: { value: "保存できない" } });
        fireEvent.blur(comment);
        await act(async () => {});

        fireEvent.click(screen.getByRole("button", { name: "コメントを閉じる" }));
        expect(
            screen.getByRole("button", { name: "コメントを開く（保存していない書きかけあり）" }),
        ).toBeTruthy();
    });

    it("表題が「先手 対 後手」の形のままなら、対局者の行を重ねて出さない", () => {
        const { doc } = createTestStudy();
        const view = render(<Harness initialDoc={doc} />);
        expect(screen.getByText("☗先手太郎 対 ☖後手花子")).toBeTruthy();
        view.unmount();

        const same = render(<Harness initialDoc={{ ...doc, title: "先手太郎 対 後手花子" }} />);
        expect(screen.queryByText("☗先手太郎 対 ☖後手花子")).toBeNull();
        same.unmount();

        // 名前を含むだけの表題（利用者が書き換えた）では、先後の分かる行を残す。
        render(<Harness initialDoc={{ ...doc, title: "先手太郎と後手花子の研究" }} />);
        expect(screen.getByText("☗先手太郎 対 ☖後手花子")).toBeTruthy();
    });

    it("コメント・表題の編集が操作として流れる", async () => {
        const { doc, ids } = createTestStudy();
        const onOps = vi.fn();
        render(<Harness initialDoc={doc} onOps={onOps} />);

        fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));

        const comment = commentTextbox();
        fireEvent.change(comment, { target: { value: "角道を開ける" } });
        fireEvent.blur(comment);
        expect(onOps).toHaveBeenLastCalledWith([
            { type: "setComment", nodeId: ids[1], value: "角道を開ける" },
        ]);

        const title = screen.getByRole("textbox", { name: "研究ノートの表題" });
        fireEvent.change(title, { target: { value: "  振り返り  " } });
        fireEvent.blur(title);
        expect(onOps).toHaveBeenLastCalledWith([{ type: "setTitle", value: "振り返り" }]);
    });

    it("キーボードの ← → で手を移動する", () => {
        render(<Harness initialDoc={createTestStudy().doc} />);

        fireEvent.keyDown(document, { key: "ArrowRight" });
        fireEvent.keyDown(document, { key: "ArrowRight" });
        expect(currentMove()).toContain("☖3四歩(33)");
        fireEvent.keyDown(document, { key: "ArrowLeft" });
        expect(currentMove()).toContain("☗7六歩(77)");
        fireEvent.keyDown(document, { key: "End" });
        expect(currentMove()).toContain("☖8四歩(83)");
    });

    it("変化は確認してから削除する", async () => {
        const { doc, ids } = createTestStudy();
        const branchId = studyChildNodeId(ids[0], "5g5f");
        const withBranch = applyStudyOps(doc, [
            { type: "addMoves", parentId: ids[0], moves: ["5g5f"] },
        ]);
        const onOps = vi.fn();
        render(<Harness initialDoc={withBranch} onOps={onOps} />);

        fireEvent.click(within(moveList()).getByRole("button", { name: "変化 ☗5六歩(57) を削除" }));
        expect(onOps).not.toHaveBeenCalled();
        fireEvent.click(await screen.findByRole("button", { name: "削除する" }));

        expect(onOps).toHaveBeenCalledWith([{ type: "deleteSubtree", nodeId: branchId }]);
        await waitFor(() =>
            expect(
                within(moveList()).queryByRole("button", { name: /変化\s*☗5六歩\(57\)\s*1 手/ }),
            ).toBeNull(),
        );
    });

    it("読み筋を変化として追加できる", () => {
        const { doc, ids } = createTestStudy();
        // 開始局面の候補手に、本譜と違う読み筋を入れる。
        const analyzed = applyStudyOps(createTestStudy([cp(30), null, null, null, null]).doc, [
            {
                type: "putAnalysis",
                layerId: TEST_LAYER_ID,
                nodeId: ids[0],
                result: {
                    runId: "run-2",
                    completion: "completed",
                    depth: 20,
                    nodes: null,
                    timeMs: null,
                    execution: { threads: null, hashMb: null, parallelWorkers: null },
                    candidates: [
                        {
                            rank: 1,
                            score: cp(60),
                            depth: 20,
                            seldepth: null,
                            pv: ["2g2f", "8c8d"],
                        },
                    ],
                },
            },
        ]);
        expect(doc.id).toBe(analyzed.id);
        const onOps = vi.fn();
        render(<Harness initialDoc={analyzed} onOps={onOps} />);

        fireEvent.click(screen.getByRole("button", { name: "候補 1 の読み筋を変化として追加" }));

        expect(onOps).toHaveBeenCalledWith([
            { type: "addMoves", parentId: ids[0], moves: ["2g2f", "8c8d"] },
        ]);
        expect(currentMove()).toContain("☗2六歩(27)");
        expect(screen.getByText("読み筋を変化として追加しました（2 手）")).toBeTruthy();
    });

    it("「読む」は、いま見ている局面を読む", async () => {
        const { doc, ids } = createTestStudy();
        const analysis = createAnalysis();
        render(<Harness initialDoc={doc} analysis={analysis} />);

        fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));
        fireEvent.click(readModeButton("読む"));
        await waitFor(() => expect(analysis.startDeep).toHaveBeenCalledWith(ids[1]));
    });

    it("保存した先頭の子を復元できなくても、表示上の本譜は削除できない", () => {
        const { doc, ids } = createTestStudy();
        const branched = applyStudyOps(doc, [
            { type: "addMoves", parentId: ids[0], moves: ["5e5d"] },
            {
                type: "reorderChildren",
                parentId: ids[0],
                value: [studyChildNodeId(ids[0], "5e5d"), ids[1]],
            },
        ]);
        render(<Harness initialDoc={branched} initialNodeId={ids[1]} />);
        expect(currentMove()).toContain("7六歩");
        const list = within(moveList());
        expect(list.queryByText("変化を表示中")).toBeNull();
        expect(list.queryByRole("button", { name: "本譜と入れ替える" })).toBeNull();
        expect(list.queryByRole("button", { name: "いま見ている変化を削除" })).toBeNull();
    });

    it.each([false, true])("パス表示 %s で通常手を消しても兄弟のパスと分岐点が残る", (enabled) => {
        localStorage.setItem("shogi:studyPassEnabled", JSON.stringify(enabled));
        const { doc, ids } = createTestStudy();
        const fork = studyChildNodeId(ids[0], "5g5f");
        const child = studyChildNodeId(fork, "3c3d");
        const pass = studyChildNodeId(fork, "pass");
        const branched = applyStudyOps(doc, [
            { type: "addMoves", parentId: ids[0], moves: ["5g5f", "3c3d"] },
            { type: "addMoves", parentId: fork, moves: ["pass", "2g2f"] },
        ]);
        const onOps = vi.fn();
        render(<Harness initialDoc={branched} initialNodeId={child} onOps={onOps} />);
        fireEvent.click(within(moveList()).getByRole("button", { name: "いま見ている変化を削除" }));
        fireEvent.click(screen.getByRole("button", { name: "削除する" }));
        const remaining = applyStudyOps(branched, onOps.mock.calls[0][0]).tree.nodes;
        expect(remaining[child]).toBeUndefined();
        expect(remaining[fork].children).toEqual([pass]);
        expect(remaining[studyChildNodeId(pass, "2g2f")]).toBeDefined();
    });

    it.each(["readOnly", "locked"] as const)(
        "%s ではパスの局面をそのまま開き、知らせを出さない",
        (mode) => {
            const { doc, ids } = createTestStudy();
            const branched = applyStudyOps(doc, [
                { type: "addMoves", parentId: ids[0], moves: ["pass"] },
            ]);
            render(
                <Harness
                    initialDoc={branched}
                    initialNodeId={studyChildNodeId(ids[0], "pass")}
                    {...{ [mode]: true }}
                />,
            );
            expect(currentMove()).toContain("パス");
            expect(screen.queryByText(/解析の設定で表示できます/)).toBeNull();
        },
    );

    it("隠した知らせは端末でノートごとに一度だけ出す", () => {
        const { doc, ids } = createTestStudy();
        const branched = applyStudyOps(doc, [
            { type: "addMoves", parentId: ids[0], moves: ["pass"] },
        ]);
        const notice = () => screen.queryByText(/解析の設定で表示できます/);
        const first = render(<Harness initialDoc={branched} />);
        expect(notice()).toBeTruthy();
        first.rerender(<Harness initialDoc={branched} locked />);
        expect(notice()).toBeNull();
        first.unmount();
        const second = render(<Harness initialDoc={branched} />);
        expect(notice()).toBeNull();
        second.unmount();
        render(
            <Harness initialDoc={{ ...branched, id: "22222222-2222-4222-8222-222222222222" }} />,
        );
        expect(notice()).toBeTruthy();
    });

    it.each([
        { pv: ["pass", "3c3d"], disabled: true },
        { pv: ["7g7f", "pass", "2g2f"], disabled: false },
    ])("候補の読み筋 $pv は変化のパスの手前まで使う", ({ pv, disabled }) => {
        const { doc, ids } = createTestStudy([cp(1)]);
        const branched = applyStudyOps(doc, [
            putScoreOp(ids[0], cp(2), { pv }),
            { type: "addMoves", parentId: ids[0], moves: ["pass"] },
        ]);
        const onOps = vi.fn();
        render(<Harness initialDoc={branched} onOps={onOps} />);
        const preview = screen.getByRole("button", {
            name: "候補 1 の読み筋を盤で見る",
        }) as HTMLButtonElement;
        const add = screen.getByRole("button", {
            name: "候補 1 の読み筋を変化として追加",
        }) as HTMLButtonElement;
        expect(preview.disabled).toBe(disabled);
        expect(add.disabled).toBe(disabled);
        if (!disabled) {
            fireEvent.click(preview);
            const dialog = within(screen.getByRole("dialog", { name: /開始局面からの読み筋/ }));
            fireEvent.click(dialog.getByRole("button", { name: ">|" }));
            expect(dialog.getByText("1/1手")).toBeTruthy();
            fireEvent.click(dialog.getByRole("button", { name: "閉じる" }));
        }
        fireEvent.click(add);
        expect(onOps).not.toHaveBeenCalled();
        if (!disabled) expect(currentMove()).toContain("7六歩");
    });

    it("パスで使えない読み筋の操作はフォーカスで理由を示し、クリックで通知する", async () => {
        const { doc, ids } = createTestStudy([cp(1)]);
        const pv = ["pass", "3c3d"];
        const analyzed = applyStudyOps(doc, [
            putScoreOp(ids[0], cp(2), { pv }),
            {
                type: "setSource",
                nodeId: ids[0],
                value: { kind: "csa", score: null, pv, elapsedMs: null },
            },
        ]);
        const onOps = vi.fn();
        render(<Harness initialDoc={analyzed} onOps={onOps} />);
        const reason = "パスの変化は隠しています（解析の設定の「パスを使う」で表示）";
        for (const name of [
            "候補 1 の読み筋を盤で見る",
            "候補 1 の読み筋を変化として追加",
            "対局時の読み筋を見る",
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
            expect(
                screen.getAllByRole("status").some((el) => within(el).queryByText(description)),
            ).toBe(true);
            expect(screen.queryByRole("dialog")).toBeNull();
            expect(onOps).not.toHaveBeenCalled();
            act(() => trigger.blur());
        }
    });

    it("パスの先を開き直すと分岐の手前に戻り、隠した本数を知らせる", () => {
        const { doc, ids } = createTestStudy();
        const branched = applyStudyOps(doc, [
            { type: "addMoves", parentId: ids[1], moves: ["pass", "2g2f"] },
        ]);
        const pass = studyChildNodeId(ids[1], "pass");
        render(<Harness initialDoc={branched} initialNodeId={studyChildNodeId(pass, "2g2f")} />);
        expect(currentMove()).toContain("7六歩");
        expect(screen.getByText(/パスの変化 1 本は隠しています/)).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));
        expect(currentMove()).toContain("3四歩");
    });

    it("設定でパスを有効にして読み、無効にすると停止して直前の局面に戻る", async () => {
        const { doc, ids } = createTestStudy();
        const analysis = createAnalysis();
        const { rerender } = render(
            <Harness initialDoc={doc} analysis={analysis} fetchLegalMoves={async () => ["pass"]} />,
        );
        const buttons = () =>
            within(screen.getByRole("group", { name: "読み方" })).getAllByRole("button");
        const toggle = () => {
            fireEvent.click(screen.getByRole("button", { name: /^解析の設定/ }));
            const dialog = screen.getByRole("dialog", { name: "解析の設定" });
            fireEvent.click(within(dialog).getByRole("switch", { name: "パスを使う" }));
            fireEvent.keyDown(dialog, { key: "Escape" });
        };
        expect(buttons().map((b) => b.textContent)).toEqual(["読む", "詰み", "停止"]);
        toggle();
        expect(buttons()).toHaveLength(4);
        fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));
        const parent = currentMove();
        fireEvent.click(readModeButton("パス"));
        await waitFor(() =>
            expect(analysis.startDeep).toHaveBeenCalledWith(studyChildNodeId(ids[1], "pass")),
        );
        rerender(<Harness initialDoc={doc} analysis={{ ...analysis, mode: "deep" }} />);
        expect(currentMove()).toContain("パス");
        toggle();
        expect(analysis.cancel).toHaveBeenCalledTimes(1);
        rerender(<Harness initialDoc={doc} analysis={analysis} />);
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(analysis.startDeep).toHaveBeenCalledTimes(1);
        expect(buttons()).toHaveLength(3);
        expect(isSelected(readModeButton("停止"))).toBe(true);
        expect(currentMove()).toEqual(parent);
        expect(localStorage.getItem("shogi:studyPassEnabled")).toBe("false");
    });

    it("「パス」は、パスを変化として足してその局面へ移って読み続け、局面を移ると「読む」になる", async () => {
        localStorage.setItem("shogi:studyPassEnabled", "true");
        const { doc, ids } = createTestStudy();
        const analysis = createAnalysis();
        const onOps = vi.fn();
        const view = render(
            <Harness
                initialDoc={doc}
                analysis={analysis}
                onOps={onOps}
                fetchLegalMoves={async () => ["3c3d", "pass"]}
            />,
        );

        fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));
        fireEvent.click(readModeButton("パス"));
        await waitFor(() =>
            expect(analysis.startDeep).toHaveBeenCalledWith(studyChildNodeId(ids[1], "pass")),
        );
        expect(onOps).toHaveBeenCalledWith([
            { type: "addMoves", parentId: ids[1], moves: ["pass"] },
        ]);
        expect(currentMove()).toContain("パス");
        expect(isSelected(readModeButton("パス"))).toBe(true);
        // パスの局面を離れたら「読む」になり、移った先を読む。
        fireEvent.click(screen.getByRole("button", { name: "1 手戻る（←）" }));
        expect(isSelected(readModeButton("読む"))).toBe(true);
        await waitFor(() => expect(analysis.startDeep).toHaveBeenLastCalledWith(ids[1]));
        view.unmount();

        render(<Harness initialDoc={doc} locked />);
        expect(screen.queryByRole("button", { name: "パス" })).toBeNull();
    });

    it("パスできない局面（合法手にパスが無い。王手がかかっている、など）で「パス」を選んだら、手を足さずに知らせる", async () => {
        localStorage.setItem("shogi:studyPassEnabled", "true");
        const onOps = vi.fn();
        render(
            <Harness
                initialDoc={createTestStudy().doc}
                analysis={createAnalysis()}
                onOps={onOps}
                fetchLegalMoves={async () => ["7g7f"]}
            />,
        );
        fireEvent.click(readModeButton("パス"));
        expect(await screen.findByText(/この局面ではパスできません/)).toBeTruthy();
        expect(onOps).not.toHaveBeenCalled();
    });

    it("「パス」の合法手の確認を待つ間に「詰み」を選んだら、パスは足さず、読み方は「詰み」にする", async () => {
        localStorage.setItem("shogi:studyPassEnabled", "true");
        const { doc } = createTestStudy();
        const analysis = createAnalysis();
        const mate = createMate();
        let answerLegalMoves = (_moves: string[]): void => {};
        render(
            <Harness
                initialDoc={doc}
                analysis={analysis}
                mate={mate}
                fetchLegalMoves={() =>
                    new Promise<string[]>((resolve) => {
                        answerLegalMoves = resolve;
                    })
                }
            />,
        );

        fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));
        fireEvent.click(readModeButton("パス"));
        // 確かめている間も「パス」と出す。
        expect(isSelected(readModeButton("パス"))).toBe(true);
        fireEvent.click(readModeButton("詰み"));
        await waitFor(() => expect(mate.start).toHaveBeenCalled());
        await act(async () => {
            answerLegalMoves(["3c3d", "pass"]);
        });
        expect(currentMove()).not.toContain("パス");
        expect(analysis.startDeep).not.toHaveBeenCalled();
        expect(isSelected(readModeButton("詰み"))).toBe(true);
    });

    it("「パス」の合法手の確認を待つ間に「停止」を選んだら、パスは足さない", async () => {
        localStorage.setItem("shogi:studyPassEnabled", "true");
        const { doc } = createTestStudy();
        const onOps = vi.fn();
        let answerLegalMoves = (_moves: string[]): void => {};
        render(
            <Harness
                initialDoc={doc}
                onOps={onOps}
                fetchLegalMoves={() =>
                    new Promise<string[]>((resolve) => {
                        answerLegalMoves = resolve;
                    })
                }
            />,
        );

        fireEvent.click(readModeButton("パス"));
        fireEvent.click(readModeButton("停止"));
        await act(async () => {
            answerLegalMoves(["3c3d", "pass"]);
        });
        expect(onOps).not.toHaveBeenCalled();
        expect(isSelected(readModeButton("停止"))).toBe(true);
    });

    it("「パス」の合法手の確認を待つ間に全体を解析を押したら、パスは足さない", async () => {
        localStorage.setItem("shogi:studyPassEnabled", "true");
        const { doc } = createTestStudy();
        const onOps = vi.fn();
        const analysis = createAnalysis();
        let answerLegalMoves = (_moves: string[]): void => {};
        render(
            <Harness
                initialDoc={doc}
                analysis={analysis}
                onOps={onOps}
                fetchLegalMoves={() =>
                    new Promise<string[]>((resolve) => {
                        answerLegalMoves = resolve;
                    })
                }
            />,
        );

        fireEvent.click(readModeButton("パス"));
        confirmFullAnalysis();
        await act(async () => {
            answerLegalMoves(["3c3d", "pass"]);
        });
        expect(analysis.startFull).toHaveBeenCalled();
        expect(onOps).not.toHaveBeenCalled();
    });

    it("別のタブで「停止」から「読む」へ戻したのを、このタブが前に書いた「読む」と取り違えない", async () => {
        localStorage.setItem("shogi:studyPassEnabled", "true");
        localStorage.setItem("shogi:studyReadMode", '"stop"');
        const { doc } = createTestStudy();
        const onOps = vi.fn();
        let answerLegalMoves = (_moves: string[]): void => {};
        render(
            <Harness
                initialDoc={doc}
                onOps={onOps}
                fetchLegalMoves={() =>
                    new Promise<string[]>((resolve) => {
                        answerLegalMoves = resolve;
                    })
                }
            />,
        );
        const writeElsewhere = (value: string): void => {
            act(() => {
                localStorage.setItem("shogi:studyReadMode", value);
                window.dispatchEvent(
                    new StorageEvent("storage", { key: "shogi:studyReadMode", newValue: value }),
                );
            });
        };
        fireEvent.click(readModeButton("読む"));
        writeElsewhere('"stop"');
        fireEvent.click(readModeButton("パス"));
        writeElsewhere('"read"');
        await act(async () => {
            answerLegalMoves(["3c3d", "pass"]);
        });
        expect(onOps).not.toHaveBeenCalled();
        expect(isSelected(readModeButton("読む"))).toBe(true);
    });

    it("全体の解析を始められずに戻すとき、知らせの届いていない別のタブの選択を書き戻さない", async () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy();
        const analysis = createAnalysis({
            mode: "deep",
            live: {
                nodeId: doc.tree.rootId,
                depth: 18,
                startedAt: null,
                preview: null,
            },
            startFull: vi.fn(async (options?: StudyFullStartOptions) => {
                options?.onCommit?.();
                await new Promise((resolve) => setTimeout(resolve, 0));
                // 別のタブが「詰み」を選んだ（storage の知らせは、まだこのタブに届いていない）。
                localStorage.setItem("shogi:studyReadMode", '"mate"');
                options?.onNotStarted?.();
            }),
        });
        render(<Harness initialDoc={doc} analysis={analysis} mate={createMate()} />);
        confirmFullAnalysis();
        await waitFor(() => expect(analysis.startFull).toHaveBeenCalled());
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 10));
        });
        expect(localStorage.getItem("shogi:studyReadMode")).toBe('"mate"');
        expect(isSelected(readModeButton("読む"))).toBe(false);
    });

    it("別のタブで「読む」から「停止」に戻した知らせが続けて届いても、確かめ中のパスを取りやめる", async () => {
        localStorage.setItem("shogi:studyPassEnabled", "true");
        localStorage.setItem("shogi:studyReadMode", '"stop"');
        const { doc } = createTestStudy();
        const onOps = vi.fn();
        let answerLegalMoves = (_moves: string[]): void => {};
        render(
            <Harness
                initialDoc={doc}
                onOps={onOps}
                fetchLegalMoves={() =>
                    new Promise<string[]>((resolve) => {
                        answerLegalMoves = resolve;
                    })
                }
            />,
        );
        fireEvent.click(readModeButton("パス"));
        // 別のタブが「読む」→「停止」と選び、2 つの知らせが続けて届いた（保存値はもう「停止」）。
        localStorage.setItem("shogi:studyReadMode", '"stop"');
        // 2 つの知らせが 1 回の描画にまとめて映っても（最後の値は元と同じ「停止」）、取りこぼさない。
        act(() => {
            for (const value of ['"read"', '"stop"']) {
                window.dispatchEvent(
                    new StorageEvent("storage", { key: "shogi:studyReadMode", newValue: value }),
                );
            }
        });
        await act(async () => {
            answerLegalMoves(["3c3d", "pass"]);
        });
        expect(onOps).not.toHaveBeenCalled();
        expect(localStorage.getItem("shogi:studyReadMode")).toBe('"stop"');
    });

    it("全体を解析を押す前に別のタブが選んだ「詰み」を、知らせが届く前でも「停止」で上書きしない", async () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy();
        const analysis = createAnalysis({
            startFull: vi.fn(async (options?: StudyFullStartOptions) => {
                options?.onCommit?.();
                await new Promise((resolve) => setTimeout(resolve, 0));
                options?.onNotStarted?.();
            }),
        });
        render(<Harness initialDoc={doc} analysis={analysis} mate={createMate()} />);
        localStorage.setItem("shogi:studyReadMode", '"mate"');
        confirmFullAnalysis();
        await waitFor(() => expect(analysis.startFull).toHaveBeenCalled());
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 10));
        });
        expect(localStorage.getItem("shogi:studyReadMode")).toBe('"mate"');
    });

    it("パスの保存を待つ間に利用者が局面を移ったら、保存できても読み方を変えない", async () => {
        localStorage.setItem("shogi:studyPassEnabled", "true");
        localStorage.setItem("shogi:studyReadMode", '"stop"');
        const { doc } = createTestStudy();
        const analysis = createAnalysis();
        let accept = (_saved: boolean): void => {};
        let applyToDoc = (_ops: StudyOp[]): void => {};
        render(
            <Harness
                initialDoc={doc}
                analysis={analysis}
                fetchLegalMoves={async () => ["7g7f", "pass"]}
                onExternal={(apply) => {
                    applyToDoc = apply;
                }}
                // 文書には足し、保存層の受け付けは待たせる。
                interceptOps={(ops) => {
                    if (!ops.some((op) => op.type === "addMoves" && op.moves.includes("pass"))) {
                        return undefined;
                    }
                    applyToDoc(ops);
                    return new Promise<boolean>((resolve) => {
                        accept = resolve;
                    });
                }}
            />,
        );
        fireEvent.click(readModeButton("パス"));
        await waitFor(() => expect(currentMove()).toContain("パス"));
        fireEvent.click(screen.getByRole("button", { name: "1 手戻る（←）" }));
        await act(async () => {
            accept(true);
        });
        expect(analysis.startDeep).not.toHaveBeenCalled();
        expect(isSelected(readModeButton("停止"))).toBe(true);
    });

    it("保存層がパスを受け付けなかったら、読み方を変えない", async () => {
        localStorage.setItem("shogi:studyPassEnabled", "true");
        localStorage.setItem("shogi:studyReadMode", '"stop"');
        const { doc, ids } = createTestStudy();
        const analysis = createAnalysis();
        render(
            <Harness
                initialDoc={doc}
                analysis={analysis}
                fetchLegalMoves={async () => ["7g7f", "pass"]}
                interceptOps={(ops) =>
                    ops.some((op) => op.type === "addMoves" && op.moves.includes("pass"))
                        ? Promise.resolve(false)
                        : undefined
                }
            />,
        );
        fireEvent.click(readModeButton("パス"));
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(analysis.startDeep).not.toHaveBeenCalledWith(studyChildNodeId(ids[0], "pass"));
        expect(isSelected(readModeButton("停止"))).toBe(true);
    });

    it("別のタブで「詰み」から「停止」にしたら、このタブの詰み探索も止める", async () => {
        localStorage.setItem("shogi:studyReadMode", '"mate"');
        const { doc } = createTestStudy();
        const mate = createMate();
        const view = render(<Harness initialDoc={doc} mate={mate} />);
        await waitFor(() => expect(mate.start).toHaveBeenCalledTimes(1));
        const running = { ...mate, runningNodeId: doc.tree.rootId, runningKind: "mate" as const };
        view.rerender(<Harness initialDoc={doc} mate={running} />);
        act(() => {
            localStorage.setItem("shogi:studyReadMode", '"stop"');
            window.dispatchEvent(
                new StorageEvent("storage", { key: "shogi:studyReadMode", newValue: '"stop"' }),
            );
        });
        expect(isSelected(readModeButton("停止"))).toBe(true);
        await waitFor(() => expect(mate.stop).toHaveBeenCalled());
    });

    it("「読む」の間に最短手順を求めても読み方は変えず、読みを止めて求め、求めている間は読み直さない", async () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy();
        const analysis = createAnalysis({
            mode: "deep",
            live: {
                nodeId: doc.tree.rootId,
                depth: 18,
                startedAt: null,
                preview: null,
            },
        });
        const mate = createMate({
            results: new Map<string, StudyMateState>([
                [
                    doc.tree.rootId,
                    {
                        status: "done",
                        mate: { kind: "mate", pv: ["7g7f"] },
                        mateMs: 500,
                        threat: null,
                        threatMs: null,
                    },
                ],
            ]),
        });
        const view = render(<Harness initialDoc={doc} analysis={analysis} mate={mate} />);
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        fireEvent.click(screen.getByRole("button", { name: "最短手順を求める" }));
        // 読みが止まり、この局面の最短手順を求めている。
        const stopped = {
            ...analysis,
            mode: null,
            live: null,
            continuableDeepNodeId: doc.tree.rootId,
        };
        const shortest = {
            ...mate,
            runningNodeId: doc.tree.rootId,
            runningKind: "shortest" as const,
        };
        view.rerender(<Harness initialDoc={doc} analysis={stopped} mate={shortest} />);
        await waitFor(() => expect(mate.startShortest).toHaveBeenCalled());
        expect(analysis.cancel).toHaveBeenCalled();
        expect(isSelected(readModeButton("読む"))).toBe(true);
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(analysis.continueDeep).not.toHaveBeenCalled();
        expect(analysis.startDeep).not.toHaveBeenCalled();
        // 求め終えたら、続きを読む。
        view.rerender(<Harness initialDoc={doc} analysis={stopped} mate={mate} />);
        await waitFor(() => expect(analysis.continueDeep).toHaveBeenCalled());
    });

    it("最短手順を求めている間に候補手の数を変えたら、求め終えてから新しい数で読み直す", async () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy();
        const nodeId = doc.tree.rootId;
        const start = vi.fn();
        const reading = createAnalysis({
            mode: "deep",
            live: { nodeId, depth: 12, startedAt: null, preview: null },
        });
        const renderReading = (analysis: StudyAnalysisController, mate?: StudyMateController) => (
            <Harness initialDoc={doc} analysis={analysis} mate={mate} />
        );
        const { rerender } = render(renderReading(reading));
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        const paused = { ...reading, mode: null, live: null };
        const shortest = createMate({ runningNodeId: nodeId, runningKind: "shortest" });
        rerender(renderReading({ ...paused, continuableDeepNodeId: nodeId }, shortest));
        const settings = { ...paused.form.settings, deepMultiPv: 5 };
        const changed = {
            ...paused,
            form: { ...paused.form, settings },
            startDeep: async (id: string) => start(id, settings.deepMultiPv),
        };
        rerender(renderReading(changed, shortest));
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(reading.startDeep).not.toHaveBeenCalled();
        expect(start).not.toHaveBeenCalled();
        rerender(renderReading(changed));
        await waitFor(() => expect(start).toHaveBeenCalledWith(nodeId, 5));
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(start).toHaveBeenCalledTimes(1);
        expect(reading.continueDeep).not.toHaveBeenCalled();
        expect(screen.queryByText("この局面は読み終えました。局面を移ると読みます")).toBeNull();
    });

    it("最短手順を求めても、読み方は「詰み」にしない", async () => {
        const { doc } = createTestStudy();
        const mate = createMate({
            results: new Map<string, StudyMateState>([
                [
                    doc.tree.rootId,
                    {
                        status: "done",
                        mate: { kind: "mate", pv: ["7g7f"] },
                        mateMs: 500,
                        threat: null,
                        threatMs: null,
                    },
                ],
            ]),
        });
        render(<Harness initialDoc={doc} mate={mate} />);
        fireEvent.click(screen.getByRole("button", { name: "最短手順を求める" }));
        await waitFor(() => expect(mate.startShortest).toHaveBeenCalled());
        expect(isSelected(readModeButton("停止"))).toBe(true);
    });

    it("「パス」を確認を待つ間に押し直しても、パスの局面を読む", async () => {
        localStorage.setItem("shogi:studyPassEnabled", "true");
        const { doc, ids } = createTestStudy();
        const analysis = createAnalysis();
        let answerLegalMoves = (_moves: string[]): void => {};
        render(
            <Harness
                initialDoc={doc}
                analysis={analysis}
                fetchLegalMoves={() =>
                    new Promise<string[]>((resolve) => {
                        answerLegalMoves = resolve;
                    })
                }
            />,
        );

        fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));
        fireEvent.click(readModeButton("パス"));
        fireEvent.click(readModeButton("パス"));
        await act(async () => {
            answerLegalMoves(["3c3d", "pass"]);
        });
        await waitFor(() =>
            expect(analysis.startDeep).toHaveBeenCalledWith(studyChildNodeId(ids[1], "pass")),
        );
    });

    it("深く解析している間は、読んだ時間と、読んでいる途中の候補を出す", () => {
        const { doc, ids } = createTestStudy();
        const analysis = createAnalysis({
            mode: "deep",
            live: {
                nodeId: ids[0],
                depth: 12,
                startedAt: Date.now() - 10_000,
                preview: {
                    runId: "preview",
                    completion: "aborted",
                    depth: 12,
                    nodes: 4_820_000,
                    timeMs: 12_400,
                    execution: { threads: null, hashMb: null, parallelWorkers: null },
                    candidates: [
                        { rank: 1, score: cp(40), depth: 12, seldepth: null, pv: ["7g7f"] },
                    ],
                },
            },
        });
        render(<Harness initialDoc={doc} analysis={analysis} />);

        const panel = screen.getByRole("region", { name: "候補手" });
        expect(panel.textContent).toMatch(
            /今の読み深さ 13 を読んでいます1\d 秒・482 万局面・毎秒 39 万局面/,
        );
        expect(panel.textContent).toContain("7六歩");
    });

    it("読みの見出しは深さと進み具合の 2 行にする", () => {
        const { doc, ids } = createTestStudy();
        const analysis = createAnalysis({
            mode: "deep",
            live: {
                nodeId: ids[0],
                depth: 12,
                startedAt: Date.now() - 10_000,
                preview: null,
                layer: {
                    layerId: "layer",
                    spec: { ...TEST_LAYER_SPEC, multiPv: 3 },
                    display: { label: "RAMU" },
                },
                status: {
                    elapsedBeforeMs: 0,
                    engineTime: null,
                    nodes: 12_000_000,
                    nps: 1_200_000,
                    depth: 13,
                },
            },
        });
        render(<Harness initialDoc={doc} analysis={analysis} />);
        const panel = screen.getByRole("region", { name: "候補手" });
        const heading = within(panel).getByRole("region", { name: "今の読み" });
        const lines = within(heading).getAllByRole("paragraph");
        expect(lines.map((line) => line.textContent)).toEqual([
            expect.stringContaining("深さ 13 を読んでいます"),
            expect.stringContaining("1200 万局面・毎秒 120 万局面"),
        ]);
    });

    it("別の局面を深く解析している間は、どの局面かと読んだ時間を伝え、その局面へ戻れる", () => {
        const { doc, ids } = createTestStudy([cp(20)]);
        const analysis = createAnalysis({
            mode: "deep",
            live: {
                nodeId: ids[3],
                depth: 12,
                startedAt: Date.now() - 10_000,
                preview: null,
                layer: createStudyLayerRef(
                    {
                        ...TEST_LAYER_SPEC,
                        engine: { kind: "external", name: "外部", version: "other" },
                    },
                    { label: "外部" },
                ),
            },
        });
        render(<Harness initialDoc={doc} analysis={analysis} />);
        const panel = screen.getByRole("region", { name: "候補手" });
        expect(panel.textContent).toMatch(/3手目を読んでいます・1\d 秒/);
        // 毎秒変わる時間は、読み上げの領域（aria-live）の外に置く。
        const liveRegion = within(panel).getByText(/3手目/).closest("[aria-live]");
        expect(liveRegion?.textContent).not.toMatch(/・1\d 秒/);
        fireEvent.click(within(panel).getByRole("button", { name: "その局面へ" }));
        expect(currentMove()).toContain("☗2六歩(27)");
        expect(panel.textContent).not.toContain("3手目を読んでいます");
    });

    it("次の段の本が揃う前は前の段の行を薄く「（前の段）」と出し、停止にしたら止めた時点の行を残す", () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy();
        const analysis = createAnalysis({
            mode: "deep",
            live: {
                nodeId: doc.tree.rootId,
                depth: 45,
                startedAt: Date.now() - 83_000,
                preview: {
                    runId: "preview",
                    completion: "aborted",
                    depth: 45,
                    nodes: 420_000_000,
                    timeMs: 83_000,
                    execution: { threads: null, hashMb: null, parallelWorkers: null },
                    candidates: [
                        { rank: 1, score: cp(52), depth: 45, seldepth: null, pv: ["2g2f"] },
                        { rank: 2, score: cp(45), depth: 44, seldepth: null, pv: ["7g7f"] },
                    ],
                },
            },
        });
        const { rerender } = render(<Harness initialDoc={doc} analysis={analysis} />);
        const panel = screen.getByRole("region", { name: "候補手" });
        expect(panel.textContent).toContain("深さ 45 を読んでいます");
        expect(panel.textContent).toContain("深さ 45");
        expect(panel.textContent).toContain("深さ 44（前の段）");

        fireEvent.click(readModeButton("停止"));
        rerender(<Harness initialDoc={doc} analysis={{ ...analysis, mode: null, live: null }} />);
        expect(panel.textContent).toContain("深さ 45 の途中で止めました");
        expect(panel.textContent).toContain("4.2 億局面");
        expect(panel.textContent).toContain("深さ 44（前の段）");
    });

    it("別の局面の深く解析が終わったら、行を消さずに知らせに替え、局面を移ると消す", () => {
        const { doc, ids } = createTestStudy();
        const live = {
            nodeId: ids[3],
            depth: 12,
            startedAt: Date.now(),
            preview: null,
        };
        const view = render(
            <Harness initialDoc={doc} analysis={createAnalysis({ mode: "deep", live })} />,
        );
        const panel = screen.getByRole("region", { name: "候補手" });
        expect(panel.textContent).toContain("3手目を読んでいます");

        view.rerender(<Harness initialDoc={doc} analysis={createAnalysis()} />);
        expect(panel.textContent).toContain("3手目を読み終えました");

        fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));
        expect(panel.textContent).not.toContain("読み終えました");
    });

    it("別の局面の最短手順が終わったら、最短手順の探索が終わったと知らせる", () => {
        const { doc, ids } = createTestStudy();
        const running = createMate({
            runningNodeId: ids[3],
            runningKind: "shortest",
            shortestResults: new Map([
                [ids[3], { status: "running", nodes: 10, elapsedMs: 4_200, line: null }],
            ]),
        });
        const view = render(<Harness initialDoc={doc} mate={running} />);
        const panel = screen.getByRole("region", { name: "候補手" });
        expect(panel.textContent).toContain("3手目：最短手順を求め中");
        view.rerender(<Harness initialDoc={doc} mate={createMate()} />);
        expect(panel.textContent).toContain("3手目の最短手順の探索が終わりました");
    });

    it("別の局面の深く解析を止めたときは、終わったと知らせない", () => {
        const { doc, ids } = createTestStudy();
        const analysis = createAnalysis({
            mode: "deep",
            live: {
                nodeId: ids[3],
                depth: 12,
                startedAt: Date.now(),
                preview: null,
            },
        });
        const view = render(<Harness initialDoc={doc} analysis={analysis} />);
        const panel = screen.getByRole("region", { name: "候補手" });
        fireEvent.click(within(panel).getByRole("button", { name: "止める" }));
        view.rerender(<Harness initialDoc={doc} analysis={createAnalysis()} />);
        expect(panel.textContent).not.toContain("読み終えました");
        expect(panel.textContent).not.toContain("を読んでいます");
    });

    it("自動で読む間に局面を移っても、前の局面の読みが止まるまで別の局面の行を出さない", () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy();
        // 止め終わるまでの間を模すため、cancel しても前の局面の読みが残る。
        const analysis = createAnalysis({
            mode: "deep",
            live: {
                nodeId: doc.tree.rootId,
                depth: 12,
                startedAt: Date.now(),
                preview: null,
            },
        });
        render(<Harness initialDoc={doc} analysis={analysis} />);
        fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));
        const panel = screen.getByRole("region", { name: "候補手" });
        expect(within(panel).queryByRole("button", { name: "その局面へ" })).toBeNull();
        expect(screen.queryByText(/開始局面を読んでいます/)).toBeNull();
        // 見ている局面を読んでいることにし、前の局面の深さは出さない。
        expect(screen.getByText("開いている局面を読み続けます。1手目を読んでいます")).toBeTruthy();
    });

    it("自動で読む間に局面を移り、前の読みが止まる前に戻ったら、戻った局面を読み直す", async () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc, ids } = createTestStudy();
        const analysis = createAnalysis({
            mode: "deep",
            live: {
                nodeId: doc.tree.rootId,
                depth: 12,
                startedAt: Date.now(),
                preview: null,
            },
        });
        render(<Harness initialDoc={doc} analysis={analysis} />);
        // 付けてから 1 拍おいて、読んでいる局面を覚える。
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));
        await waitFor(() => expect(analysis.startDeep).toHaveBeenCalledWith(ids[1]));
        // 開始局面の読みはまだ止まっていない（live が残っている）うちに戻る。
        fireEvent.click(screen.getByRole("button", { name: "1 手戻る（←）" }));
        await waitFor(() => expect(analysis.startDeep).toHaveBeenLastCalledWith(doc.tree.rootId));
    });

    it("別の局面を深く解析している間に別のタブで自動で読むを入れても、終わったと知らせない", () => {
        const { doc, ids } = createTestStudy();
        const analysis = createAnalysis({
            mode: "deep",
            live: {
                nodeId: ids[3],
                depth: 12,
                startedAt: Date.now(),
                preview: null,
            },
        });
        render(<Harness initialDoc={doc} analysis={analysis} />);
        const panel = screen.getByRole("region", { name: "候補手" });
        expect(panel.textContent).toContain("3手目を読んでいます");
        act(() => {
            localStorage.setItem("shogi:studyReadMode", '"read"');
            window.dispatchEvent(
                new StorageEvent("storage", { key: "shogi:studyReadMode", newValue: '"read"' }),
            );
        });
        expect(panel.textContent).not.toContain("3手目を読んでいます");
        expect(panel.textContent).not.toContain("読み終えました");
    });

    it("この局面を深く解析している間は、別の局面の行を出さない（空きも置かない）", () => {
        const { doc } = createTestStudy();
        const analysis = createAnalysis({
            mode: "deep",
            live: {
                nodeId: doc.tree.rootId,
                depth: 12,
                startedAt: Date.now(),
                preview: null,
            },
        });
        render(<Harness initialDoc={doc} analysis={analysis} />);
        const panel = screen.getByRole("region", { name: "候補手" });
        expect(within(panel).queryByRole("button", { name: "その局面へ" })).toBeNull();
        expect(panel.querySelector('[aria-hidden="true"].h-7')).toBeNull();
    });

    it("悪手を指した直後も、盤面に対応する局面の候補手だけを表示する", () => {
        const { doc, ids } = createTestStudy([cp(30), cp(40), cp(20), cp(-900), cp(-880)]);
        const withBest = applyStudyOps(doc, [
            putScoreOp(ids[2], cp(25), { depth: 18, pv: ["6g6f", "8c8d"] }),
            putScoreOp(ids[3], cp(-900), { depth: 18, pv: ["8c8d"] }),
        ]);
        render(<Harness initialDoc={withBest} />);

        selectMove("☗2六歩(27)");

        expect(within(moveList()).getByRole("img", { name: "悪手" })).toBeTruthy();
        const candidates = within(screen.getByRole("region", { name: "候補手" }));
        expect(candidates.getByText("☖8四歩(83)")).toBeTruthy();
        expect(candidates.queryByText("☗6六歩(67)")).toBeNull();

        fireEvent.click(screen.getByRole("button", { name: "1 手戻る（←）" }));

        expect(candidates.getByText("☗6六歩(67)")).toBeTruthy();
        fireEvent.click(
            candidates.getByRole("button", { name: "候補 1 の読み筋を変化として追加" }),
        );
        expect(currentMove()).toContain("☗6六歩(67)");
    });

    describe("同じ AI で設定の違う解析結果が 2 つあるとき", () => {
        // 表示中の設定（0.5 秒・候補 2）と、同じ AI で時間の長い設定（1 秒・候補 1）。
        const FAST_SPEC = buildStudyLayerSpec({
            engine: { kind: "wasm", name: "rshogi", version: "0.8.1" },
            appVersion: "0.0.0",
            nnue: { sha256: "a".repeat(64), fvScale: 24 },
            limits: { timeMs: 500, depth: 15 },
            multiPv: 2,
        });
        const FAST_ID = studyLayerId(FAST_SPEC);
        const candidate = (rank: number, score: StudyScore, pv: string[]) => ({
            rank,
            score,
            depth: 9,
            seldepth: null,
            pv,
        });
        /** 0.5 秒の設定の結果（候補 2 つ）を入れる操作。 */
        const putFast = (
            nodeId: string,
            first: [StudyScore, string[]],
            second: [StudyScore, string[]],
        ): StudyOp => ({
            type: "putAnalysis",
            layerId: FAST_ID,
            nodeId,
            result: {
                runId: "run-fast",
                completion: "completed",
                depth: 9,
                nodes: null,
                timeMs: null,
                execution: { threads: null, hashMb: null, parallelWorkers: null },
                candidates: [candidate(1, ...first), candidate(2, ...second)],
            },
        });
        /**
         * 1 秒の設定（候補 1）で全体を解析したあと、0.5 秒の設定（候補 2）で全体を解析した文書。
         * 2 つの設定で、各局面の最善手と評価値が違う。
         */
        const createTwoLayerStudy = () => {
            // 1 秒の設定: 3 手目の 1 手前の局面の最善は ☗5六歩、という結果。
            const { doc, ids } = createTestStudy([cp(30), cp(40), cp(20), cp(-900), cp(-880)]);
            const withSlowPv = applyStudyOps(doc, [
                putScoreOp(ids[1], cp(45), { depth: 20, pv: ["8c8d"] }),
                putScoreOp(ids[2], cp(-20), { depth: 20, pv: ["5g5f", "8c8d"] }),
                putScoreOp(ids[3], cp(-700), { depth: 20, pv: ["4c4d"] }),
            ]);
            // 0.5 秒の設定: 同じ局面の最善は ☗6六歩（次点 ☗4六歩）。
            const twoLayers = applyStudyOps(withSlowPv, [
                { type: "ensureLayer", spec: FAST_SPEC, display: { label: "RAMU・0.5 秒" } },
                putFast(ids[0], [cp(35), ["7g7f"]], [cp(10), ["2g2f"]]),
                putFast(ids[1], [cp(50), ["3c3d"]], [cp(60), ["8c8d"]]),
                putFast(ids[2], [cp(240), ["6g6f", "8c8d"]], [cp(120), ["4g4f"]]),
                putFast(ids[3], [cp(-800), ["8c8d"]], [cp(-600), ["4c4d"]]),
                putFast(ids[4], [cp(-810), ["2f2e"]], [cp(-900), ["6g6f"]]),
            ]);
            return { doc: twoLayers, ids };
        };

        it("同じ AI の最も深い結果だけを候補手の一覧に出す", () => {
            const { doc } = createTwoLayerStudy();
            render(<Harness initialDoc={doc} />);
            fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));
            fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));

            const candidates = screen.getByRole("region", { name: "候補手" });
            // 一覧は 1 秒の設定（より深い結果）の候補手。開閉や表示の切り替えは出さない。
            expect(candidates.textContent).toContain("RAMU・全体の解析（深さ 20）");
            expect(within(candidates).getByText("☗5六歩(57)")).toBeTruthy();
            expect(within(candidates).queryByText("☗4六歩(47)")).toBeNull();
            expect(
                within(candidates).queryByRole("button", {
                    name: /閉じる|読み筋を見る|切り替える/,
                }),
            ).toBeNull();
            expect(candidates.textContent).not.toContain("☗6六歩(67)");
        });
    });

    it("同じ AI のより長い時間の結果でも、浅い局面では候補手に採用しない", () => {
        const { doc, ids } = createTestStudy([cp(30), cp(40), cp(20), null, null]);
        const LONGER_SPEC = buildStudyLayerSpec({
            engine: { kind: "wasm", name: "rshogi", version: "0.8.1" },
            appVersion: "0.0.0",
            nnue: { sha256: "a".repeat(64), fvScale: 24 },
            limits: { timeMs: 10_000, depth: 64 },
            multiPv: 1,
        });
        const longerId = studyLayerId(LONGER_SPEC);
        const withLonger = applyStudyOps(doc, [
            { type: "ensureLayer", spec: LONGER_SPEC, display: { label: "RAMU・10 秒" } },
            putScoreOp(ids[0], cp(35), { layerId: longerId, depth: 14, pv: ["2g2f"] }),
            putScoreOp(ids[1], cp(45), { layerId: longerId, depth: 16, pv: ["8c8d"] }),
        ]);
        render(<Harness initialDoc={withLonger} />);
        const candidates = screen.getByRole("region", { name: "候補手" });

        // 一覧の名前はどちらも AI の名前だけなので、評価値と深さで見分ける。
        expect(candidates.textContent).toContain("+30");
        expect(candidates.textContent).not.toContain("+35");
        fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));
        expect(candidates.textContent).toContain("RAMU・全体の解析（深さ 16）");
        expect(candidates.textContent).toContain("+45");
    });

    describe("見ている局面が文書から消えたとき", () => {
        /** 本譜の 2 手目から枝分かれする変化（3 手）を持つ文書。 */
        const createBranched = () => {
            const { doc, ids } = createTestStudy();
            const head = studyChildNodeId(ids[2], "6g6f");
            const second = studyChildNodeId(head, "8c8d");
            const third = studyChildNodeId(second, "6f6e");
            const branched = applyStudyOps(doc, [
                { type: "addMoves", parentId: ids[2], moves: ["6g6f", "8c8d", "6f6e"] },
            ]);
            return { doc: branched, ids, head, third };
        };

        it("別の画面が変化を削除したら、残っている最も近い祖先（分岐点）へ移り、知らせる", () => {
            const { doc, head } = createBranched();
            let external: (ops: StudyOp[]) => void = () => {};
            render(
                <Harness
                    initialDoc={doc}
                    onExternal={(apply) => {
                        external = apply;
                    }}
                />,
            );
            // 本譜の最後（4 手目）を見てから、変化の最初の手へ直接移る（直前に見ていたのは本譜の最後）。
            fireEvent.click(screen.getByRole("button", { name: "最後の局面へ" }));
            expect(currentMove()).toContain("☖8四歩(83)");
            fireEvent.click(
                within(moveList()).getAllByRole("button", { name: /変化.*☗6六歩\(67\)/ })[0],
            );
            expect(currentMove()).toContain("☗6六歩(67)");

            // 別の画面が、見ている変化を削除した。
            act(() => external([{ type: "deleteSubtree", nodeId: head }]));

            // 分岐点（本譜の 2 手目）に移る。直前に見ていた本譜の最後（4 手目）へは飛ばない。
            expect(currentMove()).toContain("☖3四歩(33)");
            expect(screen.getByText("2 / 4")).toBeTruthy();
            expect(screen.getByText(/見ていた変化は別の画面で削除されました/)).toBeTruthy();
        });

        it("この画面で足して保存層に拒否された手は、「別の画面で削除された」とは知らせない", async () => {
            const { doc } = createTestStudy();
            const pending: Array<(saved: boolean) => void> = [];
            let external: (ops: StudyOp[]) => void = () => {};
            render(
                <Harness
                    initialDoc={doc}
                    fetchLegalMoves={async () => ["7g7f", "5g5f"]}
                    onExternal={(apply) => {
                        external = apply;
                    }}
                    interceptOps={(ops) => {
                        if (!ops.some((op) => op.type === "addMoves")) return undefined;
                        // 画面には先に反映し、保存の結果はあとで返す（ページと同じ）。
                        external(ops);
                        return new Promise<boolean>((resolve) => pending.push(resolve));
                    }}
                />,
            );
            // 開始局面で、本譜とは別の手（☗5六歩）を指す。
            fireEvent.click(screen.getByRole("button", { name: /^5g 先手の歩/ }));
            await act(async () => {
                fireEvent.click(screen.getByRole("button", { name: /^5f 空マス/ }));
            });
            await waitFor(() => expect(pending).toHaveLength(1));
            expect(currentMove()).toContain("☗5六歩(57)");
            const added = studyChildNodeId(doc.tree.rootId, "5g5f");

            // 保存層が拒否し、画面に先に反映していた手が取り消された。
            await act(async () => {
                external([{ type: "deleteSubtree", nodeId: added }]);
                pending[0](false);
            });

            expect(screen.getByText("0 / 4")).toBeTruthy();
            expect(screen.queryByText(/別の画面で削除されました/)).toBeNull();
        });
    });

    it("解析エンジンが 1 つだけなら選ぶ欄を出さない。複数あれば選べて、外部エンジンでは「使う AI」を出さない", () => {
        const single = render(<Harness initialDoc={createTestStudy().doc} />);
        fireEvent.click(screen.getByRole("button", { name: /^解析の設定/ }));
        expect(screen.queryByRole("combobox", { name: "解析エンジン" })).toBeNull();
        expect(screen.getByRole("combobox", { name: "使う AI" })).toBeTruthy();
        single.unmount();

        const engines = [
            { id: "native", label: "内蔵エンジン", kind: "internal" as const },
            { id: "ext-1", label: "MyEngine", kind: "external" as const },
        ];
        const base = createAnalysis();
        const analysis = createAnalysis({ form: { ...base.form, engines, engineId: "native" } });
        const multi = render(<Harness initialDoc={createTestStudy().doc} analysis={analysis} />);
        fireEvent.click(screen.getByRole("button", { name: /^解析の設定/ }));
        fireEvent.change(screen.getByRole("combobox", { name: "解析エンジン" }), {
            target: { value: "ext-1" },
        });
        expect(analysis.form.onEngineIdChange).toHaveBeenCalledWith("ext-1");
        multi.unmount();

        const externalSelected = createAnalysis({
            form: { ...base.form, engines, engineId: "ext-1" },
        });
        render(<Harness initialDoc={createTestStudy().doc} analysis={externalSelected} />);
        fireEvent.click(screen.getByRole("button", { name: /^解析の設定/ }));
        expect(screen.queryByRole("combobox", { name: "使う AI" })).toBeNull();
    });

    it("解析の設定は、使う AI・全体の解析の時間・候補手の数・スレッド数だけを出す", () => {
        const analysis = createAnalysis();
        render(<Harness initialDoc={createTestStudy().doc} analysis={analysis} />);
        fireEvent.click(screen.getByRole("button", { name: /^解析の設定/ }));
        const dialog = screen.getByRole("dialog", { name: "解析の設定" });
        for (const name of ["使う AI", "全体の解析の時間（1 手）", "候補手の数", "スレッド数"]) {
            expect(within(dialog).getByRole("group", { name })).toBeTruthy();
        }
        expect(within(dialog).getAllByRole("group")).toHaveLength(4);
        expect(within(dialog).queryByRole("button", { name: /全体を解析/ })).toBeNull();

        const pv = within(dialog).getByRole("group", { name: "候補手の数" });
        expect(within(pv).getByRole("button", { name: "3" }).getAttribute("aria-pressed")).toBe(
            "true",
        );
        fireEvent.click(within(pv).getByRole("button", { name: "5" }));
        expect(analysis.form.onSettingsChange).toHaveBeenLastCalledWith(
            expect.objectContaining({ deepMultiPv: 5 }),
        );

        const threads = within(dialog).getByRole("combobox", { name: "スレッド数" });
        expect((threads as HTMLSelectElement).value).toBe("0");
        expect(within(threads).getByRole("option", { name: /^自動（\d+）$/ })).toBeTruthy();
        fireEvent.change(threads, { target: { value: "4" } });
        expect(analysis.form.onSettingsChange).toHaveBeenLastCalledWith(
            expect.objectContaining({ studyThreads: 4 }),
        );
    });

    it("1 スレッドしか使えないエンジンでは、スレッド数を出さない", () => {
        const base = createAnalysis();
        const analysis = createAnalysis({ form: { ...base.form, maxThreads: 1 } });
        render(<Harness initialDoc={createTestStudy().doc} analysis={analysis} />);
        fireEvent.click(screen.getByRole("button", { name: /^解析の設定/ }));
        expect(
            within(screen.getByRole("dialog", { name: "解析の設定" })).queryByRole("group", {
                name: "スレッド数",
            }),
        ).toBeNull();
    });

    it("閲覧のみのノートでも、「読む」の結果を同じ AI の全体の解析と合わせて表示する", () => {
        const { doc: withRead, readLayerId } = createTwoLayerTestStudy();
        const view = render(<Harness initialDoc={withRead} readOnly />);
        expect(screen.queryByRole("combobox", { name: "表示する解析" })).toBeNull();
        expect(within(graphRegion()).getByText("解析（RAMU）")).toBeTruthy();
        view.unmount();

        // 「読む」の結果しか無いノートでは、それを表示する。
        render(
            <Harness
                initialDoc={{
                    ...withRead,
                    layers: withRead.layers.filter((layer) => layer.id === readLayerId),
                }}
                readOnly
            />,
        );
        expect(screen.queryByRole("combobox", { name: "表示する解析" })).toBeNull();
        expect(screen.getByRole("region", { name: "候補手" }).textContent).toContain("+40");
    });

    it("確認で変えた時間は開始時だけ保存し、やめると元の時間で数え直す", () => {
        const { doc } = createTestStudy([cp(0), cp(10)]);
        const analysis = createAnalysis();
        analysis.form.settings = { ...analysis.form.settings, batchAnalysisTimeMs: 1000 };
        render(<Harness initialDoc={doc} analysis={analysis} />);
        let dialog = within(openFullAnalysisDialog());
        expect(dialog.getByRole("button", { name: "3 局面を解析する" })).toBeTruthy();
        fireEvent.click(dialog.getByRole("button", { name: "3秒" }));
        expect(dialog.getByRole("button", { name: "5 局面を解析する" })).toBeTruthy();
        fireEvent.click(dialog.getByRole("button", { name: "やめる" }));
        expect(analysis.form.onSettingsChange).not.toHaveBeenCalled();
        dialog = within(openFullAnalysisDialog());
        expect(dialog.getByRole("button", { name: "3 局面を解析する" })).toBeTruthy();
        fireEvent.click(dialog.getByRole("button", { name: "3秒" }));
        fireEvent.click(dialog.getByRole("button", { name: "5 局面を解析する" }));
        expect(analysis.startFull).toHaveBeenCalledWith(
            expect.objectContaining({
                draft: expect.objectContaining({
                    settings: expect.objectContaining({ batchAnalysisTimeMs: 3000 }),
                }),
            }),
        );
        expect(analysis.startFull).toHaveBeenCalledOnce();
    });

    it("確認で使う AI を変えても Esc で閉じれば元の AI で数え直す", () => {
        const { doc } = createTestStudy([cp(0), cp(10)]);
        const analysis = createAnalysis();
        render(<Harness initialDoc={doc} analysis={analysis} />);
        const dialog = openFullAnalysisDialog();
        fireEvent.change(within(dialog).getByRole("combobox", { name: "使う AI" }), {
            target: { value: "material" },
        });
        expect(within(dialog).getByRole("button", { name: "5 局面を解析する" })).toBeTruthy();
        fireEvent.keyDown(dialog, { key: "Escape" });
        expect(analysis.form.onNnueSelectionChange).not.toHaveBeenCalled();
        expect(
            within(openFullAnalysisDialog()).getByRole("button", { name: "3 局面を解析する" }),
        ).toBeTruthy();
    });

    it("確認を開いたまま閲覧のみに変わったら確認を閉じ、編集できるように戻っても開き直さない", () => {
        const { doc } = createTestStudy([cp(0), cp(10), cp(20), null, null]);
        const analysis = createAnalysis();
        const { rerender } = render(<Harness initialDoc={doc} analysis={analysis} />);
        openFullAnalysisDialog();
        rerender(<Harness initialDoc={doc} analysis={analysis} readOnly />);
        expect(screen.queryByRole("dialog")).toBeNull();
        rerender(<Harness initialDoc={doc} analysis={analysis} />);
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("未取得の AI はカタログのハッシュが判明したときだけ件数を示す", () => {
        const { doc } = createTestStudy([cp(20), cp(30)]);
        const analysis = createAnalysis();
        analysis.form.nnueList = [];
        const view = render(<Harness initialDoc={doc} analysis={analysis} />);
        const dialog = within(openFullAnalysisDialog());
        expect(dialog.getByRole("note").textContent).toContain("AI の準備");
        expect(
            (dialog.getByRole("button", { name: "局面を数えています" }) as HTMLButtonElement)
                .disabled,
        ).toBe(true);
        const form = {
            ...analysis.form,
            presets: [
                {
                    presetKey: "ramu",
                    displayName: "RAMU",
                    description: "",
                    url: "ramu.nnue",
                    size: 1,
                    sha256: "a".repeat(64),
                    license: "",
                    releasedAt: "",
                    recommendedFvScale: 24,
                },
            ],
        };
        view.rerender(<Harness initialDoc={doc} analysis={{ ...analysis, form }} />);
        expect(
            (dialog.getByRole("button", { name: "3 局面を解析する" }) as HTMLButtonElement)
                .disabled,
        ).toBe(false);
    });

    it("8 層あるノートでは既存の設定だけ開始でき、新しい設定は保存しない", () => {
        const base = createTestStudy([cp(20)]).doc;
        const doc = applyStudyOps(
            base,
            Array.from({ length: 7 }, (_, index) => ({
                type: "ensureLayer" as const,
                spec: {
                    ...TEST_LAYER_SPEC,
                    limits: { ...TEST_LAYER_SPEC.limits, timeMs: 100 + index },
                },
                display: { label: "RAMU" },
            })),
        );
        const analysis = createAnalysis();
        analysis.form.settings = {
            ...analysis.form.settings,
            batchAnalysisTimeMs: 1000,
            batchAnalysisDepth: 15,
        };
        render(<Harness initialDoc={doc} analysis={analysis} />);
        const dialog = within(openFullAnalysisDialog());
        expect(
            (dialog.getByRole("button", { name: "4 局面を解析する" }) as HTMLButtonElement)
                .disabled,
        ).toBe(false);
        fireEvent.click(dialog.getByRole("button", { name: "3秒" }));
        expect(dialog.getByRole("note").textContent).toBe(
            "解析の設定は 1 つのノートに 8 種類までです。",
        );
        const start = dialog.getByRole("button", { name: "5 局面を解析する" }) as HTMLButtonElement;
        expect(start.disabled).toBe(true);
        fireEvent.click(start);
        expect(analysis.form.onSettingsChange).not.toHaveBeenCalled();
        expect(analysis.startFull).not.toHaveBeenCalled();
    });

    it("確認中に詰み探索が始まれば下書きを保ち、終了後に開始できる", () => {
        const { doc } = createTestStudy([cp(20)]);
        const analysis = createAnalysis();
        const view = render(<Harness initialDoc={doc} analysis={analysis} />);
        const dialog = within(openFullAnalysisDialog());
        fireEvent.click(dialog.getByRole("button", { name: "3秒" }));
        view.rerender(
            <Harness
                initialDoc={doc}
                analysis={analysis}
                mate={createMate({ runningNodeId: doc.tree.rootId })}
            />,
        );
        const start = dialog.getByRole("button", { name: "5 局面を解析する" }) as HTMLButtonElement;
        expect(start.disabled).toBe(true);
        fireEvent.click(start);
        expect(analysis.form.onSettingsChange).not.toHaveBeenCalled();
        expect(analysis.startFull).not.toHaveBeenCalled();
        view.rerender(<Harness initialDoc={doc} analysis={analysis} />);
        fireEvent.click(dialog.getByRole("button", { name: "5 局面を解析する" }));
        expect(analysis.startFull).toHaveBeenCalledOnce();
    });

    it("長すぎて保存できないコメントを残して手を移ると、知らせて、その手に下書きと印を残す", () => {
        const { doc, ids } = createTestStudy();
        const onOps = vi.fn();
        const onDraft = vi.fn();
        render(<Harness initialDoc={doc} onOps={onOps} onCommentDraftChange={onDraft} />);
        const comment = () => commentTextbox() as HTMLTextAreaElement;
        const tooLong = "あ".repeat(2000);

        fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));
        fireEvent.change(comment(), { target: { value: tooLong } });
        fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));

        // 捨てずに知らせる。保存はしていない。
        expect(screen.getByText(/1手目のコメントは長すぎるため、保存されていません/)).toBeTruthy();
        expect(onOps).not.toHaveBeenCalled();
        expect(onDraft).toHaveBeenLastCalledWith(ids[1], {
            type: "set",
            text: tooLong,
            base: "",
        });
        expect(comment().value).toBe("");
        // 棋譜のその手に印が付く。
        expect(
            within(moveList()).getByRole("img", { name: "コメントが長すぎて保存されていません" }),
        ).toBeTruthy();

        // その手へ戻ると、入力が残っている。短くすると保存され、印が消える。
        fireEvent.click(screen.getByRole("button", { name: "1 手戻る（←）" }));
        expect(comment().value).toBe(tooLong);
        fireEvent.change(comment(), { target: { value: "短くした" } });
        fireEvent.blur(comment());
        expect(onOps).toHaveBeenCalledWith([
            { type: "setComment", nodeId: ids[1], value: "短くした" },
        ]);
        expect(
            within(moveList()).queryByRole("img", { name: "コメントが長すぎて保存されていません" }),
        ).toBeNull();
    });

    it("局面を移っても、ページ全体をスクロールさせない", () => {
        const scrollIntoView = vi.fn();
        Element.prototype.scrollIntoView = scrollIntoView;
        render(<Harness initialDoc={createTestStudy().doc} />);

        fireEvent.keyDown(document, { key: "ArrowRight" });
        fireEvent.keyDown(document, { key: "End" });

        expect(currentMove()).toContain("☖8四歩(83)");
        expect(scrollIntoView).not.toHaveBeenCalled();
    });

    it("変化の中の枝分かれは、どの枝も「変化」として個別に消せる（本譜とは呼ばない）", async () => {
        const { doc, ids } = createTestStudy();
        // 開始局面からの変化 ☗5六歩 の先で、☖3四歩 と ☖8四歩 に枝分かれする。
        const head = studyChildNodeId(ids[0], "5g5f");
        const first = studyChildNodeId(head, "3c3d");
        const second = studyChildNodeId(head, "8c8d");
        const nested = applyStudyOps(doc, [
            { type: "addMoves", parentId: ids[0], moves: ["5g5f", "3c3d", "2g2f"] },
            { type: "addMoves", parentId: head, moves: ["8c8d"] },
        ]);
        const onOps = vi.fn();
        render(<Harness initialDoc={nested} onOps={onOps} />);

        // 変化の中の 2 つ目の枝（☖8四歩）を見る。
        fireEvent.click(
            within(moveList()).getByRole("button", { name: /変化\s*☗5六歩\(57\)\s*3 手/ }),
        );
        fireEvent.keyDown(document, { key: "ArrowRight" });
        expect(currentMove()).toContain("☖3四歩(33)");
        // もう一方の枝は「変化」と表示され、消せる（「本譜」とは出ない）。
        const sibling = within(moveList()).getByRole("button", {
            name: /変化\s*☖8四歩\(83\)\s*1 手/,
        });
        expect(sibling.textContent).not.toContain("本譜");
        expect(
            within(moveList()).getByRole("button", { name: "変化 ☖8四歩(83) を削除" }),
        ).toBeTruthy();

        // ヘッダーのごみ箱は、いま見ている枝（直近の分岐点から先）だけを対象にする。
        fireEvent.click(within(moveList()).getByRole("button", { name: "いま見ている変化を削除" }));
        const dialog = await screen.findByRole("alertdialog");
        expect(dialog.textContent).toContain("2手目 ☖3四歩(33) から先の 2 手");
        fireEvent.click(within(dialog).getByRole("button", { name: "削除する" }));

        expect(onOps).toHaveBeenCalledWith([{ type: "deleteSubtree", nodeId: first }]);
        // 変化の残り（☗5六歩 → ☖8四歩）は消えない。
        await waitFor(() => expect(currentMove()).toContain("☗5六歩(57)"));
        fireEvent.keyDown(document, { key: "ArrowRight" });
        expect(currentMove()).toContain("☖8四歩(83)");
        expect(second).not.toBe(first);
    });

    it("上限などで手を足せないときの通知は、次の操作で消えずに残る", async () => {
        const { doc } = createTestStudy();
        render(
            <Harness initialDoc={doc} fetchLegalMoves={async () => ["7g7f", "5g5f"]} rejectOps />,
        );

        fireEvent.click(screen.getByRole("button", { name: /^5g 先手の歩/ }));
        await act(async () => {
            fireEvent.click(screen.getByRole("button", { name: /^5f 空マス/ }));
        });

        // 呼び出し側が拒否して文書を変えなかった → 元の局面に戻り、理由が出ている。
        await waitFor(() => expect(currentMove()).toContain("開始局面"));
        expect(screen.getByRole("alert").textContent).toContain("局面の数が上限に達しました");
        // 続けて別の操作をしても、通知は残る。
        fireEvent.keyDown(document, { key: "ArrowRight" });
        expect(screen.getByRole("alert").textContent).toContain("局面の数が上限に達しました");
    });

    it("打った分をすぐ消して保存済みに戻したら、途中の書きかけを残さない", () => {
        const { doc, ids } = createTestStudy();
        const onDraft = vi.fn();
        render(<Harness initialDoc={doc} onOps={vi.fn()} onCommentDraftChange={onDraft} />);
        const comment = () => commentTextbox();
        // 「けす」→「け」→「」（保存済みと同じ）と、自動保存の前に打って消す。
        fireEvent.change(comment(), { target: { value: "けす" } });
        fireEvent.change(comment(), { target: { value: "け" } });
        expect(onDraft).toHaveBeenLastCalledWith(ids[0], { type: "set", text: "け", base: "" });
        fireEvent.change(comment(), { target: { value: "" } });
        // 途中で置いた「け」は内容が違うので、内容に関わらず消す通知でないと残ってしまう。
        expect(onDraft).toHaveBeenLastCalledWith(ids[0], { type: "clear", savedText: null });
    });

    describe("ログインが切れて編集できないとき", () => {
        it("画面を残して操作を止め、ログインし直す案内を出す。書きかけのコメントは保存せずに残す", async () => {
            const { doc, ids } = createTestStudy();
            const onOps = vi.fn();
            const onLogin = vi.fn();
            const onDraft = vi.fn();
            const view = render(
                <Harness initialDoc={doc} onOps={onOps} onCommentDraftChange={onDraft} />,
            );
            const comment = () => commentTextbox();
            fireEvent.change(comment(), { target: { value: "書きかけ" } });
            expect(onDraft).toHaveBeenLastCalledWith(ids[0], {
                type: "set",
                text: "書きかけ",
                base: "",
            });

            // 自動保存の前にログインが切れた。
            view.rerender(
                <Harness
                    initialDoc={doc}
                    onOps={onOps}
                    onLogin={onLogin}
                    onCommentDraftChange={onDraft}
                    locked
                />,
            );
            fireEvent.blur(comment());
            await act(async () => {
                await new Promise((resolve) => setTimeout(resolve, 800));
            });

            expect(onOps).not.toHaveBeenCalled();
            expect((comment() as HTMLTextAreaElement).value).toBe("書きかけ");
            const alert = screen.getByRole("alert");
            expect(alert.textContent).toContain("ログインし直すと、続きから編集できます");
            fireEvent.click(within(alert).getByRole("button", { name: "ログインし直す" }));
            expect(onLogin).toHaveBeenCalledTimes(1);
            // 盤や棋譜は残っているが、操作できない。
            expect(moveList().closest("[inert]")).toBeTruthy();

            // 編集できるようになったら、残っていた入力を保存する。
            view.rerender(
                <Harness initialDoc={doc} onOps={onOps} onCommentDraftChange={onDraft} />,
            );
            await waitFor(
                () =>
                    expect(onOps).toHaveBeenCalledWith([
                        { type: "setComment", nodeId: ids[0], value: "書きかけ" },
                    ]),
                { timeout: 2000 },
            );
            await waitFor(() =>
                expect(onDraft).toHaveBeenLastCalledWith(ids[0], {
                    type: "clear",
                    savedText: "書きかけ",
                }),
            );
        });

        it("編集と解析のすべての入口を止め、開いていた設定も閉じる", () => {
            const { doc } = createTestStudy([cp(0), cp(10), cp(20), null, null]);
            const onOps = vi.fn();
            const onRetrySave = vi.fn();
            const analysis = createAnalysis();
            const props = {
                initialDoc: doc,
                onOps,
                analysis,
                onRetrySave,
                onLogin: vi.fn(),
                saveStatus: {
                    state: "limit_exceeded",
                    reason: null,
                    limit: "nodesPerStudy",
                    retrying: false,
                } as StudyWorkspaceSaveStatus,
            };
            const view = render(<Harness {...props} />);
            expect(screen.getByRole("button", { name: "もう一度保存する" })).toBeTruthy();
            // 設定を開いた状態で、ログインが切れる。
            fireEvent.click(screen.getByRole("button", { name: /解析の設定/ }));
            expect(screen.getByRole("dialog", { name: "解析の設定" })).toBeTruthy();

            view.rerender(<Harness {...props} locked />);

            // 開いていた設定は閉じ、設定のボタンも押せない。
            expect(screen.queryByRole("dialog", { name: "解析の設定" })).toBeNull();
            const settingsButton = screen.getByRole("button", { name: /解析の設定/ });
            expect((settingsButton as HTMLButtonElement).disabled).toBe(true);
            fireEvent.click(settingsButton);
            expect(screen.queryByRole("dialog", { name: "解析の設定" })).toBeNull();
            // 表題は編集できない。
            const title = screen.getByRole("textbox", { name: "研究ノートの表題" });
            expect((title as HTMLInputElement).readOnly).toBe(true);
            fireEvent.change(title, { target: { value: "書き換え" } });
            fireEvent.blur(title);
            // 再送の操作も出さない。
            expect(screen.queryByRole("button", { name: "もう一度保存する" })).toBeNull();
            expect(screen.queryByRole("button", { name: "全体を解析" })).toBeNull();
            // 読み方のグループは出さない。
            expect(screen.queryByRole("group", { name: "読み方" })).toBeNull();
            expect(screen.queryByRole("button", { name: "パス" })).toBeNull();
            expect(commentTextbox().closest("[inert]")).toBeTruthy();
            // キーボードでも動かない。
            const before = currentMove();
            fireEvent.keyDown(window, { key: "ArrowRight" });
            expect(currentMove()).toBe(before);

            expect(onOps).not.toHaveBeenCalled();
            expect(analysis.startFull).not.toHaveBeenCalled();
            expect(analysis.startDeep).not.toHaveBeenCalled();
            // 残すのは「ログインし直す」の案内。
            expect(screen.getByRole("button", { name: "ログインし直す" })).toBeTruthy();
        });

        it("前回の下書きを、その手のコメント欄に戻して保存する", async () => {
            const { doc, ids } = createTestStudy();
            const onOps = vi.fn();
            const onDraft = vi.fn();
            render(
                <Harness
                    initialDoc={doc}
                    onOps={onOps}
                    onCommentDraftChange={onDraft}
                    initialCommentDrafts={[{ nodeId: ids[0], text: "戻ってきた下書き", base: "" }]}
                />,
            );

            expect((commentTextbox() as HTMLTextAreaElement).value).toBe("戻ってきた下書き");
            await waitFor(
                () =>
                    expect(onOps).toHaveBeenCalledWith([
                        { type: "setComment", nodeId: ids[0], value: "戻ってきた下書き" },
                    ]),
                { timeout: 2000 },
            );
            await waitFor(() =>
                expect(onDraft).toHaveBeenLastCalledWith(ids[0], {
                    type: "clear",
                    savedText: "戻ってきた下書き",
                }),
            );
        });

        it("保存できなかったコメントは、保存済み扱いにせず下書きとして残す", async () => {
            const { doc, ids } = createTestStudy();
            const onDraft = vi.fn();
            render(<Harness initialDoc={doc} onCommentDraftChange={onDraft} rejectOps />);

            const comment = commentTextbox();
            fireEvent.change(comment, { target: { value: "保存できない" } });
            fireEvent.blur(comment);

            await waitFor(() =>
                expect(onDraft).toHaveBeenLastCalledWith(ids[0], {
                    type: "set",
                    text: "保存できない",
                    base: "",
                }),
            );
            expect((comment as HTMLTextAreaElement).value).toBe("保存できない");
        });
    });

    describe("コメントの下書きと、あとから届く保存の結果・他の端末の変更", () => {
        const comment = () => commentTextbox() as HTMLTextAreaElement;
        const next = () => fireEvent.click(screen.getByRole("button", { name: "1 手進む（→）" }));
        const back = () => fireEvent.click(screen.getByRole("button", { name: "1 手戻る（←）" }));
        const wait = (ms: number) =>
            act(async () => {
                await new Promise((resolve) => setTimeout(resolve, ms));
            });

        /** 入力 A を残して別の手へ移り（保存は応答待ち）、戻って B を入力した状態を作る。 */
        const setUpStaleSave = () => {
            const { doc, ids } = createTestStudy();
            const pending: Array<(saved: boolean) => void> = [];
            const drafts = new Map<string, string>();
            // 呼び出し側（ページ）と同じ規則で下書きを持つ。
            const onDraft = vi.fn((nodeId: string, change: StudyCommentDraftChange) => {
                if (change.type === "set") drafts.set(nodeId, change.text);
                else if (change.savedText === null || drafts.get(nodeId) === change.savedText) {
                    drafts.delete(nodeId);
                }
            });
            render(
                <Harness
                    initialDoc={doc}
                    onCommentDraftChange={onDraft}
                    interceptOps={(ops) =>
                        ops.some((op) => op.type === "setComment")
                            ? new Promise<boolean>((resolve) => pending.push(resolve))
                            : undefined
                    }
                />,
            );
            next();
            fireEvent.change(comment(), { target: { value: "入力 A" } });
            // 別の手へ移る（前のコメント欄が A を保存し始める。応答はまだ）。
            next();
            expect(pending).toHaveLength(1);
            // 応答の前に同じ手へ戻り、B を入力する。
            back();
            expect(comment().value).toBe("入力 A");
            fireEvent.change(comment(), { target: { value: "入力 B" } });
            return { ids, pending, drafts };
        };

        it("前のコメント欄の保存が成功で終わっても、そのあとに書いた下書きを消さない", async () => {
            const { ids, pending, drafts } = setUpStaleSave();

            await act(async () => {
                pending[0](true);
            });

            expect(comment().value).toBe("入力 B");
            expect(drafts.get(ids[1])).toBe("入力 B");
            // 画面が持っている下書きも B のまま（移って戻ると B が戻る）。
            next();
            back();
            expect(comment().value).toBe("入力 B");
        });

        it("前のコメント欄の保存が失敗で終わっても、そのあとに書いた下書きを古い内容で上書きしない", async () => {
            const { ids, pending, drafts } = setUpStaleSave();

            await act(async () => {
                pending[0](false);
            });

            expect(comment().value).toBe("入力 B");
            expect(drafts.get(ids[1])).toBe("入力 B");
            next();
            back();
            expect(comment().value).toBe("入力 B");
        });

        it("保存済みと同じ下書きは消すだけにし、あとから取り込んだコメントを上書きしない", async () => {
            const { doc, ids } = createTestStudy();
            const saved = applyStudyOps(doc, [
                { type: "setComment", nodeId: ids[0], value: "コメント A" },
            ]);
            const onOps = vi.fn();
            const onDraft = vi.fn();
            let external: (ops: StudyOp[]) => void = () => {};
            render(
                <Harness
                    initialDoc={saved}
                    onOps={onOps}
                    onCommentDraftChange={onDraft}
                    initialCommentDrafts={[{ nodeId: ids[0], text: "コメント A", base: "" }]}
                    onExternal={(apply) => {
                        external = apply;
                    }}
                />,
            );

            // 下書きは保存済みと同じなので、保存し直さずに消す。
            expect(onDraft).toHaveBeenLastCalledWith(ids[0], {
                type: "clear",
                savedText: "コメント A",
            });
            // 他のタブでコメントが B になった。
            act(() => external([{ type: "setComment", nodeId: ids[0], value: "コメント B" }]));
            expect(comment().value).toBe("コメント B");
            await wait(900);

            // 古い下書き A で B を上書きしていない。
            expect(onOps).not.toHaveBeenCalled();
            expect(comment().value).toBe("コメント B");
            expect(
                onDraft.mock.calls.some(
                    ([, change]) => (change as { type: string }).type === "set",
                ),
            ).toBe(false);
        });

        const prompt = () => screen.getByRole("group", { name: "書きかけの扱い" });
        const queryPrompt = () => screen.queryByRole("group", { name: "書きかけの扱い" });
        const unsavedMark = () =>
            within(moveList()).queryByRole("img", {
                name: "コメントの書きかけがあります（保存されていません）",
            });

        it("書き始めたあとにコメントが変わっていた書きかけは、自動では保存せず、利用者に選ばせる", async () => {
            const { doc, ids } = createTestStudy();
            // 書きかけ A は、コメントが空のときに書き始めた。そのあと B が保存されている。
            const saved = applyStudyOps(doc, [
                { type: "setComment", nodeId: ids[0], value: "コメント B" },
            ]);
            const onOps = vi.fn();
            const onDraft = vi.fn();
            render(
                <Harness
                    initialDoc={saved}
                    onOps={onOps}
                    onCommentDraftChange={onDraft}
                    initialCommentDrafts={[{ nodeId: ids[0], text: "書きかけ A", base: "" }]}
                />,
            );

            // 書きかけは入力欄に残り、保存されているコメントは帯で読める。
            expect(prompt().textContent).toContain("以前の書きかけがあります");
            expect(prompt().textContent).toContain("コメント B");
            expect(comment().value).toBe("書きかけ A");
            // 棋譜のその手に印が付く。
            expect(unsavedMark()).toBeTruthy();
            await wait(900);
            fireEvent.blur(comment());
            // 何もしなければ、保存もしないし、書きかけも消さない。
            expect(onOps).not.toHaveBeenCalled();
            expect(
                onDraft.mock.calls.some(
                    ([, change]) => (change as { type: string }).type === "clear",
                ),
            ).toBe(false);

            fireEvent.click(within(prompt()).getByRole("button", { name: "書きかけを使う" }));
            expect(queryPrompt()).toBeNull();
            expect(unsavedMark()).toBeNull();
            expect(onOps).toHaveBeenCalledWith([
                { type: "setComment", nodeId: ids[0], value: "書きかけ A" },
            ]);
        });

        it("書きかけを捨てると、保存済みのコメントに戻り、書きかけだけが消える", () => {
            const { doc, ids } = createTestStudy();
            const saved = applyStudyOps(doc, [
                { type: "setComment", nodeId: ids[0], value: "コメント B" },
            ]);
            const onOps = vi.fn();
            const onDraft = vi.fn();
            render(
                <Harness
                    initialDoc={saved}
                    onOps={onOps}
                    onCommentDraftChange={onDraft}
                    // 書き始めたときのコメントが分からない書きかけ（以前の形）も、選んでもらう。
                    initialCommentDrafts={[{ nodeId: ids[0], text: "書きかけ A" }]}
                />,
            );

            fireEvent.click(within(prompt()).getByRole("button", { name: "捨てる" }));

            expect(comment().value).toBe("コメント B");
            expect(queryPrompt()).toBeNull();
            expect(onDraft).toHaveBeenLastCalledWith(ids[0], { type: "clear", savedText: null });
            expect(onOps).not.toHaveBeenCalled();
        });

        /** 開始局面のコメント欄と、別の画面からの変更を入れる口を用意する。 */
        const setUpTwoScreens = () => {
            const { doc, ids } = createTestStudy();
            const onOps = vi.fn();
            const onDraft = vi.fn();
            let external: (ops: StudyOp[]) => void = () => {};
            render(
                <Harness
                    initialDoc={doc}
                    onOps={onOps}
                    onCommentDraftChange={onDraft}
                    onExternal={(apply) => {
                        external = apply;
                    }}
                />,
            );
            const saveElsewhere = (value: string) =>
                act(() => external([{ type: "setComment", nodeId: ids[0], value }]));
            const cleared = () =>
                onDraft.mock.calls.some(
                    ([, change]) => (change as { type: string }).type === "clear",
                );
            return { ids, onOps, onDraft, saveElsewhere, cleared };
        };

        it("入力中でない書きかけ（長すぎて保存できていない）がある手を別の画面が保存しても、書きかけも印も消さず、選ばせる", async () => {
            const { onOps, saveElsewhere, cleared } = setUpTwoScreens();
            const tooLong = "あ".repeat(1400);
            fireEvent.change(comment(), { target: { value: tooLong } });
            fireEvent.blur(comment());
            onOps.mockClear();

            saveElsewhere("別の画面のコメント");

            // 書きかけは入力欄に残り、別の画面のコメントは帯で読める。どちらも消えない。
            expect(comment().value).toBe(tooLong);
            expect(prompt().textContent).toContain("このコメントは別の画面で変更されました");
            expect(prompt().textContent).toContain("別の画面のコメント");
            expect(cleared()).toBe(false);
            expect(unsavedMark()).toBeTruthy();
            await wait(900);
            expect(onOps).not.toHaveBeenCalled();
            // 長すぎる間は「書きかけを使う」を押せない（短くすれば押せる）。
            const use = within(prompt()).getByRole("button", { name: "書きかけを使う" });
            expect((use as HTMLButtonElement).disabled).toBe(true);

            fireEvent.click(within(prompt()).getByRole("button", { name: "捨てる" }));
            expect(comment().value).toBe("別の画面のコメント");
            expect(unsavedMark()).toBeNull();
            expect(onOps).not.toHaveBeenCalled();
        });

        it("入力中に別の画面が同じ手を保存したら、入力を妨げず、次の自動保存の前に選ばせる（黙って上書きしない）", async () => {
            const { ids, onOps, saveElsewhere } = setUpTwoScreens();
            fireEvent.focus(comment());
            fireEvent.change(comment(), { target: { value: "入力中" } });

            // 自動保存（700 ms）より前に、別の画面の保存が届く。
            saveElsewhere("別の画面のコメント");
            expect(comment().value).toBe("入力中");
            expect(prompt().textContent).toContain("別の画面のコメント");

            // 打鍵は続けられる。選ぶまで、自動保存もフォーカスを外したときの保存もしない。
            fireEvent.change(comment(), { target: { value: "入力中の続き" } });
            expect(comment().value).toBe("入力中の続き");
            await wait(900);
            fireEvent.blur(comment());
            expect(onOps).not.toHaveBeenCalled();
            expect(queryPrompt()).toBeTruthy();

            fireEvent.click(within(prompt()).getByRole("button", { name: "書きかけを使う" }));
            expect(onOps).toHaveBeenCalledWith([
                { type: "setComment", nodeId: ids[0], value: "入力中の続き" },
            ]);
            expect(queryPrompt()).toBeNull();
        });

        it("自動保存のあとに別の画面の保存が届いた場合は、書きかけが無いので、そのまま取り込む", async () => {
            const { ids, onOps, saveElsewhere } = setUpTwoScreens();
            fireEvent.focus(comment());
            fireEvent.change(comment(), { target: { value: "入力" } });
            await wait(900);
            expect(onOps).toHaveBeenCalledWith([
                { type: "setComment", nodeId: ids[0], value: "入力" },
            ]);

            saveElsewhere("別の画面のコメント");

            expect(comment().value).toBe("別の画面のコメント");
            expect(queryPrompt()).toBeNull();
        });

        it("書きかけと同じ内容を別の画面が保存したら、書きかけを消すだけで、帯は出さない", () => {
            const { ids, onOps, onDraft, saveElsewhere } = setUpTwoScreens();
            fireEvent.focus(comment());
            fireEvent.change(comment(), { target: { value: "同じ内容" } });

            saveElsewhere("同じ内容");

            expect(comment().value).toBe("同じ内容");
            expect(queryPrompt()).toBeNull();
            expect(onDraft).toHaveBeenLastCalledWith(ids[0], {
                type: "clear",
                savedText: "同じ内容",
            });
            fireEvent.blur(comment());
            expect(onOps).not.toHaveBeenCalled();
        });

        it("選択待ちの手から離れても、棋譜の印は残り、戻ると帯がまた出る", () => {
            const { saveElsewhere } = setUpTwoScreens();
            fireEvent.focus(comment());
            fireEvent.change(comment(), { target: { value: "書きかけ" } });
            saveElsewhere("別の画面のコメント");
            expect(queryPrompt()).toBeTruthy();

            next();
            expect(queryPrompt()).toBeNull();
            expect(unsavedMark()).toBeTruthy();
            back();
            expect(comment().value).toBe("書きかけ");
            expect(prompt().textContent).toContain("別の画面のコメント");
        });
    });

    describe("開いた直後（サーバーの最新のコメントを取り込む前）の書きかけ", () => {
        const comment = () => commentTextbox() as HTMLTextAreaElement;
        const prompt = () => screen.getByRole("group", { name: "書きかけの扱い" });
        const queryPrompt = () => screen.queryByRole("group", { name: "書きかけの扱い" });
        const wait = (ms: number) =>
            act(async () => {
                await new Promise((resolve) => setTimeout(resolve, ms));
            });

        /**
         * このブラウザに残っているコメントは A。書きかけは「A のときに書き始めた B」。
         * 最新の内容はまだ取り込めていない。`locked` は、ログインが切れて編集を止めている状態。
         */
        const setUp = (options: { locked?: boolean } = {}) => {
            const { doc, ids } = createTestStudy();
            const cached = applyStudyOps(doc, [
                { type: "setComment", nodeId: ids[0], value: "コメント A" },
            ]);
            const onOps = vi.fn();
            const onDraft = vi.fn();
            let external: (ops: StudyOp[]) => void = () => {};
            const props: HarnessProps = {
                initialDoc: cached,
                onOps,
                onCommentDraftChange: onDraft,
                initialCommentDrafts: [{ nodeId: ids[0], text: "書きかけ B", base: "コメント A" }],
                onExternal: (apply) => {
                    external = apply;
                },
            };
            const view = render(
                <Harness {...props} commentBaseConfirmed={false} locked={options.locked} />,
            );
            return {
                ids,
                onOps,
                onDraft,
                applyExternal: (ops: StudyOp[]) => act(() => external(ops)),
                /** 編集できる状態で、最新の内容を取り込めた・まだ取り込めていない、を切り替える。 */
                rerender: (confirmed: boolean) =>
                    view.rerender(<Harness {...props} commentBaseConfirmed={confirmed} />),
            };
        };
        const cleared = (onDraft: ReturnType<typeof vi.fn>) =>
            onDraft.mock.calls.some(([, change]) => (change as { type: string }).type === "clear");

        it("取得が遅い場合: 取り込みが済むまで自動では保存せず、別の端末のコメント C を取り込んだら、上書きせず選ばせる", async () => {
            const { ids, onOps, onDraft, applyExternal, rerender } = setUp();

            // 書きかけは欄に戻るが、取り込みが済むまで保存しない（自動保存のタイマーが先に来る）。
            expect(comment().value).toBe("書きかけ B");
            expect(screen.getByText(/最新のコメントを確認しています/)).toBeTruthy();
            await wait(900);
            fireEvent.blur(comment());
            expect(onOps).not.toHaveBeenCalled();

            // 最新の内容（別の端末のコメント C）を取り込めた。
            applyExternal([{ type: "setComment", nodeId: ids[0], value: "コメント C" }]);
            rerender(true);

            // C を B で上書きしない。B も消さない。
            expect(comment().value).toBe("書きかけ B");
            expect(prompt().textContent).toContain("以前の書きかけがあります");
            expect(prompt().textContent).toContain("コメント C");
            expect(cleared(onDraft)).toBe(false);
            await wait(900);
            expect(onOps).not.toHaveBeenCalled();

            fireEvent.click(within(prompt()).getByRole("button", { name: "書きかけを使う" }));
            expect(onOps).toHaveBeenCalledWith([
                { type: "setComment", nodeId: ids[0], value: "書きかけ B" },
            ]);
        });

        it("取得がすぐ返る場合: 取り込みと「確かめられた」が自動保存より先に同時に届いても、書きかけを黙って捨てず、選ばせる", async () => {
            const { ids, onOps, onDraft, applyExternal, rerender } = setUp();

            await act(async () => {
                applyExternal([{ type: "setComment", nodeId: ids[0], value: "コメント C" }]);
                rerender(true);
            });

            expect(comment().value).toBe("書きかけ B");
            expect(prompt().textContent).toContain("コメント C");
            expect(cleared(onDraft)).toBe(false);
            await wait(900);
            expect(onOps).not.toHaveBeenCalled();

            fireEvent.click(within(prompt()).getByRole("button", { name: "捨てる" }));
            expect(comment().value).toBe("コメント C");
            expect(onDraft).toHaveBeenLastCalledWith(ids[0], { type: "clear", savedText: null });
            expect(onOps).not.toHaveBeenCalled();
        });

        it("ロックからの復帰（その場）: 復帰と取り込みがどの順で届いても、別の端末のコメントと書きかけの両方を残して選ばせる", async () => {
            // ログインが切れている間（編集を止めている）に、別の端末がコメント C を保存した。
            const { ids, onOps, onDraft, applyExternal, rerender } = setUp({ locked: true });
            expect(comment().value).toBe("書きかけ B");

            // 復帰した（まだ取り込めていない）。自動保存のタイマーが先に来ても、保存しない。
            rerender(false);
            await wait(900);
            expect(onOps).not.toHaveBeenCalled();

            applyExternal([{ type: "setComment", nodeId: ids[0], value: "コメント C" }]);
            rerender(true);

            expect(comment().value).toBe("書きかけ B");
            expect(prompt().textContent).toContain("コメント C");
            expect(cleared(onDraft)).toBe(false);
            await wait(900);
            expect(onOps).not.toHaveBeenCalled();
        });

        it("取り込みが済み、コメントが書き始めたときのままなら、これまでどおり自動で保存する", async () => {
            const { ids, onOps, rerender } = setUp();
            await wait(900);
            expect(onOps).not.toHaveBeenCalled();

            rerender(true);

            expect(comment().value).toBe("書きかけ B");
            expect(screen.queryByText(/最新のコメントを確認しています/)).toBeNull();
            expect(queryPrompt()).toBeNull();
            await waitFor(
                () =>
                    expect(onOps).toHaveBeenCalledWith([
                        { type: "setComment", nodeId: ids[0], value: "書きかけ B" },
                    ]),
                { timeout: 2000 },
            );
        });

        it("取り込めないままのときは保留し、利用者が「書きかけを使う」を選べば保存する", async () => {
            const { ids, onOps } = setUp();
            await wait(900);
            expect(onOps).not.toHaveBeenCalled();
            expect(comment().value).toBe("書きかけ B");

            fireEvent.click(screen.getByRole("button", { name: "書きかけを使う" }));

            expect(onOps).toHaveBeenCalledWith([
                { type: "setComment", nodeId: ids[0], value: "書きかけ B" },
            ]);
        });

        it("取り込みの前に書き始めた入力も、最初の保存の前に、書き始めたときのコメントとの照合を通す", async () => {
            const { doc, ids } = createTestStudy();
            const cached = applyStudyOps(doc, [
                { type: "setComment", nodeId: ids[0], value: "コメント A" },
            ]);
            const onOps = vi.fn();
            let external: (ops: StudyOp[]) => void = () => {};
            const props: HarnessProps = {
                initialDoc: cached,
                onOps,
                onExternal: (apply) => {
                    external = apply;
                },
            };
            const view = render(<Harness {...props} commentBaseConfirmed={false} />);
            fireEvent.change(comment(), { target: { value: "コメント A に書き足し" } });
            fireEvent.blur(comment());
            await wait(900);
            expect(onOps).not.toHaveBeenCalled();

            act(() => external([{ type: "setComment", nodeId: ids[0], value: "コメント C" }]));
            view.rerender(<Harness {...props} commentBaseConfirmed />);

            expect(comment().value).toBe("コメント A に書き足し");
            expect(prompt().textContent).toContain("このコメントは別の画面で変更されました");
            expect(prompt().textContent).toContain("コメント C");
            await wait(900);
            expect(onOps).not.toHaveBeenCalled();
        });
    });

    describe("保存の状態", () => {
        const renderWith = (
            saveStatus: StudyWorkspaceSaveStatus,
            extra: Partial<HarnessProps> = {},
        ) =>
            render(
                <Harness initialDoc={createTestStudy().doc} saveStatus={saveStatus} {...extra} />,
            );

        it("保存先がこの端末だけの環境（Desktop）では、端末と言い、ログインの案内を出さない", () => {
            const view = renderWith(LOCAL_STATUS, { onLogin: vi.fn(), localOnly: true });
            expect(screen.getByText("この端末に保存済み")).toBeTruthy();
            expect(screen.queryByText(/ログインすると/)).toBeNull();
            view.unmount();

            renderWith(
                { state: "error", reason: "storage_failed", limit: null, retrying: false },
                { localOnly: true },
            );
            expect(screen.getByRole("alert").textContent).toContain("端末への保存に失敗しました");
        });

        it("未ログインでは「ログインするとクラウドにも保存できます」を出し、押すとログインへ進む", () => {
            const onLogin = vi.fn();
            renderWith(LOCAL_STATUS, { onLogin });

            expect(screen.getByText("このブラウザに保存済み")).toBeTruthy();
            fireEvent.click(
                screen.getByRole("button", { name: "ログインするとクラウドにも保存できます" }),
            );
            expect(onLogin).toHaveBeenCalledTimes(1);
            // 問題ではないので、帯は出さない。
            expect(screen.queryByRole("alert")).toBeNull();
        });

        it("クラウドに保存済み・送信待ちは控えめに出す", () => {
            const view = renderWith({
                state: "synced",
                reason: null,
                limit: null,
                retrying: false,
            });
            expect(screen.getByText("クラウドに保存済み")).toBeTruthy();
            expect(screen.queryByText("ログインするとクラウドにも保存できます")).toBeNull();
            view.unmount();

            renderWith({ state: "pending", reason: null, limit: null, retrying: true });
            expect(screen.getByText("クラウドへ再送待ち")).toBeTruthy();
            expect(screen.queryByRole("alert")).toBeNull();
        });

        it("上限超過は帯で知らせ、もう一度保存できる", () => {
            const onRetrySave = vi.fn();
            renderWith(
                { state: "limit_exceeded", reason: null, limit: "nodesPerStudy", retrying: false },
                { onRetrySave },
            );

            expect(screen.getByText(/局面の数がクラウドの上限を超えたため/)).toBeTruthy();
            fireEvent.click(screen.getByRole("button", { name: "もう一度保存する" }));
            expect(onRetrySave).toHaveBeenCalledTimes(1);
        });

        it("保存に失敗したときは、黙って失わないよう警告する", () => {
            renderWith({ state: "error", reason: "storage_quota", limit: null, retrying: false });
            expect(screen.getByRole("alert").textContent).toContain(
                "ブラウザの保存容量が足りず、変更を保存できませんでした",
            );
        });

        it("他の端末で削除されたノートは、このブラウザからも消せる", () => {
            const onDiscard = vi.fn();
            renderWith(
                { state: "error", reason: "deleted_remotely", limit: null, retrying: false },
                { onDiscard },
            );

            expect(screen.getByRole("alert").textContent).toContain(
                "このノートは他の端末で削除されました",
            );
            fireEvent.click(screen.getByRole("button", { name: "このブラウザからも消す" }));
            expect(onDiscard).toHaveBeenCalledTimes(1);
        });
    });
});

describe("StudyWorkspaceView: スマートフォン", () => {
    beforeEach(() => {
        vi.spyOn(window, "matchMedia").mockImplementation(
            (query: string) =>
                ({
                    matches: query.includes("max-width: 767px"),
                    media: query,
                    addEventListener: () => {},
                    removeEventListener: () => {},
                }) as unknown as MediaQueryList,
        );
    });
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("読んでいる間、帯の右端に読んだ時間を、記録の無い下の段に読んでいる段と局面数を出す", () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy();
        const analysis = createAnalysis({
            mode: "deep",
            live: {
                nodeId: doc.tree.rootId,
                depth: 12,
                startedAt: Date.now() - 150_000,
                preview: {
                    runId: "preview",
                    completion: "aborted",
                    depth: 12,
                    nodes: 760_000_000,
                    timeMs: 150_000,
                    execution: { threads: null, hashMb: null, parallelWorkers: null },
                    candidates: [
                        { rank: 1, score: cp(40), depth: 12, seldepth: null, pv: ["7g7f"] },
                    ],
                },
            },
        });
        render(<Harness initialDoc={doc} analysis={analysis} />);
        const band = screen.getByLabelText("この局面の最善手").parentElement;
        expect(band?.textContent).toContain("深さ 13 を読み中・7.6 億局面");
        expect(band?.textContent).toMatch(/読んだ時間 2:3\d/);
    });

    it("最初は候補手を開き、画面の上のタブで棋譜・グラフに切り替える", () => {
        render(<Harness initialDoc={createTestStudy().doc} />);
        const tab = (name: string) => screen.getByRole("tab", { name });
        expect(screen.getAllByRole("tab").map((item) => item.textContent)).toEqual([
            "候補手",
            "棋譜",
            "グラフ",
        ]);
        expect(tab("候補手").getAttribute("aria-selected")).toBe("true");
        expect(screen.getByRole("region", { name: "候補手" })).toBeTruthy();
        expect(screen.queryByRole("region", { name: "評価値グラフ" })).toBeNull();

        fireEvent.click(tab("棋譜"));
        expect(screen.getByRole("region", { name: "棋譜と変化" })).toBeTruthy();
        expect(screen.queryByRole("region", { name: "候補手" })).toBeNull();

        fireEvent.click(tab("グラフ"));
        expect(screen.getByRole("region", { name: "評価値グラフ" })).toBeTruthy();
        expect(screen.getByRole("region", { name: "見直す手" })).toBeTruthy();
        expect(screen.queryByRole("region", { name: "棋譜と変化" })).toBeNull();
    });

    it("グラフのタブの見直す手を押すとその手へ移り、どのタブでも局面の帯にその局面の評価値が出る", () => {
        render(
            <Harness
                initialDoc={createTestStudy([cp(0), cp(50), cp(1500), cp(1500), cp(1500)]).doc}
            />,
        );
        const band = () => screen.getByRole("status", { name: "この局面の最善手" });
        expect(band().textContent).toContain("+0");

        fireEvent.click(screen.getByRole("tab", { name: "グラフ" }));
        const review = screen.getByRole("region", { name: "見直す手" });
        fireEvent.click(within(review).getByRole("button", { name: /悪手/ }));
        expect(band().textContent).toContain("+1500");

        fireEvent.click(screen.getByRole("tab", { name: "棋譜" }));
        expect(band().textContent).toContain("+1500");
    });

    it("「読む」の結果を表示しているときも、まだ読んでいない局面の見出しを「30秒」と呼ばない", () => {
        const autoSpec = buildStudyLayerSpec({
            engine: { kind: "wasm", name: "rshogi", version: "0.8.1" },
            appVersion: "0.0.0",
            nnue: { sha256: "a".repeat(64), fvScale: 24 },
            limits: { timeMs: 30_000, depth: 64 },
            multiPv: 3,
        });
        const autoId = studyLayerId(autoSpec);
        const { doc, ids } = createTestStudy();
        const withAuto = applyStudyOps(doc, [
            { type: "ensureLayer", spec: autoSpec, display: { label: "RAMU・30 秒" } },
            putScoreOp(ids[1], cp(61), { depth: 22, layerId: autoId }),
        ]);
        render(<Harness initialDoc={withAuto} />);
        fireEvent.click(screen.getByRole("tab", { name: "グラフ" }));

        const header = graphRegion().firstElementChild?.textContent ?? "";
        expect(header).toContain("RAMU");
        expect(header).not.toContain("自動読み");
        expect(header).not.toContain("30秒");
    });

    it("グラフの見出しは帯と同じ値を 1 つだけ、どの読みかと深さを添えて出す", () => {
        const deepSpec = buildStudyLayerSpec({
            engine: { kind: "wasm", name: "rshogi", version: "0.8.1" },
            appVersion: "0.0.0",
            nnue: { sha256: "a".repeat(64), fvScale: 24 },
            limits: { timeMs: 30_000, depth: 64 },
            multiPv: 3,
        });
        const { doc, ids } = createTestStudy([cp(-6), cp(40), cp(20), cp(30), cp(10)]);
        const withDeep = applyStudyOps(doc, [
            { type: "ensureLayer", spec: deepSpec, display: { label: "RAMU・30 秒" } },
            putScoreOp(ids[0], cp(61), { depth: 22, layerId: studyLayerId(deepSpec) }),
        ]);
        render(<Harness initialDoc={withDeep} />);
        fireEvent.click(screen.getByRole("tab", { name: "グラフ" }));

        // 線の値と帯の値を別々に並べず、帯と同じ値を 1 つだけ、どの読みか・深さを添えて出す。
        const header = graphRegion().firstElementChild?.textContent ?? "";
        expect(header).toContain("+61深さ22");
        expect(header).not.toContain("自動読み");
        expect(header).not.toContain("1秒");
        expect(header).not.toContain("30秒");
        expect(screen.getByRole("status", { name: "この局面の最善手" }).textContent).toContain(
            "+61",
        );
    });

    it("局面の帯には今の読みが記録より深くなった時点で途中の値を出す", () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy([cp(120), cp(0), cp(0), cp(0), cp(0)]);
        const live = (depth: number, pv: string[]) => ({
            nodeId: doc.tree.rootId,
            depth,
            startedAt: null,
            preview: {
                runId: "preview",
                completion: "aborted" as const,
                depth,
                nodes: 1_000,
                timeMs: 1_000,
                execution: { threads: null, hashMb: null, parallelWorkers: null },
                candidates: [{ rank: 1, score: cp(-300), depth, seldepth: null, pv }],
            },
        });
        const view = render(<Harness initialDoc={doc} />);
        const band = () =>
            screen.getByRole("status", { name: "この局面の最善手" }).parentElement as HTMLElement;
        // 候補手の欄には読み方のグループを出さない（帯の下の 1 つだけ）。
        expect(screen.getAllByRole("group", { name: "読み方" })).toHaveLength(1);
        expect(isSelected(readModeButton("読む", band().parentElement as HTMLElement))).toBe(true);
        // 読み始めるまでは、保存してある記録を下の段に出す。
        expect(band().textContent).toContain("準備中…");
        expect(band().textContent).toContain("記録");
        expect(band().textContent).toContain("+120");
        expect(band().textContent).toContain("深さ 15");

        view.rerender(
            <Harness
                initialDoc={doc}
                analysis={createAnalysis({ mode: "deep", live: live(5, ["7g7f", "3c3d"]) })}
            />,
        );
        expect(band().textContent).not.toContain("7六歩");
        expect(band().textContent).not.toContain("-300");
        expect(band().textContent).toContain("深さ 15");
        expect(band().textContent).toContain("+120");

        view.rerender(
            <Harness
                initialDoc={doc}
                analysis={createAnalysis({ mode: "deep", live: live(23, ["2g2f"]) })}
            />,
        );
        expect(band().textContent).toContain("2六歩");
        expect(band().textContent).toContain("深さ 23");
        // 今の読みが記録を超えたら、記録は出さない（2 つの値を並べない）。
        expect(band().textContent).not.toContain("記録");
        expect(band().textContent).not.toContain("+120");
    });

    it("帯の記録の段を押すと、記録の最善手の読み筋を盤で再生する（読んでいる間も）", async () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc, ids } = createTestStudy([cp(120), cp(0), cp(0), cp(0), cp(0)]);
        const withPv = applyStudyOps(doc, [
            putScoreOp(ids[0], cp(120), { depth: 16, pv: ["2g2f", "8c8d"] }),
        ]);
        render(
            <Harness
                initialDoc={withPv}
                analysis={createAnalysis({
                    mode: "deep",
                    live: {
                        nodeId: withPv.tree.rootId,
                        depth: 5,
                        startedAt: null,
                        preview: {
                            runId: "preview",
                            completion: "aborted",
                            depth: 5,
                            nodes: 1_000,
                            timeMs: 1_000,
                            execution: { threads: null, hashMb: null, parallelWorkers: null },
                            candidates: [
                                { rank: 1, score: cp(-50), depth: 5, seldepth: null, pv: ["7g7f"] },
                            ],
                        },
                    },
                })}
            />,
        );
        expect(screen.queryByText("読み筋を 1 手ずつ盤面で再生します。")).toBeNull();
        const recordButton = screen.getByRole("button", { name: /記録.*読み筋を盤で見る/ });
        recordButton.focus();
        fireEvent.click(recordButton);
        const dialog = screen.getByRole("dialog");
        // 今の読みではなく、記録の最善手（☗2六歩）から再生する。
        expect(dialog.textContent).toContain("2六歩");
        expect(dialog.textContent).not.toContain("7六歩");
        // 閉じたら押したボタンに戻る。
        fireEvent.keyDown(window, { key: "Escape" });
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        await waitFor(() => expect(document.activeElement).toBe(recordButton));
    });

    it("評価値の無い記録でも、最善手があれば帯に出して押せる", () => {
        const { doc, ids } = createTestStudy([cp(0), cp(0), cp(0), cp(0), cp(0)]);
        const withPv = applyStudyOps(doc, [
            putScoreOp(ids[0], null, { depth: 16, pv: ["2g2f", "8c8d"] }),
        ]);
        render(<Harness initialDoc={withPv} />);
        const band = screen.getByRole("status", { name: "この局面の最善手" });
        expect(band.textContent).toContain("2六歩");
        expect(band.textContent).toContain("深さ 16");
        expect(within(band).getByRole("button", { name: /記録.*読み筋を盤で見る/ })).toBeTruthy();
    });

    it("自動で読み始めて途中の候補がまだ無い間は、帯に未解析ではなく読んでいることを出す", async () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy();
        const view = render(<Harness initialDoc={doc} />);
        const band = () =>
            screen.getByRole("status", { name: "この局面の最善手" }).parentElement as HTMLElement;
        // 読み始めなければ（解析の部品が読まなければ）未解析に戻る。
        await waitFor(() => expect(band().textContent).toContain("未解析"));

        view.rerender(
            <Harness
                initialDoc={doc}
                analysis={createAnalysis({
                    mode: "deep",
                    live: {
                        nodeId: doc.tree.rootId,
                        depth: null,
                        startedAt: null,
                        preview: null,
                    },
                })}
            />,
        );
        expect(band().textContent).toContain("準備中…");
        expect(band().textContent).not.toContain("未解析");

        // 移った直後で、まだ前の局面を読んでいる間も同じ。
        view.rerender(
            <Harness
                initialDoc={doc}
                analysis={createAnalysis({
                    mode: "deep",
                    live: {
                        nodeId: "previous-node",
                        depth: 12,
                        startedAt: null,
                        preview: null,
                    },
                })}
            />,
        );
        expect(band().textContent).toContain("準備中…");
    });

    it("自動で読むを入れたまま未解析の局面へ移ると、読み始めるまでの間も帯に未解析と出さない", async () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc, ids } = createTestStudy();
        const analysis = createAnalysis();
        render(<Harness initialDoc={doc} analysis={analysis} />);
        const band = () =>
            screen.getByRole("status", { name: "この局面の最善手" }).parentElement as HTMLElement;
        await waitFor(() => expect(analysis.startDeep).toHaveBeenCalledWith(doc.tree.rootId));

        fireEvent.click(screen.getByRole("button", { name: "1手進む" }));
        expect(band().textContent).toContain("準備中…");
        expect(band().textContent).not.toContain("未解析");
        await waitFor(() => expect(analysis.startDeep).toHaveBeenCalledWith(ids[1]));
    });

    it("自動で読むで読み終えたら、局面の帯に止まったラムと読み終えたことを出す", async () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy();
        const reading = createAnalysis({
            mode: "deep",
            live: {
                nodeId: doc.tree.rootId,
                depth: 18,
                startedAt: null,
                preview: null,
            },
        });
        const { rerender } = render(<Harness initialDoc={doc} analysis={reading} />);
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        rerender(
            <Harness
                initialDoc={doc}
                analysis={{ ...reading, mode: null, live: null, continuableDeepNodeId: null }}
            />,
        );
        const band = screen.getByRole("status", { name: "この局面の最善手" });
        const bandBox = band.parentElement as HTMLElement;
        // 画面には短く出し、読み上げの領域（先に置いてある）には全文を入れる。
        expect(
            await within(bandBox).findByText("読み終えました。局面を移ると読みます"),
        ).toBeTruthy();
        const announced = within(bandBox)
            .getAllByRole("status")
            .find((element) => element !== band);
        expect(announced?.textContent).toBe("この局面は読み終えました。局面を移ると読みます");
        // ラムは止まった絵（走らせない）。
        const ram = band.parentElement?.querySelector("svg");
        expect(ram?.classList.contains("animate-ram-run")).toBe(false);
    });

    it("「読む」でない読みも、この局面の読みなら帯でラムを走らせ、候補手のタブには重ねない", () => {
        localStorage.setItem("shogi:studyReadMode", '"stop"');
        const { doc } = createTestStudy();
        const analysis = createAnalysis({
            mode: "deep",
            live: {
                nodeId: doc.tree.rootId,
                depth: 12,
                startedAt: null,
                preview: null,
            },
        });
        render(<Harness initialDoc={doc} analysis={analysis} />);
        fireEvent.click(screen.getByRole("tab", { name: /棋譜/ }));
        expect(screen.getAllByRole("tab")[0].textContent).toBe("候補手");
        const band = screen.getByRole("status", { name: "この局面の最善手" });
        expect(band.parentElement?.querySelector("svg.animate-ram-run")).not.toBeNull();
    });

    it("ログイン切れでロック中も盤から既存の手へ進める", async () => {
        const { doc } = createTestStudy();
        const onOps = vi.fn();
        const fetchLegalMoves = vi.fn(async () => ["7g7f"]);
        render(<Harness initialDoc={doc} locked onOps={onOps} fetchLegalMoves={fetchLegalMoves} />);
        const position = within(screen.getByRole("navigation", { name: "局面の移動" })).getByRole(
            "status",
        );

        expect(position.textContent?.replace(/\s/g, "")).toMatch(/^0\//);

        fireEvent.click(screen.getByRole("button", { name: /^7g 先手の歩/ }));
        await act(async () => {
            fireEvent.click(screen.getByRole("button", { name: /^7f 空マス/ }));
        });
        expect(position.textContent?.replace(/\s/g, "")).toMatch(/^1\//);
        expect(onOps).not.toHaveBeenCalled();
    });

    it("解析中は、グラフのタブの見出しで進み具合を見て止められ、候補手のタブで読んでいると分かる", () => {
        const analysis = createAnalysis({ mode: "full", progress: { completed: 2, total: 5 } });
        render(
            <Harness
                initialDoc={createTestStudy([cp(0), cp(10), null, null, null]).doc}
                analysis={analysis}
            />,
        );
        fireEvent.click(screen.getByRole("tab", { name: "グラフ" }));
        expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
            "候補手（読んでいます）",
            "棋譜",
            "グラフ",
        ]);
        const graph = screen.getByRole("region", { name: "評価値グラフ" });
        expect(graph.textContent).toContain("解析中 2 / 5");
        fireEvent.click(within(graph).getByRole("button", { name: "止める" }));
        expect(analysis.cancel).toHaveBeenCalledTimes(1);
    });

    it("このブラウザだけに保存しているときは、タブの下の帯でログインへ案内する。クラウドに保存できていれば出さない", () => {
        const onLogin = vi.fn();
        const view = render(<Harness initialDoc={createTestStudy().doc} onLogin={onLogin} />);
        expect(screen.getByText("このブラウザだけに保存")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "ログインしてクラウドへ" }));
        expect(onLogin).toHaveBeenCalledTimes(1);
        view.unmount();

        render(<Harness initialDoc={createTestStudy().doc} saveStatus={SYNCED_STATUS} />);
        expect(screen.queryByText("このブラウザだけに保存")).toBeNull();
    });

    it("変化に入っている間だけ、手送りの行の手数の場所が「本譜へ」になり、どの表示からでも戻れる", async () => {
        render(
            <Harness
                initialDoc={createTestStudy().doc}
                fetchLegalMoves={async () => ["2g2f", "7g7f"]}
            />,
        );
        const nav = () => screen.getByRole("navigation", { name: "局面の移動" });
        const backToMain = () =>
            within(nav()).queryByRole("button", { name: "本譜に戻る" }) as HTMLButtonElement | null;
        expect(backToMain()).toBeNull();

        fireEvent.click(screen.getByRole("button", { name: /^2g 先手の歩/ }));
        await act(async () => {
            fireEvent.click(screen.getByRole("button", { name: /^2f 空マス/ }));
        });
        fireEvent.click(screen.getByRole("tab", { name: "候補手" }));
        expect(backToMain()).not.toBeNull();
        expect(screen.getAllByRole("button", { name: "本譜に戻る" })).toHaveLength(1);

        fireEvent.click(backToMain() as HTMLButtonElement);
        expect(backToMain()).toBeNull();
    });

    it("表題は「メニュー」から変える", async () => {
        const onOps = vi.fn();
        render(<Harness initialDoc={createTestStudy().doc} onOps={onOps} />);
        fireEvent.click(screen.getByRole("button", { name: "メニュー" }));
        fireEvent.click(screen.getByRole("button", { name: /表題を変更/ }));
        fireEvent.change(screen.getByRole("textbox", { name: "研究ノートの表題" }), {
            target: { value: "新しい表題" },
        });
        fireEvent.click(screen.getByRole("button", { name: "変更する" }));
        await waitFor(() =>
            expect(onOps).toHaveBeenCalledWith([{ type: "setTitle", value: "新しい表題" }]),
        );
    });

    it("表題のダイアログを開いたまま編集できなくなったら閉じ、戻っても開き直さない", () => {
        const doc = createTestStudy().doc;
        const view = render(<Harness initialDoc={doc} />);
        fireEvent.click(screen.getByRole("button", { name: "メニュー" }));
        fireEvent.click(screen.getByRole("button", { name: /表題を変更/ }));
        expect(screen.getByRole("textbox", { name: "研究ノートの表題" })).toBeTruthy();

        view.rerender(<Harness initialDoc={doc} locked />);
        view.rerender(<Harness initialDoc={doc} />);
        expect(screen.queryByRole("textbox", { name: "研究ノートの表題" })).toBeNull();
    });

    it("編集できない間も、「コピー・保存」から棋譜を持ち出せる（止めるのは表示の場所だけ）", () => {
        render(<Harness initialDoc={createTestStudy().doc} locked />);
        const copyButton = screen.getByRole("button", { name: "コピー・保存" });
        expect(copyButton.closest("[inert]")).toBeNull();
        expect(screen.getByRole("tabpanel").hasAttribute("inert")).toBe(true);
        fireEvent.click(copyButton);
        expect(screen.getByRole("button", { name: "棋譜をコピー（KIF）" })).toBeTruthy();
    });

    it("ログインが切れている間の「メニュー」には、解析の設定と表題の変更を出さず、コメントは開けない", () => {
        render(<Harness initialDoc={createTestStudy().doc} locked />);
        fireEvent.click(screen.getByRole("button", { name: "メニュー" }));
        expect(screen.queryByRole("button", { name: /表題を変更/ })).toBeNull();
        expect(screen.queryByRole("button", { name: /解析の設定/ })).toBeNull();
        expect(
            (screen.getByRole("button", { name: /^コメントを開く/ }) as HTMLButtonElement).disabled,
        ).toBe(true);
    });

    it("「メニュー」は解析の設定（評価関数・スレッド数）を先頭に、この局面の操作とノートの操作を並べる", async () => {
        render(
            <Harness
                initialDoc={createTestStudy().doc}
                onPlayFromPosition={() => {}}
                shareDialog={{ open: false, onOpen: () => {} }}
            />,
        );
        const menuButton = screen.getByRole("button", { name: "メニュー" });
        menuButton.focus();
        fireEvent.click(menuButton);
        const sheet = screen.getByRole("dialog", { name: "メニュー" });
        const items = within(sheet)
            .getAllByRole("button")
            .map((button) => button.textContent);
        expect(items.slice(0, 4)).toEqual([
            "解析の設定RAMU・4 スレッド",
            "この局面から対局…",
            "コメントを開く",
            "公開設定・共有リンク",
        ]);
        // 書き出しは「コピー・保存」に分け、パスを指す操作は置かない。
        expect(within(sheet).queryByRole("button", { name: /棋譜をコピー/ })).toBeNull();
        expect(within(sheet).queryByRole("button", { name: /パスを指す/ })).toBeNull();
        // 取り込んだ経路の名前（貼り付けた棋譜など）は出さない。
        expect(within(sheet).queryByText("貼り付けた棋譜")).toBeNull();
        // 開いたらフォーカスを中へ移す。
        await waitFor(() => expect(sheet.contains(document.activeElement)).toBe(true));
        fireEvent.click(within(sheet).getByRole("button", { name: /^解析の設定/ }));
        const settings = screen.getByRole("dialog", { name: "解析の設定" });
        // 閉じた一覧の「メニュー」のボタンに残さず、設定の中へ移し、閉じたら「メニュー」へ戻す。
        await waitFor(() => expect(settings.contains(document.activeElement)).toBe(true));
        fireEvent.click(within(settings).getByRole("button", { name: "閉じる" }));
        await waitFor(() =>
            expect(screen.queryByRole("dialog", { name: "解析の設定" })).toBeNull(),
        );
        await waitFor(() => expect(document.activeElement).toBe(menuButton));
    });

    it("「コピー・保存」は棋譜・局面を書き出し、通知で知らせて閉じる", async () => {
        const writeText = vi.fn(async (_text: string) => {});
        vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
        try {
            render(<Harness initialDoc={createTestStudy().doc} />);
            const copyButton = screen.getByRole("button", { name: "コピー・保存" });
            copyButton.focus();
            fireEvent.click(copyButton);
            const sheet = screen.getByRole("dialog", { name: "コピー・保存" });
            expect(
                within(sheet).getByRole("button", { name: "局面をコピー（SFEN）" }),
            ).toBeTruthy();
            await waitFor(() => expect(sheet.contains(document.activeElement)).toBe(true));
            fireEvent.click(within(sheet).getByRole("button", { name: "棋譜をコピー（KIF）" }));
            await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
            expect(await screen.findByText(/を KIF でコピーしました/)).toBeTruthy();
            expect(screen.queryByRole("dialog", { name: "コピー・保存" })).toBeNull();
            // 閉じたらフォーカスを開いたボタンに戻す。
            await waitFor(() => expect(document.activeElement).toBe(copyButton));
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it("コメントは「メニュー」から開き、この手にコメントがあればそう添える", async () => {
        const { doc, ids } = createTestStudy();
        const withComment = applyStudyOps(doc, [
            { type: "setComment", nodeId: ids[0], value: "序盤の分かれ" },
        ]);
        render(<Harness initialDoc={withComment} />);
        // 表示の切り替えの行には、コメントのボタンを置かない。
        expect(screen.queryByRole("button", { name: /^コメントを開く/ })).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "メニュー" }));
        const item = screen.getByRole("button", { name: /^コメントを開く/ });
        expect(item.textContent).toContain("この手にあり");
        fireEvent.click(item);
        expect(document.getElementById("study-comment")?.hidden).toBe(false);
        // 開いたら、コメント欄へフォーカスを移す（「メニュー」には戻さない）。
        await waitFor(() =>
            expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "コメント" })),
        );
    });

    it("コメントを「完了」で閉じたら、フォーカスを「メニュー」へ戻す", async () => {
        render(<Harness initialDoc={createTestStudy().doc} />);
        const menuButton = screen.getByRole("button", { name: "メニュー" });
        fireEvent.click(menuButton);
        fireEvent.click(screen.getByRole("button", { name: /^コメントを開く/ }));
        const textbox = screen.getByRole("textbox", { name: "コメント" });
        await waitFor(() => expect(document.activeElement).toBe(textbox));
        fireEvent.click(screen.getByRole("button", { name: "完了" }));
        await waitFor(() => expect(document.getElementById("study-comment")?.hidden).toBe(true));
        await waitFor(() => expect(document.activeElement).toBe(menuButton));
    });

    it("コメントを「メニュー」の「コメントを閉じる」で閉じたら、フォーカスを「メニュー」へ戻す", async () => {
        render(<Harness initialDoc={createTestStudy().doc} />);
        const menuButton = screen.getByRole("button", { name: "メニュー" });
        fireEvent.click(menuButton);
        fireEvent.click(screen.getByRole("button", { name: /^コメントを開く/ }));
        const textbox = screen.getByRole("textbox", { name: "コメント" });
        await waitFor(() => expect(document.activeElement).toBe(textbox));
        fireEvent.click(menuButton);
        fireEvent.click(screen.getByRole("button", { name: /^コメントを閉じる/ }));
        await waitFor(() => expect(document.getElementById("study-comment")?.hidden).toBe(true));
        await waitFor(() => expect(document.activeElement).toBe(menuButton));
    });

    it("閲覧のみのノートでは、コメントを見せるだけで書かせない", () => {
        const { doc, ids } = createTestStudy();
        const withComment = applyStudyOps(doc, [
            { type: "setComment", nodeId: ids[0], value: "序盤の分かれ" },
        ]);
        render(<Harness initialDoc={withComment} readOnly />);
        fireEvent.click(screen.getByRole("button", { name: "メニュー" }));
        fireEvent.click(screen.getByRole("button", { name: /^コメントを開く/ }));
        const textbox = screen.getByRole("textbox", { name: "コメント" }) as HTMLTextAreaElement;
        expect(textbox.readOnly).toBe(true);
        expect(textbox.value).toBe("序盤の分かれ");
        expect(screen.queryByText(/自動で保存/)).toBeNull();
    });

    it("「メニュー」の「新しいノート」から、新しいノートのモーダルを開く", () => {
        render(
            <Harness
                initialDoc={createTestStudy().doc}
                newNote={{ onCreateFromNote: vi.fn(), onImport: vi.fn() }}
            />,
        );
        fireEvent.click(screen.getByRole("button", { name: "メニュー" }));
        fireEvent.click(screen.getByRole("button", { name: "新しいノート" }));
        expect(screen.getByRole("dialog", { name: "新しい研究ノート" })).toBeTruthy();
    });

    it("「コピー・保存」を開いている間は、矢印キーで局面が動かない（コピーする局面が変わらない）", async () => {
        const writeText = vi.fn(async (_text: string) => {});
        vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
        try {
            render(<Harness initialDoc={createTestStudy().doc} />);
            fireEvent.click(screen.getByRole("button", { name: "コピー・保存" }));
            const item = screen.getByRole("button", { name: /局面をコピー（SFEN）/ });
            fireEvent.keyDown(item, { key: "ArrowDown" });
            fireEvent.keyDown(item, { key: "ArrowRight" });
            fireEvent.click(item);
            await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
            expect(writeText.mock.calls[0][0]).toBe("position startpos");
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
