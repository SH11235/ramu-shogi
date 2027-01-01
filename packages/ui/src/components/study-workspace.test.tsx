import {
    applyStudyOps,
    buildStudyLayerSpec,
    createStudyDocumentFromMoves,
    createStudyLayerRef,
    STUDY_MAX_PASSES_PER_SIDE,
    type StudyBookReading,
    type StudyDocument,
    type StudyOp,
    studyChildNodeId,
    studyLayerId,
    toStudyLayerV2,
} from "@shogi/app-core";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type ComponentProps, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NnueLibraryDialog } from "./nnue-library/NnueLibraryDialog";
import { dragPiece, grabPiece } from "./shogi-match/dnd/drag-test-support";
import { MOBILE_QUERY, useIsMobile } from "./shogi-match/hooks/useMediaQuery";
import { DEFAULT_ANALYSIS_SETTINGS, type Message } from "./shogi-match/types";
import { StudyWorkspace, type StudyWorkspaceProps, StudyWorkspaceView } from "./study-workspace";
import type { StudyCommentDraftChange } from "./study-workspace/StudyCommentBox";
import * as studyEval from "./study-workspace/StudyEvalGraphPanel";
import * as studyPosition from "./study-workspace/StudyPositionBand";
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
    type StudyDeepStartOptions,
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
    startFull: vi.fn(async (_options?: StudyFullStartOptions) => {}),
    startDeep: vi.fn(async (_nodeId: string, _options?: StudyDeepStartOptions) => {}),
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
    fillDesktopHeight?: boolean;
    bookStore?: ComponentProps<typeof StudyWorkspaceView>["bookStore"];
    initialDoc: StudyDocument;
    initialNodeId?: string;
    linkedNodeId?: string;
    waitForLinkedNode?: boolean;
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
    onPlayFromPosition?: (position: { sfen: string; moves: string[] }) => void;
    onSaveKifuFile?: (file: { fileName: string; text: string }) => void;
    onSaveImageFile?: (file: { fileName: string; blob: Blob }) => void;
    shareDialog?: StudyWorkspaceProps["shareDialog"];
    newNote?: ComponentProps<typeof StudyWorkspaceView>["newNote"];
    mate?: StudyMateController;
}

/** 呼び出し側（ページ）の代わりに、操作を文書へ適用して画面に渡し直す。 */
function Harness({
    fillDesktopHeight,
    initialDoc,
    initialNodeId,
    linkedNodeId,
    waitForLinkedNode,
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
    onPlayFromPosition,
    bookStore,
    onSaveKifuFile,
    onSaveImageFile,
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
            fillDesktopHeight={fillDesktopHeight}
            initialNodeId={initialNodeId}
            linkedNodeId={linkedNodeId}
            waitForLinkedNode={waitForLinkedNode}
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
            displayLayerId={displayLayerId}
            onPlayFromPosition={onPlayFromPosition}
            bookStore={bookStore}
            onSaveKifuFile={onSaveKifuFile}
            onSaveImageFile={onSaveImageFile}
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
const readModeButton = (
    label: "読む" | "パス" | "詰み" | "停止",
    container: HTMLElement = document.body,
): HTMLButtonElement => {
    if (label === "停止")
        return within(container).getByRole("switch", { name: "解析" }) as HTMLButtonElement;
    const controls =
        label === "パス" ? container : within(container).getByRole("group", { name: "読み方" });
    return within(controls).getByRole("button", { name: label }) as HTMLButtonElement;
};
const isSelected = (button: HTMLElement): boolean =>
    button.getAttribute("role") === "switch"
        ? button.getAttribute("aria-checked") === "false"
        : button.getAttribute("aria-pressed") === "true" || button.dataset.active === "true";
const selectAndStartReading = (mode: "読む" | "詰み"): void => {
    fireEvent.click(readModeButton(mode));
    const follow = readModeButton("停止");
    if (follow.getAttribute("aria-checked") === "false") fireEvent.click(follow);
};
const navigation = () => within(screen.getByRole("navigation", { name: "局面の移動" }));
const moveList = () => screen.getByRole("region", { name: "棋譜と変化" });
/** 棋譜の欄の上の、本譜と変化のどちらを見ているかの行。 */
const lineStatus = () => {
    const row = moveList().querySelector<HTMLElement>("[data-study-line-status]");
    if (!row) throw new Error("本譜・変化の行がありません");
    return within(row);
};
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

const useReadingTimers = () => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
const runReadingDecision = () => act(() => vi.advanceTimersByTimeAsync(0));

const advanceAutosave = () => act(() => vi.advanceTimersByTimeAsync(700));

afterEach(() => {
    vi.useRealTimers();
});

beforeEach(() => localStorage.clear());

describe("StudyWorkspaceView のAI 比較", () => {
    function createComparisonView() {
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
        return (name: string, loading = false) => {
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
        };
    }

    it("一覧の読み込みが終わると、比較する AI を保って使う AI を先頭に移す", () => {
        const expectOrder = (names: string[]) => {
            const boxes = within(moveList()).getAllByRole<HTMLInputElement>("checkbox");
            expect(boxes.map((box) => box.getAttribute("aria-label"))).toEqual(
                names.slice(1).map((name) => `${name} を並べる`),
            );
            expect(boxes.every((box) => box.checked)).toBe(true);
            expect(
                within(moveList()).getByTitle("解析の設定で選んだ AI。外せず、いつも並べます")
                    .textContent,
            ).toContain(names[0]);
        };
        const comparisonView = createComparisonView();
        const { rerender } = render(comparisonView("c", true));
        expectOrder(["RAMU", "b", "c"]);
        rerender(comparisonView("c"));
        expectOrder(["c", "RAMU", "b"]);
    });

    it("凡例で外した AI は、使う AI として一時的に表示しても元に戻すと並ばない", () => {
        const comparisonView = createComparisonView();
        const { rerender } = render(comparisonView("a"));
        const check = (name: string) =>
            within(moveList()).getByRole("checkbox", { name: `${name} を並べる` });
        const displayed = () =>
            within(moveList())
                .getAllByRole<HTMLInputElement>("checkbox")
                .filter((box) => box.checked)
                .map((box) => box.getAttribute("aria-label"));

        fireEvent.click(check("b"));
        rerender(comparisonView("b"));
        expect(displayed()).toEqual(["c を並べる"]);
        fireEvent.click(check("c"));
        rerender(comparisonView("a"));
        expect(displayed()).toEqual([]);
    });

    it("4 つの AI から選んだ評価値を棋譜に表示する", () => {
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
        expect(boxes.map((box) => box.checked)).toEqual([true, true, false]);
        const header = list.getByText("指し手").parentElement;
        expect(header?.querySelector('[title="b"]')?.textContent).toBe("2 b");
        expect(list.queryByRole("checkbox", { name: "RAMU を並べる" })).toBeNull();
        expect(screen.queryByRole("table", { name: /の最善手$/ })).toBeNull();
        expect(
            boxes[2].parentElement
                ?.querySelector("[title]")
                ?.classList.contains("text-wafuu-sumi-light"),
        ).toBe(true);
        expect(list.getByRole("button", { name: /bの評価値 -20/ })).toBeTruthy();
        expect(list.getByText("-20").classList.contains("font-bold")).toBe(true);
        fireEvent.click(list.getByRole("checkbox", { name: "d を並べる" }));
        expect(boxes.map((box) => box.checked)).toEqual([false, true, true]);
        expect(list.queryByText("-20")).toBeNull();
        expect(list.getByText("-22")).toBeTruthy();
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
        expect(screen.getByRole("region", { name: "候補手" }).textContent).toContain("☗7六歩");
        expect(within(moveList()).getByRole("button", { name: /駒得の評価値 \+90/ })).toBeTruthy();
    });

    it("結果がある AI が一つなら比較を表示しない", () => {
        render(<Harness initialDoc={createTestStudy([cp(10)]).doc} />);
        const list = within(screen.getByRole("region", { name: "棋譜と変化" }));
        expect(list.queryByRole("checkbox")).toBeNull();
        expect(list.getByText("解析")).toBeTruthy();
        expect(screen.queryByRole("table", { name: /の最善手$/ })).toBeNull();
    });
});

describe("StudyWorkspaceView の指した手の判定", () => {
    /** 2 手目 ☖3四歩 が悪手（最善は ☖8四歩）、3 手目 ☗2六歩 は最善手。 */
    const reviewedStudy = () => {
        const { doc, ids } = createTestStudy();
        return {
            ids,
            doc: applyStudyOps(doc, [
                { type: "ensureLayer", spec: TEST_LAYER_SPEC, display: { label: "テスト" } },
                putScoreOp(ids[0], cp(30), { pv: ["7g7f"] }),
                putScoreOp(ids[1], cp(20), { pv: ["8c8d", "2g2f"] }),
                putScoreOp(ids[2], cp(900), { pv: ["2g2f"] }),
                putScoreOp(ids[3], cp(910), { pv: ["4a3b"] }),
            ]),
        };
    };
    const verdict = () => document.querySelector<HTMLElement>("[data-study-verdict]");

    it("盤の上の見出しに判定と 1 手前の最善手を出し、盤にも印と最善手の矢印を出す", () => {
        const { doc } = reviewedStudy();
        render(<Harness initialDoc={doc} />);
        expect(verdict()).toBeNull();

        fireEvent.keyDown(document, { key: "ArrowRight" });
        expect(verdict()?.textContent).toBe("最善手");
        expect(document.querySelector("[data-verdict]")).toBeNull();

        fireEvent.keyDown(document, { key: "ArrowRight" });
        expect(verdict()?.textContent).toContain("悪手");
        expect(within(verdict() as HTMLElement).getByRole("button").textContent).toMatch(
            /最善だった手.*8四歩.*\+20/,
        );
        expect(document.querySelector('[data-verdict="blunder"]')).not.toBeNull();
        expect(document.querySelectorAll('[data-arrow="review"]')).toHaveLength(1);

        fireEvent.keyDown(document, { key: "ArrowRight" });
        expect(document.querySelector('[data-arrow="review"]')).toBeNull();
    });

    describe("悪手の局面の盤の矢印", () => {
        const drawn = () =>
            [...document.querySelectorAll("[data-arrow]")].map((arrow) =>
                arrow.getAttribute("data-arrow"),
            );
        const labels = () =>
            [...document.querySelectorAll("[data-arrow-label]")].map((label) => label.textContent);
        const ranks = () =>
            [...document.querySelectorAll("[data-arrow-rank]")].map((rank) => rank.textContent);
        const swatches = () =>
            [
                ...screen
                    .getByRole("region", { name: "候補手" })
                    .querySelectorAll("[data-arrow-swatch]"),
            ].map((swatch) => swatch.getAttribute("data-arrow-swatch"));
        const nextWords = () =>
            document.querySelector("[data-study-analysis-band] [data-study-next-move]");
        const openBlunder = (readMode: string, settings: object = {}, props: object = {}) => {
            localStorage.setItem("shogi:studyReadMode", JSON.stringify(readMode));
            localStorage.setItem("shogi-display-settings", JSON.stringify(settings));
            const { doc, ids } = reviewedStudy();
            render(<Harness initialDoc={doc} initialNodeId={ids[2]} {...props} />);
            expect(verdict()?.textContent).toContain("悪手");
        };

        it("解析が切なら、指すべきだった手だけを出し、候補の行に見本の矢印を付けない", () => {
            openBlunder("stop");
            expect(drawn()).toEqual(["review"]);
            expect(labels()).toEqual(["最善だった手"]);
            expect(nextWords()?.className).not.toContain("text-study-best");
            expect(swatches()).toEqual([]);
            expect(verdict()?.querySelector('[data-arrow-swatch="review"]')).not.toBeNull();
        });

        it("解析を入れると、次の手の候補だけに替わり、判定と最善だった手は見出しに残る", () => {
            openBlunder("read");
            expect(drawn()).toEqual(["primary"]);
            expect(labels()).toEqual(["☗次の一手"]);
            expect(swatches()).toEqual(["primary", "primary"]);
            expect(nextWords()?.className).toContain("text-study-best");
            expect(verdict()?.textContent).toMatch(/悪手.*最善だった手.*8四歩/);
            expect(verdict()?.querySelector("[data-arrow-swatch]")).toBeNull();
        });

        it.each(["read", "mate"])(
            "詰みの答えを出す間も、候補の矢印を順位の番号付きで小さな盤に出す（%s）",
            (readMode) => {
                const width = vi
                    .spyOn(HTMLElement.prototype, "clientWidth", "get")
                    .mockReturnValue(315);
                localStorage.setItem("shogi:studyReadMode", JSON.stringify(readMode));
                const { doc, ids } = reviewedStudy();
                const answer: StudyMateState = {
                    status: "done",
                    mate: { kind: "noMate" },
                    mateMs: 500,
                    threat: null,
                    threatMs: null,
                };
                const mate = createMate({ results: new Map([[ids[3], answer]]) });
                render(<Harness initialDoc={doc} initialNodeId={ids[3]} mate={mate} />);
                width.mockRestore();
                expect(labels()).toEqual([]);
                expect(drawn()).toEqual(["primary"]);
                expect(ranks()).toEqual(["1"]);
            },
        );

        it.each([
            ["2g2f", ["primary", "secondary"], true],
            ["pass", ["secondary"], false],
        ])(
            "第一候補が %s でも 2 番手の番号を出し、第一候補の矢印が無ければ言葉に色を付けない",
            (best, arrows, colored) => {
                localStorage.setItem("shogi:studyPassEnabled", "true");
                localStorage.setItem("shogi:studyReadMode", '"stop"');
                const { doc, ids } = createTestStudy();
                const put = putScoreOp(ids[0], cp(30), { pv: [best] });
                const [first] = put.result.candidates;
                const second = { ...first, rank: 2, score: cp(20), pv: ["7g7f"] };
                const noted = applyStudyOps(doc, [
                    { type: "ensureLayer", spec: TEST_LAYER_SPEC, display: { label: "テスト" } },
                    { ...put, result: { ...put.result, candidates: [first, second] } },
                ]);
                render(<Harness initialDoc={noted} />);
                expect([...drawn()].sort()).toEqual(arrows);
                expect(ranks()).toEqual(["2"]);
                expect(nextWords()?.classList.contains("text-study-best")).toBe(colored);
            },
        );

        it.each([
            ["2g2f", true],
            ["pass", false],
        ])(
            "スマートフォンの指した手と並べる帯も、第一候補が %s のとき盤の矢印と食い違わない",
            (best, colored) => {
                const media = vi.spyOn(window, "matchMedia").mockImplementation(
                    (query) =>
                        ({
                            matches: query === MOBILE_QUERY,
                            media: query,
                            addEventListener: () => {},
                            removeEventListener: () => {},
                        }) as unknown as MediaQueryList,
                );
                localStorage.setItem("shogi:studyPassEnabled", "true");
                localStorage.setItem("shogi:studyReadMode", '"read"');
                const { doc, ids } = reviewedStudy();
                const noted = applyStudyOps(doc, [
                    putScoreOp(ids[2], cp(900), { pv: [best], depth: 20 }),
                ]);
                render(<Harness initialDoc={noted} initialNodeId={ids[2]} />);
                media.mockRestore();
                const row = document.querySelector("[data-study-band-verdict]")?.lastElementChild;
                expect(row?.textContent).toContain("次の一手");
                expect(drawn()).toEqual(colored ? ["primary"] : []);
                expect(row?.querySelector(".text-study-best") !== null).toBe(colored);
                expect(row?.querySelector("[data-arrow-swatch]") !== null).toBe(colored);
            },
        );

        it.each([
            ["stop", "最善だった手"],
            ["read", "次の一手"],
        ])("木の画面の帯も、盤の矢印がどちらの手かを言う（解析 %s）", (readMode, words) => {
            openBlunder(readMode);
            fireEvent.click(within(moveList()).getByRole("button", { name: "木で見る" }));
            const tree = screen.getByRole("dialog", { name: "変化の木" });
            const band = tree.querySelector("[data-study-band-results]");
            expect(band?.textContent).toContain(words);
        });

        it("「詰み」で調べている間は次の手を読まないので、指すべきだった手のままにする", () => {
            openBlunder("mate", {}, { mate: createMate() });
            expect(drawn()).toEqual(["review"]);
        });

        it("保存を止められている間は、解析を入れてあっても読まないので、指すべきだった手を出す", () => {
            openBlunder("read", {}, { locked: true });
            expect(drawn()).toEqual(["review"]);
        });

        it("印だけを出さない設定でも、矢印は指すべきだった手のまま変わらない", () => {
            openBlunder("stop", { showMoveVerdict: false });
            expect(document.querySelector("[data-verdict]")).toBeNull();
            expect(drawn()).toEqual(["review"]);
        });

        it.each([
            ["stop", ["review"]],
            ["read", []],
        ])(
            "候補手の矢印を出さない設定にしても、別の意味の矢印に替わらない（解析 %s）",
            (readMode, arrows) => {
                openBlunder(readMode, { showCandidateArrows: false });
                expect(drawn()).toEqual(arrows);
                expect(swatches()).toEqual([]);
            },
        );
    });

    it("設定で盤の印と矢印を両方消しても、見出しの判定は残る", () => {
        const { doc } = reviewedStudy();
        render(<Harness initialDoc={doc} />);
        fireEvent.keyDown(document, { key: "ArrowRight" });
        fireEvent.keyDown(document, { key: "ArrowRight" });
        fireEvent.click(screen.getByRole("button", { name: /^解析の設定/ }));
        fireEvent.click(
            screen.getByRole("switch", { name: "盤に悪手・疑問手の印を表示", checked: true }),
        );
        fireEvent.click(
            screen.getByRole("switch", { name: "盤に候補手の矢印を表示", checked: true }),
        );
        expect(document.querySelector("[data-verdict], [data-arrow]")).toBeNull();
        expect(verdict()?.textContent).toContain("悪手");
    });

    it("グラフの見出しの件数を押すと、その側のその判定の手へ移る", () => {
        const { doc } = reviewedStudy();
        render(<Harness initialDoc={doc} />);
        expect(screen.getByRole("button", { name: "先手の悪手 0 件、次へ移動" })).toHaveProperty(
            "disabled",
            true,
        );
        fireEvent.click(screen.getByRole("button", { name: "後手の悪手 1 件、次へ移動" }));
        expect(verdict()?.dataset.studyVerdict).toBe("blunder");
    });
});

describe("StudyWorkspaceView の駒を掴んで動かす操作", () => {
    const squareAt = (square: string, root: ParentNode = document) =>
        root.querySelector(`[data-square="${square}"]`) as Element;
    const ghost = () => document.querySelector(".z-drag");
    const setup = (props: Partial<HarnessProps> = {}) => {
        const { doc, ids } = createTestStudy();
        const onOps = vi.fn();
        render(
            <Harness
                initialDoc={doc}
                onOps={onOps}
                fetchLegalMoves={async () => ["7g7f", "5g5f", "8h2b", "8h2b+"]}
                {...props}
            />,
        );
        return { onOps, ids };
    };

    it("マスの上で離すと、押して指したときと同じく変化を足す", async () => {
        const { onOps, ids } = setup();
        const drop = await grabPiece(squareAt("5g"), squareAt("5f"));
        expect(ghost()?.querySelector("img")?.alt).toBe("先手の歩");
        await drop();
        expect(ghost()?.querySelector("img")).toBeNull();
        expect(onOps).toHaveBeenCalledExactlyOnceWith([
            { type: "addMoves", parentId: ids[0], moves: ["5g5f"] },
        ]);
        expect(currentMove()).toContain("☗5六歩(57)");
    });

    it("成れる手は成るかどうかを選び、Shift を押して離すと成る", async () => {
        const { onOps, ids } = setup();
        await dragPiece(squareAt("8h"), squareAt("2b"));
        expect(onOps).not.toHaveBeenCalled();
        // 選んでいる間は、ほかの駒を掴めない。
        await dragPiece(squareAt("5g"), squareAt("5f"));
        expect(onOps).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "成らない" }));
        expect(onOps).toHaveBeenLastCalledWith([
            { type: "addMoves", parentId: ids[0], moves: ["8h2b"] },
        ]);
        fireEvent.keyDown(document, { key: "ArrowLeft" });
        await dragPiece(squareAt("8h"), squareAt("2b"), { shiftKey: true });
        expect(onOps).toHaveBeenLastCalledWith([
            { type: "addMoves", parentId: ids[0], moves: ["8h2b+"] },
        ]);
    });

    it("指せない所で離すと理由を知らせ、手は足さない", async () => {
        const { onOps } = setup();
        await dragPiece(squareAt("5g"), squareAt("5d"));
        expect(screen.getByRole("alert").textContent).toContain("動かせません");
        expect(onOps).not.toHaveBeenCalled();
    });

    it("掴んでいる間にキーで局面を移ったら、離しても手を足さない", async () => {
        const { onOps } = setup();
        const drop = await grabPiece(squareAt("5g"), squareAt("5f"));
        fireEvent.keyDown(document, { key: "ArrowRight" });
        await drop();
        expect(onOps).not.toHaveBeenCalled();
        expect(currentMove()).toContain("☗7六歩(77)");
    });

    it.each([
        ["読み取り専用", { readOnly: true }],
        ["ログインが切れて編集を止めた", { locked: true }],
    ])("%sのノートでは掴めない", async (_, props) => {
        const { onOps } = setup(props);
        const drop = await grabPiece(squareAt("5g"), squareAt("5f"));
        expect(ghost()?.querySelector("img")).toBeNull();
        await drop();
        expect(onOps).not.toHaveBeenCalled();
    });

    it("「木で見る」の中の盤でも、掴んで変化を足せる", async () => {
        const { onOps, ids } = setup();
        fireEvent.click(within(moveList()).getByRole("button", { name: "木で見る" }));
        const dialog = screen.getByRole("dialog", { name: "変化の木" });
        await dragPiece(squareAt("5g", dialog), squareAt("5f", dialog));
        expect(onOps).toHaveBeenCalledExactlyOnceWith([
            { type: "addMoves", parentId: ids[0], moves: ["5g5f"] },
        ]);
    });
});

describe("StudyWorkspaceView の悪手の解き直し", () => {
    const squareAt = (square: string) =>
        document.querySelector<HTMLElement>(`[data-square="${square}"]`) as HTMLElement;
    const answer = () =>
        document.querySelector<HTMLElement>("[data-study-retry-answer]") as HTMLElement;
    const play = async (from: string, to: string) => {
        fireEvent.click(squareAt(from));
        await act(async () => {
            fireEvent.click(squareAt(to));
        });
    };
    const renderRetry = (
        props: Partial<
            Pick<
                HarnessProps,
                | "readOnly"
                | "onPlayFromPosition"
                | "analysis"
                | "fetchLegalMoves"
                | "mate"
                | "onExternal"
                | "locked"
            >
        > = {},
    ) => {
        const { doc, ids } = createTestStudy();
        const onOps = vi.fn();
        const view = (extra: Pick<HarnessProps, "locked"> = {}) => (
            <Harness
                initialDoc={applyStudyOps(doc, [
                    { type: "ensureLayer", spec: TEST_LAYER_SPEC, display: { label: "テスト" } },
                    putScoreOp(ids[0], cp(30), { pv: ["7g7f"] }),
                    putScoreOp(ids[1], cp(20), { pv: ["8c8d", "2g2f"] }),
                    putScoreOp(ids[2], cp(900), { pv: ["2g2f"] }),
                ])}
                onOps={onOps}
                fetchLegalMoves={async () => ["8c8d", "3c3d", "9c9d"]}
                onSaveImageFile={() => {}}
                {...props}
                {...extra}
            />
        );
        const { rerender } = render(view());
        fireEvent.click(screen.getByRole("button", { name: "悪手を解き直す" }));
        return { onOps, ids, setLocked: (locked: boolean) => rerender(view({ locked })) };
    };

    it("悪手の 1 手前へ移って最善手を伏せ、盤で指した手をノートに足さずに判定する", async () => {
        const { onOps } = renderRetry();
        expect(answer().textContent).toContain("後手のよりよい手");
        // 答えにつながる候補手の欄・帯・見出しの最善手は出さない。
        expect(screen.queryByRole("region", { name: "候補手" })).toBeNull();
        expect(document.querySelector("[data-study-verdict]")).toBeNull();
        expect(document.querySelector('[data-arrow="primary"]')).toBeNull();

        await play("3c", "3d");
        expect(answer().dataset.studyRetryAnswer).toBe("blunder");
        await play("9c", "9d");
        expect(answer().dataset.studyRetryAnswer).toBe("unknown");
        await play("8c", "8d");
        expect(answer().dataset.studyRetryAnswer).toBe("best");
        expect(answer().textContent).toMatch(/正解.*8四歩/);
        expect(onOps).not.toHaveBeenCalled();

        // 図にするのは、盤に出ている、答えの手を指した局面。
        fireEvent.click(screen.getByRole("button", { name: "局面図を画像にする" }));
        expect(screen.getByRole("img", { name: "局面図: 2手目 ☖8四歩まで" })).toBeTruthy();
        expect(screen.queryByRole("switch", { name: "評価値と最善手を載せる" })).toBeNull();
        fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

        fireEvent.click(screen.getByRole("button", { name: "次へ" }));
        expect(screen.getByText("1 問中 1 問正解")).toBeTruthy();
        fireEvent.click(screen.getAllByRole("button", { name: "解き直しを終える" })[0]);
        expect(screen.getByRole("region", { name: "候補手" })).toBeTruthy();
    });

    it("掴んで動かした手も答えとして受け取り、答えの局面では掴めない", async () => {
        const { onOps } = renderRetry();
        await dragPiece(squareAt("8c"), squareAt("8d"));
        expect(answer().dataset.studyRetryAnswer).toBe("best");
        await dragPiece(squareAt("7f"), squareAt("7e"));
        expect(document.querySelector(".z-drag img")).toBeNull();
        expect(answer().dataset.studyRetryAnswer).toBe("best");
        expect(onOps).not.toHaveBeenCalled();
    });

    it("正解した後の変化の木は、ログインが切れて盤が問題の局面に戻ると見出しも戻す", async () => {
        const { setLocked } = renderRetry();
        await play("8c", "8d");
        fireEvent.click(within(moveList()).getByRole("button", { name: "木で見る" }));
        const title = () =>
            screen.getByRole("dialog", { name: "変化の木" }).querySelector("output")?.textContent;
        expect(title()).toMatch(/^2手目 ☖8四歩/);
        setLocked(true);
        expect(title()).toMatch(/^1手目 ☗7六歩/);
    });

    it("答えを見た問題は正解に数えない。閲覧だけのノートでも解ける", async () => {
        renderRetry({ readOnly: true });
        fireEvent.click(screen.getByRole("button", { name: "答えを見る" }));
        expect(answer().textContent).toContain("8四歩");
        await play("8c", "8d");
        expect(answer().dataset.studyRetryAnswer).toBe("best");
        fireEvent.click(screen.getByRole("button", { name: "次へ" }));
        expect(screen.getByText("1 問中 0 問正解")).toBeTruthy();
    });

    it("答えの読み筋は別の盤のダイアログで見て、閉じると問題の局面のまま開いたボタンに戻る", async () => {
        renderRetry();
        fireEvent.click(screen.getByRole("button", { name: "答えを見る" }));
        const before = answer().textContent;
        const opener = screen.getByRole("button", { name: "読み筋を見る" });
        opener.focus();
        fireEvent.click(opener);
        const dialog = screen.getByRole("dialog", { name: /読み筋/ });
        fireEvent.keyDown(dialog, { key: "ArrowRight" });
        expect(dialog.textContent).toContain("1/2手");
        expect(answer().textContent).toBe(before);
        fireEvent.click(within(dialog).getByRole("button", { name: "閉じる" }));
        expect(screen.queryByRole("dialog")).toBeNull();
        await waitFor(() => expect(document.activeElement).toBe(opener));
    });

    it("正解した後の「ここから対局」は、盤に出している答えの局面から始める", async () => {
        const onPlayFromPosition = vi.fn();
        renderRetry({ onPlayFromPosition });
        await play("8c", "8d");
        fireEvent.click(screen.getByRole("button", { name: "ここから対局" }));
        const dialog = screen.getByRole("alertdialog");
        expect(dialog.textContent).toContain("2手目 ☖8四歩");
        const buttons = within(dialog).getAllByRole("button");
        fireEvent.click(buttons[buttons.length - 1]);
        expect(onPlayFromPosition).toHaveBeenCalledWith(
            expect.objectContaining({ moves: ["7g7f", "8c8d"] }),
        );
    });

    it("スマートフォンでは、全体の解析が終わった知らせから解き直しを始められる", () => {
        const { happyDOM } = window as unknown as import("happy-dom").Window;
        const original = { width: window.innerWidth, height: window.innerHeight };
        happyDOM.setViewport({ width: 375, height: 830 });
        try {
            const { doc, ids } = createTestStudy();
            const analyzed = applyStudyOps(doc, [
                { type: "ensureLayer", spec: TEST_LAYER_SPEC, display: { label: "テスト" } },
                putScoreOp(ids[0], cp(30), { pv: ["7g7f"] }),
                putScoreOp(ids[1], cp(20), { pv: ["8c8d", "2g2f"] }),
                putScoreOp(ids[2], cp(900), { pv: ["2g2f"] }),
            ]);
            const view = (analysis: HarnessProps["analysis"]) => (
                <Harness initialDoc={analyzed} analysis={analysis} />
            );
            const { rerender } = render(view(createAnalysis({ mode: "full" })));
            fireEvent.click(screen.getByRole("tab", { name: "候補手" }));
            expect(screen.queryByRole("button", { name: "悪手を解き直す" })).toBeNull();
            rerender(view(createAnalysis({ completedRuns: 1 })));
            const panel = within(screen.getByRole("region", { name: "候補手" }));
            expect(panel.getByText("全体の解析が終わりました")).toBeTruthy();
            fireEvent.click(panel.getByRole("button", { name: "悪手を解き直す" }));
            expect(answer().textContent).toContain("後手のよりよい手");
        } finally {
            happyDOM.setViewport(original);
        }
    });

    it("別の局面へ移ったら盤は普段どおりに戻り、問題へ戻れる", () => {
        renderRetry();
        fireEvent.keyDown(document, { key: "ArrowRight" });
        expect(answer().textContent).toBe("別の局面を開いています");
        // 悪手の判定は出しても、答えになる最善手は見出しと盤の矢印に出さない。
        expect(document.querySelector("[data-study-verdict]")?.textContent).not.toContain("最善");
        expect(document.querySelector('[data-arrow="review"]')).toBeNull();
        expect(screen.getByRole("region", { name: "候補手" })).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "問題に戻る" }));
        expect(screen.queryByRole("region", { name: "候補手" })).toBeNull();
        expect(answer().textContent).toContain("後手のよりよい手");
    });

    it("見出しへフォーカスを移すのは欄を切り替えたときだけで、局面を移っても奪わない", async () => {
        const heading = () => screen.getByRole("heading", { name: "解き直す" });
        renderRetry();
        await waitFor(() => expect(document.activeElement).toBe(heading()));

        const forward = screen.getAllByRole("button", { name: "1 手進む（→）" })[0];
        forward.focus();
        const kept = heading();
        fireEvent.click(forward);
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(heading()).toBe(kept);
        expect(document.activeElement).toBe(forward);

        fireEvent.click(screen.getByRole("button", { name: "問題に戻る" }));
        await waitFor(() => expect(document.activeElement).toBe(heading()));
    });

    it("問題の局面では読みを止め、別の局面へ移ると読み方のとおりに読む", async () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const cancel = vi.fn(async () => {});
        const startDeep = vi.fn(async () => {});
        renderRetry({ analysis: createAnalysis({ mode: null, cancel, startDeep }) });
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(startDeep).not.toHaveBeenCalled();
        fireEvent.keyDown(document, { key: "ArrowRight" });
        await waitFor(() => expect(startDeep).toHaveBeenCalledTimes(1));
        expect(cancel).not.toHaveBeenCalled();
    });

    it("読んでいる途中で問題を開いたら、その読みを止める", () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const cancel = vi.fn(async () => {});
        renderRetry({ analysis: createAnalysis({ mode: "deep", cancel }) });
        expect(cancel).toHaveBeenCalledTimes(1);
    });

    describe("合法手を調べ終わる前に離れたら、指した手を捨てる", () => {
        const promotionButtons = () => screen.queryAllByRole("button", { name: /^(成る|不成)/ });
        const end = () =>
            fireEvent.click(screen.getAllByRole("button", { name: "解き直しを終える" })[0]);
        const startPending = () => {
            let answerLegal = (_moves: string[]): void => {};
            const legalMoves = new Promise<string[]>((resolve) => {
                answerLegal = resolve;
            });
            const view = renderRetry({ fetchLegalMoves: () => legalMoves });
            fireEvent.click(squareAt("8c"));
            fireEvent.click(squareAt("8d"));
            const finish = () => act(async () => answerLegal(["8c8d", "8c8d+"]));
            return { ...view, finish };
        };

        it("離れなければ、成るかどうかを選ばせる", async () => {
            const { finish } = startPending();
            await finish();
            expect(promotionButtons().length).toBeGreaterThan(0);
        });

        it("ログインが切れている間に調べ終わっても、戻ったときに選択を出さない", async () => {
            const { finish, setLocked } = startPending();
            setLocked(true);
            await finish();
            setLocked(false);
            expect(promotionButtons()).toHaveLength(0);
        });

        it.each([
            { name: "解き直しを終えた", leave: end },
            {
                name: "終えて、すぐ始め直した",
                leave: () => {
                    end();
                    fireEvent.click(screen.getByRole("button", { name: "悪手を解き直す" }));
                },
            },
            {
                name: "別の局面へ移って、問題へ戻った",
                leave: () => {
                    fireEvent.keyDown(document, { key: "ArrowRight" });
                    fireEvent.click(screen.getByRole("button", { name: "問題に戻る" }));
                },
            },
            {
                name: "答えを見た",
                leave: () => fireEvent.click(screen.getByRole("button", { name: "答えを見る" })),
            },
        ])("$name", async ({ leave }) => {
            const { onOps, finish } = startPending();
            leave();
            await finish();
            expect(promotionButtons()).toHaveLength(0);
            expect(onOps).not.toHaveBeenCalled();
        });
    });

    it("成るかどうかを選ぶ間に、別の画面で問題の手が消えたら、選択を取りやめる", async () => {
        let applyRemote = (_ops: StudyOp[]): void => {};
        const { ids } = renderRetry({
            fetchLegalMoves: async () => ["8c8d", "8c8d+"],
            onExternal: (apply) => {
                applyRemote = apply;
            },
        });
        await play("8c", "8d");
        expect(screen.getByRole("button", { name: "成る" })).toBeTruthy();
        act(() => applyRemote([{ type: "deleteSubtree", nodeId: ids[2] }]));
        expect(screen.queryByRole("button", { name: "成る" })).toBeNull();
    });

    it("正解して盤が先へ進んでいる間はコメント欄をしまい、離れると書きかけのまま出す", async () => {
        renderRetry();
        fireEvent.click(screen.getByRole("button", { name: "コメントを開く" }));
        fireEvent.change(screen.getByRole("textbox", { name: "コメント" }), {
            target: { value: "書きかけ" },
        });
        await play("8c", "8d");
        expect(screen.queryByRole("textbox", { name: "コメント" })).toBeNull();
        expect(
            screen.getByRole<HTMLButtonElement>("button", { name: /^コメントを開く/ }).disabled,
        ).toBe(true);
        fireEvent.click(screen.getAllByRole("button", { name: "解き直しを終える" })[0]);
        expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "コメント" }).value).toBe(
            "書きかけ",
        );
    });

    it("最短手順を求めている間に問題を開いたら、その探索を止める", () => {
        const mate = createMate({ runningKind: "shortest", runningNodeId: "elsewhere" });
        renderRetry({ mate });
        expect(mate.stop).toHaveBeenCalled();
    });

    it("グラフにコメント欄を重ねたまま終えても、使えるボタンへフォーカスを移す", async () => {
        renderRetry();
        fireEvent.click(screen.getByRole("button", { name: "コメントを開く" }));
        await waitFor(() =>
            expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "コメント" })),
        );
        fireEvent.click(screen.getAllByRole("button", { name: "解き直しを終える" })[0]);
        await waitFor(() => {
            expect(document.activeElement?.closest("[data-study-read-mode]")).not.toBeNull();
        });
        expect(document.activeElement?.closest("[inert]")).toBeNull();
    });
});

describe("StudyWorkspaceView の読み筋", () => {
    const pv = ["8c8d", "2g2f", "8d8e"];
    const renderPv = (props: Partial<HarnessProps> = {}) => {
        const { doc, ids } = createTestStudy();
        const onOps = vi.fn();
        render(
            <Harness
                initialDoc={applyStudyOps(doc, [
                    { type: "ensureLayer", spec: TEST_LAYER_SPEC, display: { label: "テスト" } },
                    putScoreOp(ids[1], cp(30), { pv }),
                ])}
                initialNodeId={ids[1]}
                onOps={onOps}
                {...props}
            />,
        );
        return { onOps };
    };
    const openPv = () => {
        const opener = screen.getByRole("button", { name: "候補 1 の読み筋を盤で見る" });
        opener.focus();
        fireEvent.click(opener);
        return { opener, dialog: screen.getByRole("dialog", { name: /1手目を指した後の読み筋/ }) };
    };

    it("別の盤のダイアログで送り、主の盤・手数・棋譜は変えない", async () => {
        const { onOps } = renderPv();
        const main = document.querySelector("[data-study-workspace]") as HTMLElement;
        const { opener, dialog } = openPv();
        const before = main.innerHTML;
        expect(main.contains(dialog)).toBe(false);

        fireEvent.click(within(dialog).getByRole("button", { name: "読み筋を1手進む" }));
        expect(dialog.textContent).toContain("1/3手");
        fireEvent.keyDown(dialog, { key: "ArrowRight" });
        expect(dialog.textContent).toContain("2/3手");
        fireEvent.keyDown(dialog, { key: "End" });
        expect(dialog.textContent).toContain("3/3手");
        expect(main.innerHTML).toBe(before);

        fireEvent.click(within(dialog).getByRole("button", { name: "閉じる" }));
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(currentMove()).toContain("7六歩");
        expect(onOps).not.toHaveBeenCalled();
        await waitFor(() => expect(document.activeElement).toBe(opener));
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
        const recordButton = screen.getByRole("button", { name: /記録.*読み筋を盤で見る/ });
        recordButton.focus();
        fireEvent.click(recordButton);
        // 今の読みではなく、記録の最善手（☗2六歩）から再生する。
        const dialog = screen.getByRole("dialog", { name: /開始局面からの読み筋/ });
        expect(dialog.textContent).toContain("2六歩");
        // 閉じたら押したボタンに戻る。
        fireEvent.click(within(dialog).getByRole("button", { name: "閉じる" }));
        await waitFor(() => expect(document.activeElement).toBe(recordButton));
    });

    it.each([
        ["次の段で候補が入れ替わる", "next"],
        ["途中の候補が消える", "none"],
        ["読みが終わる", "done"],
    ])("分岐の確認を出している間に%sことがあっても、押したときの読み筋で作れる", (_, change) => {
        const { doc: base, ids } = createTestStudy([cp(120)]);
        const result = base.layers[0].results[ids[0]];
        const live = (line: string[] | null): Partial<StudyAnalysisController> => ({
            mode: "deep",
            live: {
                nodeId: ids[0],
                startedAt: 1,
                depth: 17,
                preview: line && {
                    ...result,
                    runId: "live",
                    depth: 17,
                    candidates: [{ ...result.candidates[0], pv: line }],
                },
            },
        });
        const onOps = vi.fn();
        const view = (analysis: Partial<StudyAnalysisController>) => (
            <Harness initialDoc={base} onOps={onOps} analysis={createAnalysis(analysis)} />
        );
        const { rerender } = render(view(live(["2g2f", "8c8d"])));
        fireEvent.click(
            screen.getByRole("button", { name: "途中の候補 1 の読み筋を変化として追加" }),
        );
        rerender(
            view(change === "next" ? live(["5g5f", "3c3d"]) : change === "none" ? live(null) : {}),
        );
        fireEvent.click(screen.getByRole("button", { name: "分岐を作る" }));
        expect(onOps).toHaveBeenCalledWith([
            { type: "addMoves", parentId: ids[0], moves: ["2g2f", "8c8d"] },
        ]);
    });

    it("候補手が次々に入れ替わる間に分岐を足すボタンを押すと、読みを止めて見えている候補手を変えず、閉じたら続きを読む", async () => {
        vi.useFakeTimers();
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc: base, ids } = createTestStudy([cp(120)]);
        const result = base.layers[0].results[ids[0]];
        const analysis = createAnalysis();
        const reading = (depth: number, line: string[]): StudyAnalysisController => ({
            ...analysis,
            mode: "deep",
            live: {
                nodeId: ids[0],
                startedAt: 1,
                depth,
                preview: {
                    ...result,
                    runId: "live",
                    depth,
                    candidates: [{ ...result.candidates[0], pv: line }],
                },
            },
        });
        const onOps = vi.fn();
        const view = (current: StudyAnalysisController) => (
            <Harness initialDoc={base} onOps={onOps} analysis={current} />
        );
        const shownRows = (): string[] =>
            [...document.querySelectorAll("[data-candidate-rank]")].map(
                (row) => row.textContent ?? "",
            );
        const { rerender } = render(view(reading(17, ["2g2f", "8c8d"])));
        await runReadingDecision();
        rerender(view(reading(18, ["7g7f", "3c3d"])));
        fireEvent.click(
            screen.getByRole("button", { name: "途中の候補 1 の読み筋を変化として追加" }),
        );
        const shown = shownRows();
        expect(shown[0]).toContain("7六歩");
        expect(screen.getByRole("alertdialog").textContent).toContain("7六歩");
        expect(analysis.cancel).toHaveBeenCalledTimes(1);

        // 止め終わるまでに届いた読みでは、見えている候補手を変えない。
        rerender(view(reading(19, ["5g5f", "8c8d"])));
        expect(shownRows()).toEqual(shown);
        const stopped = { ...analysis, continuableDeepNodeId: ids[0] };
        rerender(view(stopped));
        await runReadingDecision();
        expect(shownRows()).toEqual(shown);
        expect(analysis.continueDeep).not.toHaveBeenCalled();
        expect(analysis.startDeep).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));
        await runReadingDecision();
        expect(onOps).not.toHaveBeenCalled();
        expect(analysis.continueDeep).toHaveBeenCalled();
    });

    const pvStudy = () => {
        const { doc, ids } = createTestStudy();
        const ops: StudyOp[] = [
            { type: "ensureLayer", spec: TEST_LAYER_SPEC, display: { label: "テスト" } },
            putScoreOp(ids[0], cp(30), { pv: ["2g2f", "8c8d"] }),
        ];
        return { doc: applyStudyOps(doc, ops), ids };
    };
    it.each(["キャンセル", "分岐を作る"])(
        "全体の解析の途中に分岐を足すか確かめる間は解析を止め、「%s」で残りの局面から続ける",
        async (answer) => {
            vi.useFakeTimers();
            const { doc } = pvStudy();
            const analysis = createAnalysis();
            const view = (overrides: Partial<StudyAnalysisController>) => (
                <Harness initialDoc={doc} analysis={{ ...analysis, ...overrides }} />
            );
            const { rerender } = render(
                view({ mode: "full", progress: { completed: 1, total: 5 } }),
            );
            fireEvent.click(
                screen.getByRole("button", { name: "候補 1 の読み筋を変化として追加" }),
            );
            expect(analysis.cancel).toHaveBeenCalledTimes(1);
            rerender(view({}));
            await runReadingDecision();
            expect(analysis.startFull).not.toHaveBeenCalled();

            fireEvent.click(screen.getByRole("button", { name: answer }));
            await runReadingDecision();
            expect(analysis.startFull).toHaveBeenCalledTimes(1);
            expect(analysis.startFull).toHaveBeenLastCalledWith(
                expect.objectContaining({ resumed: true }),
            );
            expect(analysis.startDeep).not.toHaveBeenCalled();
        },
    );

    it("続けた全体の解析の準備中にもう一度確かめても、続きとして始める", async () => {
        const { doc } = pvStudy();
        const startFull = vi.fn((_options?: StudyFullStartOptions) => new Promise<void>(() => {}));
        const analysis = createAnalysis({ startFull });
        const view = (overrides: Partial<StudyAnalysisController>) => (
            <Harness initialDoc={doc} analysis={{ ...analysis, ...overrides }} />
        );
        const { rerender } = render(view({ mode: "full", progress: { completed: 1, total: 5 } }));
        for (const count of [1, 2]) {
            fireEvent.click(
                screen.getByRole("button", { name: "候補 1 の読み筋を変化として追加" }),
            );
            rerender(view({}));
            fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));
            expect(startFull).toHaveBeenCalledTimes(count);
            expect(startFull.mock.lastCall?.[0]?.resumed).toBe(true);
            rerender(view({ isPreparing: true, isPreparingFull: true }));
        }
    });

    it("足せない読み筋の知らせが出ている間に読み終えても、読み終えたと出す", async () => {
        vi.useFakeTimers();
        localStorage.setItem("shogi:studyReadMode", '"read"');
        localStorage.setItem("shogi:studyPassEnabled", "true");
        const { doc, ids } = createTestStudy();
        // 双方がパスを使い切った局面では、パスから始まる読み筋を足せない。
        const passes = Array.from({ length: STUDY_MAX_PASSES_PER_SIDE * 2 }, () => "pass");
        const last = passes.reduce((id, move) => studyChildNodeId(id, move), ids[0]);
        const analysis = createAnalysis();
        const view = (mode: StudyAnalysisController["mode"]) => (
            <Harness
                initialDoc={applyStudyOps(doc, [
                    { type: "ensureLayer", spec: TEST_LAYER_SPEC, display: { label: "テスト" } },
                    { type: "addMoves", parentId: ids[0], moves: passes },
                    putScoreOp(last, cp(30), { pv: ["pass"] }),
                ])}
                initialNodeId={last}
                analysis={{ ...analysis, mode }}
            />
        );
        const { rerender } = render(view(null));
        await runReadingDecision();
        rerender(view("deep"));
        fireEvent.click(screen.getByRole("button", { name: "候補 1 の読み筋を変化として追加" }));
        rerender(view(null));
        fireEvent.click(screen.getByRole("button", { name: "分岐を作る" }));
        await runReadingDecision();
        expect(analysis.startDeep).toHaveBeenCalledTimes(2);
        rerender(view("deep"));
        rerender(view(null));
        await runReadingDecision();
        screen.getByText("この読み筋は変化として追加できません");
        screen.getByText("この局面は読み終えました。局面を移ると読みます");
    });

    it("全体の解析の準備中に確かめたら、確認の画面で選んだ設定のまま始め直し、読みを割り込ませない", async () => {
        vi.useFakeTimers();
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = pvStudy();
        const finish: Array<() => void> = [];
        const startFull = vi.fn(
            (_options?: StudyFullStartOptions) =>
                new Promise<void>((resolve) => {
                    finish.push(resolve);
                }),
        );
        const analysis = createAnalysis({ startFull });
        const view = (overrides: Partial<StudyAnalysisController>) => (
            <Harness initialDoc={doc} analysis={{ ...analysis, ...overrides }} />
        );
        const { rerender } = render(view({}));
        await runReadingDecision();
        expect(analysis.startDeep).toHaveBeenCalledTimes(1);
        confirmFullAnalysis();
        rerender(view({ isPreparing: true, isPreparingFull: true }));
        const first = startFull.mock.calls[0][0];
        fireEvent.click(screen.getByRole("button", { name: "候補 1 の読み筋を変化として追加" }));
        expect(analysis.cancel).toHaveBeenCalledTimes(1);
        expect(first?.isWanted?.()).toBe(false);
        rerender(view({}));
        fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));
        expect(startFull).toHaveBeenCalledTimes(2);
        expect(startFull.mock.calls[1][0]?.draft).toEqual(first?.draft);
        expect(startFull.mock.calls[1][0]?.resumed).toBeFalsy();
        // 取りやめた開始が後から終わっても、始め直した方の準備中に読みを始めない。
        await act(async () => finish[0]());
        await runReadingDecision();
        expect(analysis.startDeep).toHaveBeenCalledTimes(1);
    });

    it.each([
        ["キャンセル", "stop", true],
        ["キャンセル", "read", true],
        ["分岐を作る", "stop", true],
        ["分岐を作る", "read", false],
    ] as const)(
        "最短手順の途中に分岐を足すか確かめる間は探索を止め、「%s」のあと読み方 %s なら続ける: %s",
        async (answer, readMode, resumes) => {
            vi.useFakeTimers();
            localStorage.setItem("shogi:studyReadMode", `"${readMode}"`);
            const { doc, ids } = pvStudy();
            const analysis = createAnalysis();
            const mate = createMate();
            const view = (overrides: Partial<StudyMateController>) => (
                <Harness initialDoc={doc} analysis={analysis} mate={{ ...mate, ...overrides }} />
            );
            const running = { runningNodeId: ids[0], runningKind: "shortest" } as const;
            const { rerender } = render(view(running));
            await runReadingDecision();
            fireEvent.click(
                screen.getByRole("button", { name: "候補 1 の読み筋を変化として追加" }),
            );
            expect(mate.stop).toHaveBeenCalledTimes(1);
            rerender(view({}));
            await runReadingDecision();
            expect(mate.startShortest).not.toHaveBeenCalled();
            expect(analysis.startDeep).not.toHaveBeenCalled();

            fireEvent.click(screen.getByRole("button", { name: answer }));
            if (resumes) {
                expect(mate.startShortest).toHaveBeenCalledWith(
                    expect.objectContaining({ id: ids[0] }),
                );
                rerender(view(running));
            }
            await runReadingDecision();
            expect(mate.startShortest).toHaveBeenCalledTimes(resumes ? 1 : 0);
            expect(analysis.startDeep).toHaveBeenCalledTimes(resumes ? 0 : 1);
        },
    );

    it("詰みを調べ直している途中に確かめたら、やめたあともう一度調べる", async () => {
        vi.useFakeTimers();
        localStorage.setItem("shogi:studyReadMode", '"mate"');
        const { doc, ids } = pvStudy();
        const mate = createMate();
        const done: StudyMateState = {
            status: "done",
            mate: { kind: "mate", pv: ["2g2f"] },
            mateMs: 1,
            threat: null,
            threatMs: null,
        };
        const view = (overrides: Partial<StudyMateController>) => (
            <Harness initialDoc={doc} mate={{ ...mate, ...overrides }} />
        );
        const { rerender } = render(view({}));
        await runReadingDecision();
        expect(mate.start).toHaveBeenCalledTimes(1);
        rerender(
            view({
                runningNodeId: ids[0],
                runningKind: "mate",
                results: new Map([
                    [
                        ids[0],
                        {
                            status: "running",
                            phase: "mate",
                            nodes: 1,
                            elapsedMs: 1,
                            previous: done,
                        },
                    ],
                ]),
            }),
        );
        fireEvent.click(screen.getByRole("button", { name: "詰み手順を変化として追加" }));
        await runReadingDecision();
        expect(mate.stop).toHaveBeenCalled();
        rerender(view({ results: new Map([[ids[0], done]]) }));
        fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));
        await runReadingDecision();
        expect(mate.start).toHaveBeenCalledTimes(2);
    });

    it("開いただけでは手が進まない", () => {
        vi.useFakeTimers();
        try {
            renderPv();
            const { dialog } = openPv();
            act(() => vi.advanceTimersByTime(5000));
            expect(within(dialog).getByText(/^0\/\d+手$/)).toBeTruthy();
        } finally {
            vi.useRealTimers();
        }
    });

    it("スマートフォンでは、候補手の行や帯に触れても読み筋を開かず、局面も変えない", () => {
        const { happyDOM } = window as unknown as import("happy-dom").Window;
        const original = { width: window.innerWidth, height: window.innerHeight };
        happyDOM.setViewport({ width: 375, height: 830 });
        try {
            const { onOps } = renderPv();
            const row = document.querySelector<HTMLElement>("[data-candidate-rank]") as HTMLElement;
            fireEvent.click(row);
            fireEvent.click(within(row).getByText(/8四歩/));
            const band = document.querySelector<HTMLElement>(
                "[data-study-analysis-band]",
            ) as HTMLElement;
            expect(within(band).queryByRole("button", { name: /読み筋を盤で見る/ })).toBeNull();
            expect(screen.queryByRole("dialog")).toBeNull();
            expect(onOps).not.toHaveBeenCalled();
        } finally {
            happyDOM.setViewport(original);
        }
    });

    it("分岐のボタンは確かめてから足す。やめると足さない", () => {
        const { onOps } = renderPv();
        const opener = screen.getByRole("button", { name: "候補 1 の読み筋を変化として追加" });
        fireEvent.click(opener);
        expect(screen.getByText("分岐を作りますか？")).toBeTruthy();
        expect(onOps).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));
        expect(screen.queryByText("分岐を作りますか？")).toBeNull();
        expect(onOps).not.toHaveBeenCalled();

        fireEvent.click(opener);
        fireEvent.click(screen.getByRole("button", { name: "分岐を作る" }));
        expect(onOps).toHaveBeenCalledWith([
            { type: "addMoves", parentId: expect.any(String), moves: pv },
        ]);
        expect(currentMove()).toContain("8四歩");
    });
});

describe("StudyWorkspaceView の局面図の画像", () => {
    const openDiagram = () => {
        const opener = screen.getByRole("button", { name: "局面図を画像にする" });
        fireEvent.click(opener);
        return opener;
    };
    const stubCanvas = (context: unknown) => {
        vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as null);
        vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) =>
            done(new Blob(["png"], { type: "image/png" })),
        );
    };
    /** 駒の画像を読み終えて、図を描き終えるまで待つ。 */
    const waitForDrawn = (name: string) =>
        waitFor(() =>
            expect(screen.getByRole<HTMLButtonElement>("button", { name }).disabled).toBe(false),
        );
    const drawable = () => new Proxy({}, { get: () => () => {}, set: () => true });
    beforeEach(() => {
        vi.stubGlobal(
            "Image",
            class {
                decode = () => Promise.resolve();
            },
        );
    });
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it("コピーが終わる前に評価値を載せたら、前の図の「コピーしました」を出さない", async () => {
        const { doc, ids } = createTestStudy();
        const analyzed = applyStudyOps(doc, [
            { type: "ensureLayer", spec: TEST_LAYER_SPEC, display: { label: "テスト" } },
            putScoreOp(ids[1], cp(30), { pv: ["8c8d"] }),
        ]);
        stubCanvas(drawable());
        vi.stubGlobal("ClipboardItem", class {});
        const finish: (() => void)[] = [];
        const write = () => new Promise<void>((resolve) => finish.push(resolve));
        vi.stubGlobal("navigator", { ...navigator, clipboard: { write } });
        render(<Harness initialDoc={analyzed} initialNodeId={ids[1]} onSaveImageFile={() => {}} />);
        openDiagram();
        await waitForDrawn("画像をコピー");
        const copy = screen.getByRole("button", { name: "画像をコピー" });
        fireEvent.click(copy);
        const evaluation = screen.getByRole("switch", { name: "評価値と最善手を載せる" });
        fireEvent.click(evaluation);
        fireEvent.click(evaluation);
        await act(async () => finish[0]());
        expect(screen.queryByText("コピーしました")).toBeNull();
        fireEvent.click(copy);
        await act(async () => finish[1]());
        expect(screen.getByText("コピーしました")).toBeTruthy();
    });

    it("いまの局面の図を保存し、閉じると開いたボタンへ戻る。評価値は選んだときだけ載せる", async () => {
        const { doc, ids } = createTestStudy();
        const analyzed = applyStudyOps(doc, [
            { type: "ensureLayer", spec: TEST_LAYER_SPEC, display: { label: "テスト" } },
            putScoreOp(ids[1], cp(30), { pv: ["8c8d"] }),
        ]);
        stubCanvas(drawable());
        const onSaveImageFile = vi.fn();
        render(
            <Harness
                initialDoc={analyzed}
                initialNodeId={ids[1]}
                onSaveImageFile={onSaveImageFile}
            />,
        );
        const opener = openDiagram();
        expect(screen.getByRole("img", { name: "局面図: 1手目 ☗7六歩まで" })).toBeTruthy();
        expect(
            screen.getByRole("switch", { name: "評価値と最善手を載せる", checked: false }),
        ).toBeTruthy();
        await waitForDrawn("画像を保存");
        fireEvent.click(screen.getByRole("button", { name: "画像を保存" }));
        await waitFor(() =>
            expect(onSaveImageFile).toHaveBeenCalledWith({
                fileName: "テストのノート_1.png",
                blob: expect.any(Blob),
            }),
        );
        fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
        await waitFor(() => expect(document.activeElement).toBe(opener));
    });

    it("互角の評価値は、符号を付けずに 0 と書く", async () => {
        const drawn: unknown[] = [];
        const record = (text: unknown) => drawn.push(text);
        stubCanvas(
            new Proxy(
                {},
                { get: (_, key) => (key === "fillText" ? record : () => {}), set: () => true },
            ),
        );
        const { doc, ids } = createTestStudy();
        const analyzed = applyStudyOps(doc, [
            { type: "ensureLayer", spec: TEST_LAYER_SPEC, display: { label: "テスト" } },
            putScoreOp(ids[1], cp(0), { pv: ["8c8d"] }),
        ]);
        render(<Harness initialDoc={analyzed} initialNodeId={ids[1]} onSaveImageFile={vi.fn()} />);
        openDiagram();
        fireEvent.click(screen.getByRole("switch", { name: "評価値と最善手を載せる" }));
        await waitFor(() => expect(drawn).toContain("評価値 0　最善手 ☖8四歩"));
    });

    it("駒の画像を読めなかったら、駒の欠けた画像を保存させない", async () => {
        stubCanvas(drawable());
        vi.stubGlobal(
            "Image",
            class {
                decode = () => Promise.reject(new Error("読めない"));
            },
        );
        render(<Harness initialDoc={createTestStudy().doc} onSaveImageFile={vi.fn()} />);
        openDiagram();
        expect(await screen.findByText("画像を作れませんでした")).toBeTruthy();
        expect(screen.getByRole<HTMLButtonElement>("button", { name: "画像を保存" }).disabled).toBe(
            true,
        );
    });

    it("図を描けなかったら、空の画像を保存させない", async () => {
        stubCanvas(null);
        render(<Harness initialDoc={createTestStudy().doc} onSaveImageFile={vi.fn()} />);
        openDiagram();
        expect(await screen.findByText("画像を作れませんでした")).toBeTruthy();
        expect(screen.getByRole<HTMLButtonElement>("button", { name: "画像を保存" }).disabled).toBe(
            true,
        );
    });

    it("コピーも保存もできない環境では、入口を出さない", () => {
        vi.stubGlobal("ClipboardItem", undefined);
        render(<Harness initialDoc={createTestStudy().doc} />);
        expect(screen.queryByRole("button", { name: "局面図を画像にする" })).toBeNull();
    });
});

describe("StudyWorkspaceView の盤の矢印", () => {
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
        expect(screen.queryByRole("switch", { name: "盤に候補手の矢印を表示" })).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: /^解析の設定/ }));
        fireEvent.click(
            screen.getByRole("switch", { name: "盤に候補手の矢印を表示", checked: true }),
        );
        expect(arrows()).toHaveLength(0);
        expect(JSON.parse(localStorage.getItem("shogi-display-settings") ?? "{}")).toMatchObject({
            showCandidateArrows: false,
        });
        fireEvent.click(
            screen.getByRole("switch", { name: "盤に候補手の矢印を表示", checked: false }),
        );
        expect(arrows()).toHaveLength(1);
    });

    it("その局面で指せない候補は、行にも矢印にも出さず、内部の座標の書き方も見せない", () => {
        const { doc, ids } = createTestStudy();
        const put = putScoreOp(ids[0], cp(30));
        const candidates = [["3h2h"], ["7g7f", "3c3d", "P*5e"], ["5e5d"]].map((pv, index) => ({
            rank: index + 1,
            score: cp(30 - index * 10),
            depth: 15,
            seldepth: null,
            pv,
        }));
        const analyzed = applyStudyOps(doc, [
            { type: "ensureLayer", spec: TEST_LAYER_SPEC, display: { label: "テスト" } },
            { ...put, result: { ...put.result, candidates } },
        ]);
        const { container } = render(<Harness initialDoc={analyzed} />);
        const rows = document.querySelectorAll("[data-candidate-rank]");
        expect(rows).toHaveLength(1);
        expect(rows[0]?.textContent).toMatch(/^11位☗7六歩\(77\)\+20.*☖3四歩\(33\)$/);
        expect(rows[0]?.querySelector('[data-arrow-swatch="primary"]')).not.toBeNull();
        expect(document.querySelectorAll("[data-arrow]")).toHaveLength(1);
        expect(container.textContent).not.toMatch(/[1-9][a-i][1-9][a-i]|[A-Z]\*[1-9][a-i]/);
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

        expect(screen.queryByRole("switch", { name: "盤に候補手の矢印を表示" })).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: /^解析の設定/ }));
        fireEvent.click(
            screen.getByRole("switch", { name: "盤に候補手の矢印を表示", checked: true }),
        );

        expect(JSON.parse(localStorage.getItem("shogi-display-settings") ?? "{}")).toMatchObject({
            enableSound: false,
            showCandidateArrows: false,
        });
    });
});

describe("StudyWorkspaceView の候補手と解析の操作", () => {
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
        expect(
            within(screen.getByRole("region", { name: "候補手" })).getByText("未解析"),
        ).toBeTruthy();
        expect(screen.queryByText("この局面はまだ解析していません。")).toBeNull();
    });

    it("選んだ AI の局面がすべて解析済みでも、時間を変えて解析し直せるよう「全体を解析」を残す", () => {
        render(<Harness initialDoc={createTestStudy([cp(0), cp(1), cp(2), cp(3), cp(4)]).doc} />);
        expect(within(openFullAnalysisDialog()).getByRole("note").textContent).toContain(
            "全部の局面を解析済みです",
        );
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

        expect(screen.getByText("全体を解析中（2 / 5 局面）")).toBeTruthy();
        expect(screen.getAllByRole("button", { name: "止める" })).toHaveLength(1);
        expect(screen.queryByRole("button", { name: "全体を解析" })).toBeNull();
        const graph = screen.getByRole("region", { name: "評価値グラフ" });
        fireEvent.click(within(graph).getByRole("button", { name: "止める" }));
        expect(analysis.cancel).toHaveBeenCalledTimes(1);
        // 全体の解析の間は、読み方の「パス」を選べない。
        expect(readModeButton("パス").disabled).toBe(true);
    });

    it("PC の候補手欄で、この局面の最善手と今の読みを確認できる", () => {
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
        expect(band.children).toHaveLength(2);
        expect(band.textContent).toMatch(/^次の一手記録☗2六歩/);
        expect(band.textContent).toContain("+120");
        expect(within(panel).getByRole("region", { name: "今の読み" })).toBeTruthy();
    });

    it("読んでいる間の候補手の欄は今の読みだけを出し、それより深い記録は欄の上の帯に出す", () => {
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
            "read",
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
        fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));
        expect(graphPoints()).toEqual(expectedPoints);
        expect(panel.queryByText("+321")).toBeNull();
        fireEvent.click(navigation().getByRole("button", { name: "1 手戻る（←）" }));
        fireEvent.click(panel.getByRole("button", { name: "止める" }));
        expect(analysis.cancel).toHaveBeenCalledOnce();
    });

    it("以前「自動で読む」を入れていた端末は、読み方を「読む」から始める", () => {
        localStorage.setItem("shogi:studyAutoAnalyze", "true");
        render(<Harness initialDoc={createTestStudy().doc} />);
        expect(isSelected(readModeButton("読む"))).toBe(true);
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

    it("解析を切ったまま詰みを選べ、切に戻しても読み方が残る", async () => {
        useReadingTimers();
        const mate = createMate();
        render(<Harness initialDoc={createTestStudy().doc} mate={mate} />);
        const follow = screen.getByRole("switch", { name: "解析" });
        fireEvent.click(readModeButton("詰み"));
        await runReadingDecision();
        expect(follow.getAttribute("aria-checked")).toBe("false");
        expect(mate.start).not.toHaveBeenCalled();
        fireEvent.click(follow);
        await runReadingDecision();
        expect(mate.start).toHaveBeenCalledTimes(1);
        fireEvent.click(follow);
        await runReadingDecision();
        expect(isSelected(readModeButton("詰み"))).toBe(true);
        expect(localStorage.getItem("shogi:studyReadMode")).toBe('"stop-mate"');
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
        selectAndStartReading("詰み");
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
        await waitFor(() =>
            expect(analysis.startDeep).toHaveBeenCalledWith(doc.tree.rootId, expect.anything()),
        );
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
        selectAndStartReading("読む");
        expect(options?.isWanted?.()).toBe(false);
    });

    it("読む間に全体を解析を始めても「読む」は入ったままで、終わったら同じ局面の続きを読む", async () => {
        useReadingTimers();
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy();
        const startFull = vi.fn(async () => {});
        const startDeep = vi.fn(async () => {});
        const at = (overrides: Partial<StudyAnalysisController>) => (
            <Harness
                initialDoc={doc}
                analysis={createAnalysis({ startFull, startDeep, ...overrides })}
            />
        );
        const live = { nodeId: doc.tree.rootId, depth: 18, startedAt: null, preview: null };
        const view = render(at({}));
        await runReadingDecision();
        expect(startDeep).toHaveBeenCalledTimes(1);
        view.rerender(at({ mode: "deep", live }));

        const dialog = openFullAnalysisDialog();
        expect(within(dialog).getByRole("note").textContent).toBe(
            "いまの局面の解析は休み、全体の解析が終わると続きを読みます。",
        );
        fireEvent.click(within(dialog).getByRole("button", { name: "5 局面を解析する" }));
        expect(startFull).toHaveBeenCalledTimes(1);
        view.rerender(at({ mode: "full", progress: { completed: 1, total: 5 } }));
        await runReadingDecision();
        expect(isSelected(readModeButton("停止"))).toBe(false);
        expect(localStorage.getItem("shogi:studyReadMode")).toBe('"read"');
        expect(startDeep).toHaveBeenCalledTimes(1);

        view.rerender(at({ completedRuns: 1 }));
        await runReadingDecision();
        expect(startDeep).toHaveBeenCalledTimes(2);
        expect(startDeep).toHaveBeenLastCalledWith(doc.tree.rootId, expect.anything());
    });

    it("全体の解析を始めている途中は読み直さず、始められずに終わったら続きを読む", async () => {
        useReadingTimers();
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy();
        let finishStart = (): void => {};
        const startFull = vi.fn(
            () =>
                new Promise<void>((resolve) => {
                    finishStart = resolve;
                }),
        );
        const analysis = createAnalysis({ startFull });
        const view = render(<Harness initialDoc={doc} analysis={analysis} />);
        await runReadingDecision();
        expect(analysis.startDeep).toHaveBeenCalledTimes(1);
        confirmFullAnalysis();
        view.rerender(<Harness initialDoc={doc} analysis={{ ...analysis }} />);
        await runReadingDecision();
        expect(analysis.startDeep).toHaveBeenCalledTimes(1);
        await act(async () => finishStart());
        await runReadingDecision();
        expect(analysis.startDeep).toHaveBeenCalledTimes(2);
        expect(isSelected(readModeButton("停止"))).toBe(false);
    });

    it("解析を切ってあれば、全体の解析が終わっても開いている局面を読み始めない", async () => {
        useReadingTimers();
        const { doc } = createTestStudy();
        const analysis = createAnalysis();
        const view = render(
            <Harness initialDoc={doc} analysis={createAnalysis({ mode: "full" })} />,
        );
        view.rerender(<Harness initialDoc={doc} analysis={analysis} />);
        await runReadingDecision();
        expect(analysis.startDeep).not.toHaveBeenCalled();
    });

    it("AI のダウンロードを断ると解析のスイッチが切れ、手を進めても確認を開き直さない", async () => {
        useReadingTimers();
        const { doc } = createTestStudy();
        const analysis = createAnalysis({
            startDeep: vi.fn(async (_id: string, options?: StudyDeepStartOptions) => {
                options?.onDeclined?.();
            }),
        });
        render(<Harness initialDoc={doc} analysis={analysis} />);
        selectAndStartReading("読む");
        await runReadingDecision();
        expect(analysis.startDeep).toHaveBeenCalledTimes(1);
        expect(isSelected(readModeButton("停止"))).toBe(true);
        expect(localStorage.getItem("shogi:studyReadMode")).toBe('"stop"');
        fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));
        await runReadingDecision();
        expect(analysis.startDeep).toHaveBeenCalledTimes(1);
        // もう一度入れれば、1 回で確認へ進む。
        selectAndStartReading("読む");
        await runReadingDecision();
        expect(analysis.startDeep).toHaveBeenCalledTimes(2);
    });

    it.each(["解析中", "準備中"])("別のタブで自動で読むを切ったら、%s の読みを止める", (phase) => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy();
        const analysis = createAnalysis(
            phase === "準備中"
                ? { isPreparing: true }
                : {
                      mode: "deep",
                      live: {
                          nodeId: doc.tree.rootId,
                          depth: 18,
                          startedAt: null,
                          preview: null,
                      },
                  },
        );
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
        expect(within(panel).getByText("記録（深さ 15）・AI を準備しています…")).toBeTruthy();
        expect(panel.textContent).toContain("+120");
    });

    it("読み終えた局面で「停止」から「読む」に選び直したら、読み終えた知らせを消す", async () => {
        useReadingTimers();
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
        await runReadingDecision();
        const finished = { ...reading, mode: null, live: null, continuableDeepNodeId: null };
        rerender(<Harness initialDoc={doc} analysis={finished} />);
        await runReadingDecision();
        screen.getByText("この局面は読み終えました。局面を移ると読みます");
        expect(reading.startDeep).not.toHaveBeenCalled();
        expect(reading.continueDeep).not.toHaveBeenCalled();
        fireEvent.click(readModeButton("停止"));
        selectAndStartReading("読む");
        expect(screen.queryByText("この局面は読み終えました。局面を移ると読みます")).toBeNull();
        await runReadingDecision();
        expect(reading.startDeep).toHaveBeenCalledWith(doc.tree.rootId, expect.anything());
    });

    it("読み直しを確定すると、新しい候補手数で同じ局面を読み始める", async () => {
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
                layer: createStudyLayerRef(TEST_LAYER_SPEC, { label: "RAMU" }, "read"),
            },
        });
        render(<ReadingSettingsHarness doc={doc} reading={reading} start={start} />);
        fireEvent.click(screen.getByRole("button", { name: /^解析の設定/ }));
        fireEvent.click(
            within(screen.getByRole("group", { name: "候補手の数" })).getByRole("button", {
                name: "5",
            }),
        );
        expect(screen.getByRole("alertdialog").textContent).toContain(
            "ここまでの値は保存されています。",
        );
        expect(start).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "読み直す" }));
        const expected = { settings: expect.objectContaining({ deepMultiPv: 5 }) };
        await waitFor(() =>
            expect(start).toHaveBeenCalledWith(doc.tree.rootId, expect.objectContaining(expected)),
        );
        expect(start).toHaveBeenCalledTimes(1);
    });

    it.each(["局面の移動", "全体の解析の準備開始", "最短手順の探索開始", "編集のロック"])(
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
                    layer: createStudyLayerRef(TEST_LAYER_SPEC, { label: "RAMU" }, "read"),
                },
            });
            const { rerender } = render(<Harness initialDoc={doc} analysis={reading} />);
            const next = navigation().getByRole("button", { name: "1 手進む（→）" });
            fireEvent.click(screen.getByRole("button", { name: /^解析の設定/ }));
            fireEvent.click(
                within(screen.getByRole("group", { name: "候補手の数" })).getByRole("button", {
                    name: "5",
                }),
            );
            expect(screen.getByRole("alertdialog")).toBeTruthy();
            if (action === "局面の移動") fireEvent.click(next);
            else if (action === "全体の解析の準備開始") {
                rerender(
                    <Harness
                        initialDoc={doc}
                        analysis={{ ...reading, isPreparing: true, isPreparingFull: true }}
                    />,
                );
            } else if (action === "最短手順の探索開始") {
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
            } else rerender(<Harness initialDoc={doc} locked analysis={reading} />);
            await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
            expect(reading.form.onSettingsChange).not.toHaveBeenCalled();
        },
    );

    it("読むを入れたまま読み終えたら、候補手の数の変更だけで同じ局面を読み直す", async () => {
        useReadingTimers();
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
        await runReadingDecision();
        rerender(
            <ReadingSettingsHarness
                doc={doc}
                reading={{ ...reading, mode: null, live: null }}
                start={start}
            />,
        );
        await runReadingDecision();
        screen.getByText("この局面は読み終えました。局面を移ると読みます");
        fireEvent.click(screen.getByRole("button", { name: /^解析の設定/ }));
        fireEvent.click(
            within(screen.getByRole("group", { name: "候補手の数" })).getByRole("button", {
                name: "5",
            }),
        );
        expect(screen.queryByRole("alertdialog")).toBeNull();
        await runReadingDecision();
        expect(start).toHaveBeenCalledWith(
            doc.tree.rootId,
            expect.objectContaining({ settings: expect.objectContaining({ deepMultiPv: 5 }) }),
        );
    });

    it("自動で読む間に解析エンジンが変わって読みが止まったら、読み終えたことにせず読み直す", async () => {
        useReadingTimers();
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
        await runReadingDecision();
        // エンジンが変わり、そのあとの描画で読みが手放されて止まる。
        const switched = { ...reading, form: { ...reading.form, engineId: "other" } };
        rerender(<Harness initialDoc={doc} analysis={switched} />);
        const released = { ...switched, mode: null, live: null, continuableDeepNodeId: null };
        rerender(<Harness initialDoc={doc} analysis={released} />);
        await runReadingDecision();
        expect(reading.startDeep).toHaveBeenCalledWith(doc.tree.rootId, expect.anything());
        expect(screen.queryByText("この局面は読み終えました。局面を移ると読みます")).toBeNull();
    });

    it("自動で読むで読み終えて止まったあとに解析エンジンが変わったら、新しいエンジンで読み直す", async () => {
        useReadingTimers();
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
        await runReadingDecision();
        const finished = { ...reading, mode: null, live: null, continuableDeepNodeId: null };
        rerender(<Harness initialDoc={doc} analysis={finished} />);
        await runReadingDecision();
        screen.getByText("この局面は読み終えました。局面を移ると読みます");
        const switched = { ...finished, form: { ...finished.form, engineId: "other" } };
        rerender(<Harness initialDoc={doc} analysis={switched} />);
        await runReadingDecision();
        expect(reading.startDeep).toHaveBeenCalledWith(doc.tree.rootId, expect.anything());
    });

    it("「停止」にして止め終わる前に「読む」に戻したら、止めた読みを読み終えたことにせず読み直す", async () => {
        useReadingTimers();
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
        await runReadingDecision();
        fireEvent.click(readModeButton("停止"));
        selectAndStartReading("読む");
        await runReadingDecision();
        // 1 回だけの読み（Desktop）は、止めると続きを読めない。
        await act(async () => {
            finishCancel();
        });
        const stopped = { ...reading, mode: null, live: null, continuableDeepNodeId: null };
        rerender(<Harness initialDoc={doc} analysis={stopped} />);
        await runReadingDecision();
        expect(reading.startDeep).toHaveBeenCalledWith(doc.tree.rootId, expect.anything());
        expect(screen.queryByText("この局面は読み終えました。局面を移ると読みます")).toBeNull();
    });

    it("「詰み」を選んだまま局面を移ると、移った先の詰みを探し、調べ終えた局面は調べ直さない", async () => {
        useReadingTimers();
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
        selectAndStartReading("詰み");
        await runReadingDecision();
        expect(mate.start).toHaveBeenCalledWith(expect.objectContaining({ id: doc.tree.rootId }));
        // 1 手目は調べ終えているので、調べ直さない。
        fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));
        await runReadingDecision();
        expect(mate.start).toHaveBeenCalledTimes(1);
        fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));
        await runReadingDecision();
        expect(mate.start).toHaveBeenLastCalledWith(expect.objectContaining({ id: ids[2] }));
        // 探し終えても読み方は「詰み」のまま。
        expect(isSelected(readModeButton("詰み"))).toBe(true);
    });

    it("全体の解析が完了し、残りが0件でもグラフで結果を読める", () => {
        const { doc } = createTestStudy([cp(0), cp(1), cp(2), cp(3), cp(4)]);
        const view = render(
            <Harness initialDoc={doc} analysis={createAnalysis({ mode: "full" })} />,
        );
        const graph = within(graphRegion());
        graph.getByRole("button", { name: "止める" }).focus();
        view.rerender(
            <Harness
                initialDoc={doc}
                analysis={createAnalysis({
                    completedRuns: 1,
                    fullOutcome: { kind: "completed", detail: "全体の解析が終わりました" },
                })}
            />,
        );
        expect(document.activeElement).toBe(graph.getByRole("button", { name: "全体を解析" }));
        const result = graph.getByRole("button", { name: /全体の解析.*完了/ });
        fireEvent.click(result);
        expect(screen.getByText("全体の解析が終わりました")).toBeTruthy();
    });

    it("中断・失敗の後は停止と同じ場所で再開でき、失敗の詳細を開き直せる", async () => {
        const { doc } = createTestStudy();
        const running = createAnalysis({ mode: "full" });
        const view = render(<Harness initialDoc={doc} analysis={running} />);
        const graph = within(graphRegion());
        const stop = graph.getByRole("button", { name: "止める" });
        stop.focus();
        fireEvent.click(stop);
        view.rerender(
            <Harness
                initialDoc={doc}
                analysis={createAnalysis({
                    fullOutcome: { kind: "interrupted", detail: "全体の解析を止めました。" },
                })}
            />,
        );
        expect(document.activeElement).toBe(graph.getByRole("button", { name: "全体を解析" }));
        expect(graph.getByRole("button", { name: /中断/ })).toBeTruthy();
        view.rerender(<Harness initialDoc={doc} analysis={running} />);
        expect(graph.queryByRole("button", { name: /中断/ })).toBeNull();
        view.rerender(
            <Harness
                initialDoc={doc}
                analysis={createAnalysis({ fullOutcome: { kind: "failed", detail: "失敗の詳細" } })}
            />,
        );
        const failed = graph.getByRole("button", { name: /一部失敗/ });
        fireEvent.click(failed);
        expect(screen.getByText("失敗の詳細")).toBeTruthy();
        fireEvent.keyDown(document, { key: "Escape" });
        await waitFor(() => expect(screen.queryByText("失敗の詳細")).toBeNull());
        fireEvent.click(graph.getByRole("button", { name: "全体を解析" }));
        expect(screen.getByRole("dialog")).toBeTruthy();
    });

    it("候補手の欄には読み方、パス、解析スイッチを分け、調べる前に詰みの見出しを出さない", () => {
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
        fireEvent.click(
            within(screen.getByRole("dialog")).getByRole("button", { name: "キャンセル" }),
        );
        selectAndStartReading("読む");
        await waitFor(() =>
            expect(analysis.startDeep).toHaveBeenCalledWith(doc.tree.rootId, expect.anything()),
        );
        expect(mate.stop).toHaveBeenCalled();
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
        expect(within(candidates).queryByText("なし")).toBeNull();
        fireEvent.click(readModeButton("詰み", candidates));
        within(candidates).getByText("なし");
        expect(candidates.textContent).toContain("3手目：詰みを調べ中（4 / 10 秒）");
        fireEvent.click(within(candidates).getByRole("button", { name: "止める" }));
        expect(mate.stop).toHaveBeenCalledTimes(1);
        fireEvent.click(within(candidates).getByRole("button", { name: "その局面へ" }));
        expect(currentMove()).toContain("☗2六歩(27)");
    });

    it("別の局面を読んでいる間に「詰み」を選ぶと、その読みが止まってから詰みを探す", async () => {
        useReadingTimers();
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
        selectAndStartReading("詰み");
        await runReadingDecision();
        expect(mate.start).not.toHaveBeenCalled();
        view.rerender(<Harness initialDoc={doc} analysis={createAnalysis()} mate={mate} />);
        await runReadingDecision();
        expect(mate.start).toHaveBeenCalledWith(expect.objectContaining({ id: doc.tree.rootId }));
    });

    it("別の局面で詰みを調べている間に「詰み」を選ぶと、この局面に切り替える", async () => {
        const { doc, ids } = createTestStudy();
        const mate = createMate({ runningNodeId: ids[3] });
        render(<Harness initialDoc={doc} mate={mate} />);
        selectAndStartReading("詰み");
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
        fireEvent.click(readModeButton("詰み", candidates));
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

    it("全体解析中はモードを切り替えず、理由を開いても解析を止めない", () => {
        localStorage.setItem("shogi:studyReadMode", JSON.stringify("stop-mate"));
        const analysis = createAnalysis({ mode: "full", progress: { completed: 1, total: 5 } });
        const mate = createMate();
        const band = vi.spyOn(studyPosition, "StudyPositionBand");
        const select = (() => {
            try {
                render(
                    <Harness initialDoc={createTestStudy().doc} analysis={analysis} mate={mate} />,
                );
                return band.mock.calls.at(-1)?.[0].readMode?.onChange;
            } finally {
                band.mockRestore();
            }
        })();

        const candidates = screen.getByRole("region", { name: "候補手" });
        const read = readModeButton("読む", candidates);
        const mateMode = readModeButton("詰み", candidates);
        expect(read.disabled).toBe(true);
        expect(mateMode.disabled).toBe(true);
        expect(isSelected(mateMode)).toBe(true);
        fireEvent.click(read);
        fireEvent.click(mateMode);

        // 画面のボタンとは別に、渡された切り替え操作も全体解析を中断しない。
        if (!select) throw new Error("解析のモード操作がありません");
        act(() => select("read"));
        expect(localStorage.getItem("shogi:studyReadMode")).toBe('"stop-mate"');
        expect(isSelected(mateMode)).toBe(true);

        const group = within(candidates).getByRole("group", { name: "読み方" });
        const reason = document.getElementById(group.getAttribute("aria-describedby") ?? "");
        expect(reason?.textContent).toBe("全体の解析が終わるか、止めると操作できます");
        const trigger = within(candidates).getByRole("button", {
            name: "モードを切り替えられない理由",
        });
        fireEvent.click(trigger);
        expect(
            screen.getByRole("dialog", { name: "モードを切り替えられない理由" }).textContent,
        ).toBe("全体の解析が終わるか、止めると操作できます");
        expect(analysis.cancel).not.toHaveBeenCalled();
        expect(analysis.startDeep).not.toHaveBeenCalled();
        expect(analysis.startFull).not.toHaveBeenCalled();
        expect(mate.start).not.toHaveBeenCalled();
        expect(mate.stop).not.toHaveBeenCalled();

        expect(candidates.textContent).not.toContain("全体を解析中");
        expect(graphRegion().textContent).toContain("全体を解析中（1 / 5 局面）");
        fireEvent.click(within(graphRegion()).getByRole("button", { name: "止める" }));
        expect(analysis.cancel).toHaveBeenCalledTimes(1);
    });

    it("全体解析中は解析スイッチも押せず、押しても全体の解析は止まらない", () => {
        const analysis = createAnalysis({ mode: "full", progress: { completed: 1, total: 5 } });
        render(
            <Harness initialDoc={createTestStudy().doc} analysis={analysis} mate={createMate()} />,
        );
        const follow = readModeButton("停止");
        expect(follow.disabled).toBe(true);
        fireEvent.click(follow);
        expect(follow.getAttribute("aria-checked")).toBe("false");
        expect(analysis.cancel).not.toHaveBeenCalled();
    });

    it("全体解析が終わると選んでいたモードにフォーカスを戻して、切り替えられる", async () => {
        localStorage.setItem("shogi:studyReadMode", JSON.stringify("stop-mate"));
        const { doc } = createTestStudy();
        const mate = createMate();
        const running = createAnalysis({ mode: "full", progress: { completed: 1, total: 5 } });
        const view = render(<Harness initialDoc={doc} analysis={running} mate={mate} />);
        const reason = screen.getByRole("button", { name: "モードを切り替えられない理由" });
        act(() => reason.focus());
        expect(document.activeElement).toBe(reason);
        view.rerender(<Harness initialDoc={doc} analysis={createAnalysis()} mate={mate} />);
        expect(screen.queryByRole("button", { name: "モードを切り替えられない理由" })).toBeNull();
        await waitFor(() => expect(document.activeElement).toBe(readModeButton("詰み")));
        expect(readModeButton("詰み").disabled).toBe(false);
        expect(readModeButton("読む").disabled).toBe(false);
        fireEvent.click(readModeButton("読む"));
        expect(isSelected(readModeButton("読む"))).toBe(true);
        expect(localStorage.getItem("shogi:studyReadMode")).toBe('"stop"');
        expect(running.cancel).not.toHaveBeenCalled();
    });

    it.each([
        {
            supported: true,
            isPreparing: true,
            explanation: "解析の準備が終わると、詰み解析を選べます。",
        },
        {
            supported: false,
            isPreparing: false,
            explanation: "この環境では詰み解析を利用できません。",
        },
    ])(
        "全体解析以外では詰みだけを無効にし、理由を案内する: $explanation",
        ({ supported, isPreparing, explanation }) => {
            render(
                <Harness
                    initialDoc={createTestStudy().doc}
                    analysis={createAnalysis({ isPreparing })}
                    mate={createMate({ supported })}
                />,
            );
            const group = screen.getByRole("group", { name: "読み方" });
            expect(readModeButton("読む").disabled).toBe(false);
            const button = readModeButton("詰み");
            expect(button.disabled).toBe(true);
            expect(
                document.getElementById(button.getAttribute("aria-describedby") ?? "")?.textContent,
            ).toBe(explanation);
            fireEvent.click(within(group).getByRole("button", { name: "詰み解析を使えない理由" }));
            expect(screen.getByRole("dialog", { name: "詰み解析を使えない理由" }).textContent).toBe(
                explanation,
            );
        },
    );

    it("候補手に採用した読みの種類と AI の表示名を出す", () => {
        const { doc } = createTestStudy([cp(30)]);
        const layer = toStudyLayerV2(doc.layers[0], "read", { label: "RAMU・試作" });
        render(<Harness initialDoc={{ ...doc, layers: [layer] }} />);
        expect(screen.getByText("RAMU・試作・読む（深さ 15）")).toBeTruthy();
    });
});

describe("StudyWorkspaceView の棋譜と局面の操作", () => {
    it.each([false, true])(
        "共有先の局面があとで届いても、すでに移動していたら現在地を保つ (%s)",
        (moved) => {
            const { doc, ids } = createTestStudy();
            const nodeId = studyChildNodeId(ids[1], "8c8d");
            let addRemote: (ops: StudyOp[]) => void = () => {};
            render(
                <Harness
                    initialDoc={doc}
                    linkedNodeId={nodeId}
                    waitForLinkedNode
                    onExternal={(apply) => {
                        addRemote = apply;
                    }}
                />,
            );
            expect(currentMove()).toContain("開始局面");
            if (moved) selectMove("7六歩");
            act(() => addRemote([{ type: "addMoves", parentId: ids[1], moves: ["8c8d"] }]));
            expect(currentMove()).toContain(moved ? "7六歩" : "8四歩");
            selectMove("3四歩");
            act(() => addRemote([{ type: "setTitle", value: "編集後" }]));
            expect(currentMove()).toContain("3四歩");
        },
    );

    it("同じノートの別のリンクを開いたら、その局面に一度だけ移動する", () => {
        const { doc, ids } = createTestStudy();
        const late = studyChildNodeId(ids[1], "8c8d");
        let addRemote: (ops: StudyOp[]) => void = () => {};
        const onExternal = (apply: (ops: StudyOp[]) => void) => {
            addRemote = apply;
        };
        const view = render(
            <Harness
                initialDoc={doc}
                linkedNodeId={late}
                waitForLinkedNode
                onExternal={onExternal}
            />,
        );
        expect(currentMove()).toContain("開始局面");
        view.rerender(
            <Harness
                initialDoc={doc}
                linkedNodeId={ids[2]}
                waitForLinkedNode
                onExternal={onExternal}
            />,
        );
        expect(currentMove()).toContain("3四歩");
        act(() => addRemote([{ type: "addMoves", parentId: ids[1], moves: ["8c8d"] }]));
        expect(currentMove()).toContain("3四歩");
        selectMove("7六歩");
        view.rerender(<Harness initialDoc={doc} linkedNodeId={ids[2]} onExternal={onExternal} />);
        expect(currentMove()).toContain("7六歩");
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
        expect(screen.getByTitle("3手目 ☗2六歩(27)")).toBeTruthy();
        // その局面の候補手（表示中の解析の結果）が出る。
        expect(screen.getByText("RAMU・全体の解析（深さ 15）")).toBeTruthy();
    });

    it("800×600 は候補手を上下に送っても盤が動かず、開いた時だけグラフを集計する", () => {
        const { happyDOM } = window as unknown as import("happy-dom").Window;
        const original = { width: window.innerWidth, height: window.innerHeight };
        const build = vi.spyOn(studyEval, "buildStudyEvalGraph");
        try {
            happyDOM.setViewport({ width: 800, height: 600 });
            const { doc } = createTestStudy();
            const view = render(<Harness initialDoc={doc} fillDesktopHeight />);
            const panel = screen.getByRole("region", { name: "候補手" });
            expect(panel.tabIndex).toBe(0);
            for (const key of ["ArrowDown", "ArrowUp", "Home", "End"]) {
                expect(fireEvent.keyDown(panel, { key })).toBe(true);
            }
            expect(fireEvent.keyDown(panel, { key: "ArrowRight" })).toBe(false);
            expect(build).not.toHaveBeenCalled();
            const toggle = within(graphRegion()).getByRole("button", { name: "評価値グラフ" });
            fireEvent.click(toggle);
            expect(build).toHaveBeenCalled();
            fireEvent.click(toggle);
            build.mockClear();
            view.rerender(<Harness initialDoc={doc} fillDesktopHeight />);
            expect(build).not.toHaveBeenCalled();
        } finally {
            build.mockRestore();
            act(() => happyDOM.setViewport(original));
        }
    });

    describe("評価値グラフ: 棋譜の値と解析", () => {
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

        it("解析前は棋譜の値だけを描き、切り替えは出さない", () => {
            const { doc, ids } = createTestStudy();
            render(<Harness initialDoc={withSource(doc, ids)} />);

            expect(within(graph()).getByText("棋譜の値")).toBeTruthy();
            expect(within(graph()).queryByRole("button", { name: /棋譜の値/ })).toBeNull();
            expect(dashedLines()).toHaveLength(0);
        });

        it("解析後も棋譜の値の線を残して重ね、主に描く線を切り替えられる。悪手の印は解析の線に載せる", () => {
            const { doc, ids } = createTestStudy([cp(30), cp(40), cp(20), cp(-900), cp(-880)]);
            render(<Harness initialDoc={withSource(doc, ids)} />);

            const sourceButton = within(graph()).getByRole("button", { name: "棋譜の値" });
            const analysisButton = within(graph()).getByRole("button", {
                name: "解析（RAMU）",
            });
            // 解析が手順を覆っていれば、AI を並べるときと同じく解析が主の線で、棋譜の値の線は破線で重ねる。
            expect(analysisButton.getAttribute("aria-pressed")).toBe("true");
            expect(sourceButton.getAttribute("aria-pressed")).toBe("false");
            expect(dashedLines().length).toBeGreaterThan(0);
            expect(within(graph()).getByRole("button", { name: /悪手）へ移動/ })).toBeTruthy();

            fireEvent.click(sourceButton);

            expect(sourceButton.getAttribute("aria-pressed")).toBe("true");
            expect(analysisButton.getAttribute("aria-pressed")).toBe("false");
            expect(dashedLines().length).toBeGreaterThan(0);
            expect(within(graph()).getByRole("button", { name: /悪手）へ移動/ })).toBeTruthy();
        });
        it("棋譜の値のある局面すべてに解析の値がそろうまでは、棋譜の値を主の線にする", () => {
            // 棋譜の値は 1〜4 手目、解析は開始局面〜3 手目。点の数は同じでも 4 手目の解析が無い。
            const { doc, ids } = createTestStudy([cp(30), cp(40), cp(20), cp(10), null]);
            render(<Harness initialDoc={withSource(doc, ids)} />);

            expect(
                within(graph())
                    .getByRole("button", { name: "棋譜の値" })
                    .getAttribute("aria-pressed"),
            ).toBe("true");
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
                            layer: createStudyLayerRef(
                                buildStudyLayerSpec({
                                    engine: { kind: "wasm", name: "rshogi", version: "0.8.1" },
                                    appVersion: "0.0.0",
                                    nnue: { sha256: "a".repeat(64), fvScale: 24 },
                                    limits: { timeMs: 30_000, depth: 64 },
                                    multiPv: 3,
                                }),
                                { label: "RAMU" },
                                "read",
                            ),
                        },
                    })}
                />,
            );

            expect(within(graph()).getByRole("button", { name: "棋譜の値" })).toBeTruthy();
            const analysis = within(graph()).getByRole("button", { name: /解析（/ });
            // 読み途中の解析は開始局面の 1 点だけなので、棋譜の値を主の線にし、解析の点は重ねて描く。
            expect(analysis.getAttribute("aria-pressed")).toBe("false");
            expect(graph().querySelector('[data-isolated-point="secondary"]')).toBeTruthy();
            fireEvent.click(analysis);
            expect(analysis.getAttribute("aria-pressed")).toBe("true");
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
            fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));
            expect(screen.getByRole("region", { name: "候補手" }).textContent).toContain("未解析");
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
                            layer: createStudyLayerRef(
                                OTHER_SPEC,
                                { label: "簡易AI（駒得）・30 秒" },
                                "read",
                            ),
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
    });

    it("閲覧専用でも棋譜と変化をたどれ、端末で選んだ AI の結果を表示する", async () => {
        useReadingTimers();
        const { doc, ids } = createTestStudy([cp(0), cp(20)]);
        const branched = applyStudyOps(doc, [
            { type: "addMoves", parentId: ids[0], moves: ["5g5f"] },
        ]);
        const layer = branched.layers[0];
        if (layer.aliases) throw new Error("旧形式の層が必要です");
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

        fireEvent.click(screen.getByLabelText(/^4g 先手の歩/, { selector: "button" }));
        fireEvent.click(screen.getByLabelText(/^4f 空マス/, { selector: "button" }));
        expect(fetchLegalMoves).not.toHaveBeenCalled();
        expect(onOps).not.toHaveBeenCalled();

        fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));
        expect(currentMove()).toContain("☗7六歩");
        fireEvent.click(within(moveList()).getByRole("button", { name: /変化\s*☗5六歩/ }));
        expect(lineStatus().getByText("変化")).toBeTruthy();
        expect(within(moveList()).queryByRole("button", { name: "本譜と入れ替える" })).toBeNull();
        expect(within(moveList()).queryByRole("button", { name: /削除/ })).toBeNull();

        expect(screen.queryByRole("combobox", { name: "表示する解析" })).toBeNull();
        expect(within(graphRegion()).getByText("別の解析")).toBeTruthy();
        expect(within(graphRegion()).getByText("RAMU")).toBeTruthy();
        await runReadingDecision();
        expect(analysis.startDeep).not.toHaveBeenCalled();
    });

    it("盤上で駒を動かすと変化ができ、操作が保存層へ流れる", async () => {
        const { doc, ids } = createTestStudy();
        const onOps = vi.fn();
        const fetchLegalMoves = vi.fn(async () => ["7g7f", "2g2f", "5g5f"]);
        render(<Harness initialDoc={doc} onOps={onOps} fetchLegalMoves={fetchLegalMoves} />);

        // 開始局面で、本譜（☗7六歩）と違う手（☗5六歩）を指す。
        fireEvent.click(screen.getByLabelText(/^5g 先手の歩/, { selector: "button" }));
        await act(async () => {
            fireEvent.click(screen.getByLabelText(/^5f 空マス/, { selector: "button" }));
        });

        await waitFor(() =>
            expect(onOps).toHaveBeenCalledWith([
                { type: "addMoves", parentId: ids[0], moves: ["5g5f"] },
            ]),
        );
        expect(currentMove()).toContain("☗5六歩(57)");
        expect(lineStatus().getByText("変化")).toBeTruthy();

        // 本譜に戻ると、足した変化が枝として見える。
        fireEvent.click(within(moveList()).getByRole("button", { name: "本譜に戻る" }));
        expect(lineStatus().queryByText("変化")).toBeNull();
        expect(
            within(moveList()).getByRole("button", { name: /変化\s*☗5六歩\(57\)\s*1 手/ }),
        ).toBeTruthy();
    });

    it.each([
        [375, 1280],
        [1280, 375],
    ])(
        "変化の木を開いたまま幅を %i から %i に変えても、閉じると棋譜のボタンに戻る",
        async (from, to) => {
            const { happyDOM } = window as unknown as import("happy-dom").Window;
            const original = { width: window.innerWidth, height: window.innerHeight };
            happyDOM.setViewport({ width: from, height: 830 });
            try {
                const { doc } = createTestStudy();
                render(<Harness initialDoc={doc} />);
                if (from < 768) fireEvent.click(screen.getByRole("tab", { name: "棋譜" }));
                fireEvent.click(within(moveList()).getByRole("button", { name: "木で見る" }));
                const dialog = screen.getByRole("dialog", { name: "変化の木" });
                const graph = within(dialog).getByRole("region", { name: "変化の木" });
                fireEvent.click(within(graph).getByRole("button", { name: /^☖3四歩/ }));
                act(() => happyDOM.setViewport({ width: to, height: 830 }));
                fireEvent.click(within(dialog).getByRole("button", { name: "盤に戻る" }));
                await waitFor(() =>
                    expect(document.activeElement).toBe(
                        within(moveList()).getByRole("button", { name: "木で見る" }),
                    ),
                );
                expect(currentMove()).toContain("☖3四歩(33)");
            } finally {
                act(() => happyDOM.setViewport(original));
            }
        },
    );

    it.each([false, true])(
        "手がないノートの木でも盤を表示し、閲覧専用 %s に応じて書き込み案内を切り替える",
        (readOnly) => {
            const { doc, ids } = createTestStudy();
            const empty = applyStudyOps(doc, [{ type: "deleteSubtree", nodeId: ids[1] }]);
            const { happyDOM } = window as unknown as import("happy-dom").Window;
            const original = { width: window.innerWidth, height: window.innerHeight };
            happyDOM.setViewport({ width: 1280, height: 800 });
            try {
                render(<Harness initialDoc={empty} readOnly={readOnly} locked={false} />);
                fireEvent.click(within(moveList()).getByRole("button", { name: "木で見る" }));
                const dialog = within(screen.getByRole("dialog", { name: "変化の木" }));
                const dock = within(dialog.getByRole("complementary", { name: "局面" }));
                const list = within(dialog.getByRole("complementary", { name: "局面へ移動" }));
                expect(dock.getByRole("button", { name: /7g/ })).toBeTruthy();
                expect(
                    list.getByText(readOnly ? "分岐点はありません" : "盤で指すと手を足せます。"),
                ).toBeTruthy();
                if (readOnly) expect(dialog.queryByText(/盤で指すと手を足せます/)).toBeNull();
                else expect(dock.getByText(/盤で指すと手を足せます/)).toBeTruthy();
            } finally {
                act(() => happyDOM.setViewport(original));
            }
        },
    );

    it("木で見ると本譜と変化が図に並び、木で選んだ手が研究ノートの局面になる", async () => {
        const { doc, ids } = createTestStudy();
        const branched = applyStudyOps(doc, [
            { type: "addMoves", parentId: ids[0], moves: ["5g5f"] },
        ]);
        render(<Harness initialDoc={branched} />);
        const treeButton = within(moveList()).getByRole("button", { name: "木で見る" });
        const statusRow = treeButton.closest<HTMLElement>("[data-study-line-status]");
        expect(statusRow?.textContent).toContain("本譜");
        // クリックでボタンにフォーカスが移らないブラウザと同じく、フォーカスは移さずに押す。
        fireEvent.click(treeButton);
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
                requested: [],
                ready: false,
                busy: false,
                progress: null,
                completedBytes: 0,
                error: null,
                proceedWith: vi.fn(),
                cancel: vi.fn(),
                download: vi.fn(),
                stop: vi.fn(),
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
        expect(screen.getByRole("dialog", { name: "変化の木" })).toBe(tree);
    });

    it("解析中の候補から読み筋を開いても読みを続け、閉じると同じ候補に戻る", async () => {
        const { doc: base, ids } = createTestStudy([cp(120)]);
        const doc = applyStudyOps(base, [
            putScoreOp(ids[0], cp(120), { depth: 16, pv: ["2g2f", "8c8d"] }),
        ]);
        const analysis = createAnalysis({
            mode: "deep",
            live: {
                nodeId: ids[0],
                startedAt: null,
                depth: 17,
                preview: { ...doc.layers[0].results[ids[0]], depth: 17 },
            },
        });
        render(<Harness initialDoc={doc} analysis={analysis} />);
        const opener = screen.getByRole("button", { name: "途中の候補 1 の読み筋を盤で見る" });
        opener.focus();
        fireEvent.click(opener);
        expect(analysis.cancel).not.toHaveBeenCalled();
        const dialog = screen.getByRole("dialog", { name: /開始局面からの読み筋/ });
        fireEvent.click(within(dialog).getByRole("button", { name: "閉じる" }));
        await waitFor(() =>
            expect(document.activeElement?.getAttribute("aria-label")).toBe(
                "途中の候補 1 の読み筋を盤で見る",
            ),
        );
    });

    it.each([
        ["代わりの行が無い", false],
        ["記録の行に替わる", true],
    ])(
        "途中の候補の読み筋を見ている間に読みが止まっても、閉じるとフォーカスを失わない（%s）",
        async (_, hasRecord) => {
            localStorage.setItem("shogi:studyReadMode", '"read"');
            const { doc: study, ids } = createTestStudy([cp(120)]);
            const base = hasRecord
                ? applyStudyOps(study, [
                      putScoreOp(ids[0], cp(120), { depth: 16, pv: ["2g2f", "8c8d"] }),
                  ])
                : study;
            const preview = base.layers[0].results[ids[0]];
            const view = (analysis: Partial<StudyAnalysisController>) => (
                <Harness initialDoc={base} analysis={createAnalysis(analysis)} />
            );
            const { rerender } = render(
                view({
                    mode: "deep",
                    live: {
                        nodeId: ids[0],
                        startedAt: 1,
                        depth: 17,
                        preview: {
                            ...preview,
                            runId: "live",
                            depth: 17,
                            candidates: [{ ...preview.candidates[0], pv: ["2g2f", "8c8d"] }],
                        },
                    },
                }),
            );
            const opener = screen.getByRole("button", { name: "途中の候補 1 の読み筋を盤で見る" });
            opener.focus();
            fireEvent.click(opener);
            const dialog = screen.getByRole("dialog", { name: /開始局面からの読み筋/ });
            rerender(view({}));
            // 記録があれば、同じ順位の行は中身だけが記録に替わり、押したボタンは残る。
            expect(opener.isConnected).toBe(hasRecord);
            expect(screen.getByRole("dialog")).toBe(dialog);
            fireEvent.click(within(dialog).getByRole("button", { name: "閉じる" }));
            await waitFor(() =>
                hasRecord
                    ? expect(document.activeElement).toBe(opener)
                    : expect(
                          document.activeElement?.closest("[data-study-read-mode]"),
                      ).not.toBeNull(),
            );
        },
    );

    it("解析中の出口の評価値を木のダイアログに渡す", () => {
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
        render(<Harness initialDoc={doc} analysis={analysis} />);
        fireEvent.click(within(moveList()).getByRole("button", { name: "木で見る" }));
        const dialog = within(screen.getByRole("dialog", { name: "変化の木" }));
        const graph = within(dialog.getByRole("region", { name: "変化の木" }));
        expect(graph.getByRole("button", { name: /評価値 \+90、読み中/ })).toBeTruthy();
    });

    it("木の上に解析設定と評価関数のダイアログを重ね、閉じるたびに開いたボタンへ戻る", async () => {
        render(<WorkspaceWithLibrary doc={createTestStudy().doc} />);
        fireEvent.click(within(moveList()).getByRole("button", { name: "木で見る" }));
        const tree = screen.getByRole("dialog", { name: "変化の木" });
        const dialog = within(tree);

        const settings = dialog.getByRole("button", { name: /解析の設定/ });
        fireEvent.click(settings);
        const panel = screen.getByRole("dialog", { name: "解析の設定" });
        expectModalAbove(panel, tree);

        const add = within(panel).getByRole("button", { name: /自分の評価関数/ });
        fireEvent.click(add);
        const library = screen.getByRole("dialog", { name: "AI（評価関数）" });
        expectModalAbove(library, panel);
        fireEvent.click(within(library).getByRole("button", { name: "閉じる" }));
        await waitFor(() => expect(document.activeElement).toBe(add));
        fireEvent.keyDown(panel, { key: "Escape" });
        await waitFor(() => expect(document.activeElement).toBe(settings));
    });

    it("見ている変化を本譜と入れ替えると、子の並びを入れ替える操作が流れ、元の本譜は変化として残る", async () => {
        const { doc, ids } = createTestStudy();
        const onOps = vi.fn();
        const fetchLegalMoves = vi.fn(async () => ["7g7f", "2g2f", "5g5f"]);
        render(<Harness initialDoc={doc} onOps={onOps} fetchLegalMoves={fetchLegalMoves} />);
        // 本譜の上では出さない。
        expect(within(moveList()).queryByRole("button", { name: "本譜と入れ替える" })).toBeNull();

        fireEvent.click(screen.getByLabelText(/^5g 先手の歩/, { selector: "button" }));
        await act(async () => {
            fireEvent.click(screen.getByLabelText(/^5f 空マス/, { selector: "button" }));
        });
        await waitFor(() => expect(lineStatus().getByText("変化")).toBeTruthy());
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
        await waitFor(() => expect(lineStatus().queryByText("変化")).toBeNull());
        expect(currentMove()).toContain("☗5六歩(57)");
        expect(
            within(moveList()).getByRole("button", { name: /変化\s*☗7六歩\(77\)\s*\d+ 手/ }),
        ).toBeTruthy();
    });

    const bookReading = (node: string): StudyBookReading => ({
        node,
        read_at: "2026-12-02T00:00:00Z",
        condition: {
            engine: { kind: "wasm", name: "rshogi", version: "1", sha256: "a".repeat(64) },
            eval_sha256: "a".repeat(64),
            usi_options: {},
            stop: "nodes",
            nodes_limit: 100,
            time_limit_ms: null,
            multipv: 1,
            threads: 1,
            hash_mb: 64,
            draw_value_black: 0,
            draw_value_white: 0,
        },
        result: {
            completion: "completed",
            nodes: 1234,
            time_ms: 1,
            depth: 1,
            seldepth: 1,
            bestmove: "7g7f",
            multipv: [],
        },
    });

    it("取り込める読みだけで下限を判定し、読み方を保って同じ局面を読み足す", async () => {
        localStorage.setItem("shogi:studyBookRecording", "true");
        const { doc, ids } = createTestStudy();
        const analysis = createAnalysis();
        const sample = bookReading(ids[0]);
        const aborted: StudyBookReading = {
            ...sample,
            result: { ...sample.result, nodes: 200_000_000, completion: "aborted" },
        };
        const records = {
            readings: [
                sample,
                aborted,
                { ...aborted, node: ids[1] },
                { ...sample, node: ids[2], result: { ...sample.result, bestmove: null } },
            ],
            human_ok: [],
            tree_requests: [],
        };
        const readBookRecords = vi.fn(async () => ({
            ...records,
            runIds: ["first", "second", "third", "fourth"],
        }));
        render(
            <Harness
                initialDoc={doc}
                initialNodeId={ids[0]}
                bookStore={{ readBookRecords }}
                analysis={analysis}
            />,
        );
        fireEvent.click(screen.getByRole("button", { name: "ファイル保存" }));
        expect(readBookRecords).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "定跡用に書き出す" }));
        const dialog = within(await screen.findByRole("dialog", { name: "定跡用に書き出す" }));
        expect(dialog.getByText("4 回・3 局面")).toBeDefined();
        expect(dialog.getByText("下限に届かない局面 1 (通す 0)")).toBeDefined();
        expect(dialog.getByText("1,234")).toBeDefined();
        expect(dialog.getByText(/「通す」を付けていない 1 局面/)).toBeDefined();
        const added = { ...aborted, node: ids[1] };
        for (const runId of ["third", "fifth", "fifth"]) {
            fireEvent(
                window,
                new CustomEvent("study-book-reading", {
                    detail: { studyId: doc.id, change: { runId, reading: added } },
                }),
            );
        }
        expect(dialog.getByText("5 回・3 局面")).toBeDefined();
        expect(readBookRecords).toHaveBeenCalledTimes(1);
        fireEvent.click(dialog.getByRole("button", { name: "読み足す" }));
        await waitFor(() =>
            expect(analysis.startDeep).toHaveBeenCalledWith(ids[0], expect.anything()),
        );
        expect(analysis.startDeep).toHaveBeenCalledTimes(1);
        expect(localStorage.getItem("shogi:studyReadMode")).not.toBe('"read"');
    });
    it("全体の解析の途中は、理由を添えて「読み足す」を押せなくする", async () => {
        localStorage.setItem("shogi:studyBookRecording", "true");
        const { doc, ids } = createTestStudy();
        const analysis = createAnalysis();
        const readBookRecords = async () => ({
            readings: [bookReading(ids[0])],
            human_ok: [],
            tree_requests: [],
            runIds: ["first"],
        });
        const view = (mode: StudyAnalysisController["mode"]) => (
            <Harness
                initialDoc={doc}
                bookStore={{ readBookRecords }}
                analysis={{ ...analysis, mode }}
            />
        );
        const { rerender } = render(view("full"));
        fireEvent.click(screen.getByRole("button", { name: "ファイル保存" }));
        fireEvent.click(screen.getByRole("button", { name: "定跡用に書き出す" }));
        const dialog = within(await screen.findByRole("dialog", { name: "定跡用に書き出す" }));
        const more = dialog.getByRole<HTMLButtonElement>("button", { name: "読み足す" });
        const reason = "全体の解析の途中は「読み足す」を使えません。";
        expect(more.disabled).toBe(true);
        expect(document.getElementById(more.getAttribute("aria-describedby") ?? "")).toBe(
            dialog.getByText(reason),
        );
        rerender(view(null));
        expect(more.disabled).toBe(false);
        expect(more.hasAttribute("aria-describedby")).toBe(false);
        expect(dialog.queryByText(reason)?.className).toContain("invisible");
        fireEvent.click(more);
        await waitFor(() =>
            expect(analysis.startDeep).toHaveBeenCalledWith(ids[0], expect.anything()),
        );
    });
    it("解き直しの問題の局面だけは、別の局面を開いていても、理由を添えて「読み足す」を押せなくする", async () => {
        localStorage.setItem("shogi:studyBookRecording", "true");
        const { doc, ids } = createTestStudy();
        const analysis = createAnalysis();
        const readBookRecords = async () => ({
            readings: [bookReading(ids[0]), bookReading(ids[1])],
            human_ok: [],
            tree_requests: [],
            runIds: ["first", "second"],
        });
        render(
            <Harness
                initialDoc={applyStudyOps(doc, [
                    { type: "ensureLayer", spec: TEST_LAYER_SPEC, display: { label: "テスト" } },
                    putScoreOp(ids[0], cp(30), { pv: ["7g7f"] }),
                    putScoreOp(ids[1], cp(20), { pv: ["8c8d"] }),
                    putScoreOp(ids[2], cp(900), { pv: ["2g2f"] }),
                ])}
                bookStore={{ readBookRecords }}
                analysis={analysis}
            />,
        );
        const openBook = async () => {
            fireEvent.click(screen.getByRole("button", { name: "ファイル保存" }));
            fireEvent.click(screen.getByRole("button", { name: "定跡用に書き出す" }));
            const dialog = within(await screen.findByRole("dialog", { name: "定跡用に書き出す" }));
            const [other, question] = dialog.getAllByRole<HTMLButtonElement>("button", {
                name: "読み足す",
            });
            return { dialog, other, question };
        };
        fireEvent.click(screen.getByRole("button", { name: "悪手を解き直す" }));

        const first = await openBook();
        expect(first.question.disabled).toBe(true);
        const reason = document.getElementById(
            first.question.getAttribute("aria-describedby") ?? "",
        );
        expect(reason?.textContent).toMatch(/解き直し/);
        expect(reason?.className).not.toContain("invisible");
        expect(first.other.disabled).toBe(false);
        fireEvent.click(first.other);
        await waitFor(() =>
            expect(analysis.startDeep).toHaveBeenCalledWith(ids[0], expect.anything()),
        );

        const second = await openBook();
        expect(second.question.disabled).toBe(true);
        fireEvent.click(second.dialog.getByRole("button", { name: "閉じる" }));
        fireEvent.click(screen.getAllByRole("button", { name: "解き直しを終える" })[0]);

        const third = await openBook();
        expect(third.question.disabled).toBe(false);
        fireEvent.click(third.question);
        await waitFor(() =>
            expect(analysis.startDeep).toHaveBeenCalledWith(ids[1], expect.anything()),
        );
    });
    it("端末の印を切り替え、定跡用のファイルにだけ書き出す", async () => {
        localStorage.setItem("shogi:studyBookRecording", "true");
        const { doc, ids } = createTestStudy();
        const root = doc.tree.rootId;
        const readings = [bookReading(root)];
        const humanOk = new Set<string>();
        const treeRequests = new Set<string>();
        const pending: Array<() => void> = [];
        const save = vi.fn();
        const bookStore = {
            readBookRecords: vi.fn(async () => ({
                readings: [...readings],
                human_ok: [...humanOk],
                tree_requests: [...treeRequests],
            })),
            setBookMark: async (_id: string, node: string, kind: string, enabled: boolean) => {
                if (kind === "human_ok" || !enabled) {
                    await new Promise<void>((resolve) => pending.push(resolve));
                }
                const marks = kind === "human_ok" ? humanOk : treeRequests;
                if (enabled) marks.add(node);
                else marks.delete(node);
            },
        };
        render(<Harness initialDoc={doc} bookStore={bookStore} onSaveKifuFile={save} />);
        fireEvent.click(screen.getByRole("button", { name: "この先を木で読む" }));
        await waitFor(() =>
            expect(
                screen
                    .getByRole("button", { name: /この先を木で読む/ })
                    .getAttribute("aria-pressed"),
            ).toBe("true"),
        );
        expect(bookStore.readBookRecords).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "ファイル保存" }));
        fireEvent.click(screen.getByRole("button", { name: "定跡用に書き出す" }));
        const dialog = await screen.findByRole("dialog", { name: "定跡用に書き出す" });
        expect(within(dialog).getByText("木で読む印 1")).toBeDefined();
        fireEvent.click(within(dialog).getByRole("button", { name: "通す" }));
        expect(within(dialog).getByRole("button", { name: /通す/, pressed: true })).toBeTruthy();
        fireEvent.click(within(dialog).getByRole("button", { name: "印を外す" }));
        expect(within(dialog).getByRole("button", { name: "印を戻す" })).toBeTruthy();
        readings.push(bookReading(ids[1]));
        treeRequests.add(ids[1]);
        fireEvent.click(within(dialog).getByRole("button", { name: "書き出す" }));
        expect(pending).toHaveLength(2);
        await act(async () => pending[0]());
        expect(bookStore.readBookRecords).toHaveBeenCalledTimes(1);
        expect(save).not.toHaveBeenCalled();
        await act(async () => pending[1]());
        await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
        expect(bookStore.readBookRecords).toHaveBeenCalledTimes(2);
        const [{ fileName, text }] = save.mock.calls[0];
        expect(fileName).toBe(`${doc.title}.book-export.json`);
        expect(JSON.parse(text)).toMatchObject({
            format: "ramu-study-book-export",
            version: 1,
            tree_requests: [ids[1]],
            human_ok: [root],
            readings,
        });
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
                fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));
                fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));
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
                fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));
                expect(within(positionGroup()).queryByText("コピーしました")).toBeNull();
                fireEvent.click(navigation().getByRole("button", { name: "1 手戻る（←）" }));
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
                expect(within(kifuGroup()).getByText("ファイル保存")).toBeTruthy();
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

        it("コピーが拒否されたら失敗を伝え、再試行できたら成功だけを伝える", async () => {
            vi.stubGlobal("navigator", {
                ...navigator,
                clipboard: {
                    writeText: vi
                        .fn()
                        .mockRejectedValueOnce(new Error("denied"))
                        .mockResolvedValue(undefined),
                },
            });
            try {
                render(<Harness initialDoc={createTestStudy().doc} />);
                const copy = within(positionGroup()).getByRole("button", {
                    name: "局面をコピー（SFEN）",
                });
                fireEvent.click(copy);
                expect(await screen.findByText("コピーできませんでした。")).toBeTruthy();
                expect(within(positionGroup()).queryByText("コピーしました")).toBeNull();
                fireEvent.click(copy);
                expect(await within(positionGroup()).findByText("コピーしました")).toBeTruthy();
                expect(screen.queryByText("コピーできませんでした。")).toBeNull();
            } finally {
                vi.unstubAllGlobals();
            }
        });

        it.each([
            [375, 1280],
            [1280, 375],
        ])(
            "対局の確認を開いたまま幅を %i から %i に変えて取り消すと、表示中の操作へ戻る",
            async (from, to) => {
                const { happyDOM } = window as unknown as import("happy-dom").Window;
                const original = { width: window.innerWidth, height: window.innerHeight };
                happyDOM.setViewport({ width: from, height: 830 });
                const matchMedia = window.matchMedia.bind(window);
                const mobile = matchMedia(MOBILE_QUERY);
                const mediaQuery = vi
                    .spyOn(window, "matchMedia")
                    .mockImplementation((query) =>
                        query === mobile.media ? mobile : matchMedia(query),
                    );
                try {
                    const onPlayFromPosition = vi.fn();
                    render(
                        <Harness
                            initialDoc={createTestStudy().doc}
                            onPlayFromPosition={onPlayFromPosition}
                        />,
                    );
                    if (from < 768)
                        fireEvent.click(screen.getByRole("button", { name: "コピー・保存・対局" }));
                    fireEvent.click(
                        screen.getByRole("button", {
                            name: "ここから対局",
                        }),
                    );
                    const dialog = screen.getByRole("alertdialog");
                    act(() => {
                        happyDOM.setViewport({ width: to, height: 830 });
                        mobile.dispatchEvent(
                            Object.assign(new Event("change"), { matches: to < 768 }),
                        );
                    });
                    fireEvent.click(within(dialog).getByRole("button", { name: "キャンセル" }));
                    await waitFor(() =>
                        expect(document.activeElement).toBe(
                            screen.getByRole("button", {
                                name: to < 768 ? "コピー・保存・対局" : "ここから対局",
                            }),
                        ),
                    );
                    expect(onPlayFromPosition).not.toHaveBeenCalled();
                } finally {
                    mediaQuery.mockRestore();
                    act(() => happyDOM.setViewport(original));
                }
            },
        );

        it("「ここから対局」は確認のあとで、開始局面といま見ている局面までの手順を渡す。渡し先が無ければ出さない", async () => {
            const onPlayFromPosition = vi.fn();
            const view = render(
                <Harness
                    initialDoc={createTestStudy().doc}
                    onPlayFromPosition={onPlayFromPosition}
                />,
            );
            fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));
            const playButton = screen.getByRole("button", { name: "ここから対局" });
            // クリックでボタンにフォーカスが移らない環境（Safari）でも、閉じたらボタンへ戻す。
            fireEvent.click(playButton);
            // ページを移る前に確認を出す。開いている間は矢印キーで局面を動かさず、やめれば移らない。
            const confirm = screen.getByRole("alertdialog", { name: "この局面から対局しますか？" });
            expect(within(confirm).getByText("1手目 ☗7六歩(77)")).toBeTruthy();
            fireEvent.keyDown(document, { key: "ArrowRight" });
            expect(within(confirm).getByText("1手目 ☗7六歩(77)")).toBeTruthy();
            fireEvent.click(within(confirm).getByRole("button", { name: "キャンセル" }));
            expect(onPlayFromPosition).not.toHaveBeenCalled();
            await waitFor(() => expect(document.activeElement).toBe(playButton));
            fireEvent.click(screen.getByRole("button", { name: "ここから対局" }));
            fireEvent.click(screen.getByRole("button", { name: "対局の画面へ" }));
            expect(onPlayFromPosition).toHaveBeenCalledWith({
                sfen: expect.any(String),
                moves: ["7g7f"],
            });
            view.unmount();
            render(<Harness initialDoc={createTestStudy().doc} />);
            expect(screen.queryByRole("button", { name: "ここから対局" })).toBeNull();
        });

        it("編集できない間も、棋譜と局面は書き出せる（止めるのは盤と右の列）", () => {
            render(<Harness initialDoc={createTestStudy().doc} locked />);
            expect(kifuGroup().closest("[inert]")).toBeNull();
            expect(
                screen.getByRole("navigation", { name: "局面の移動" }).closest("[inert]"),
            ).not.toBeNull();
            expect(moveList().closest("[inert]")).not.toBeNull();
        });

        it("共有からのコピーでも表示中の手順全体を KIF にする", async () => {
            const writeText = vi.fn(async (_text: string) => {});
            vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
            try {
                const onOpen = vi.fn<(nodeId: string, copyKif: () => Promise<boolean>) => void>();
                render(
                    <Harness
                        initialDoc={createTestStudy().doc}
                        shareDialog={{ open: false, onOpen }}
                    />,
                );
                fireEvent.click(screen.getByRole("button", { name: "共有" }));
                expect(writeText).not.toHaveBeenCalled();
                await act(async () => {
                    expect(await onOpen.mock.calls[0][1]()).toBe(true);
                });
                expect(writeText).toHaveBeenCalledTimes(1);
                expect(writeText.mock.calls[0][0]).toContain("先手：先手太郎");
                expect(writeText.mock.calls[0][0]).toContain("８四歩");
            } finally {
                vi.unstubAllGlobals();
            }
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
            fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));
            fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));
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
            fireEvent.click(within(dialog).getByRole("button", { name: "キャンセル" }));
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

        fireEvent.click(screen.getByLabelText(/^7g 先手の歩/, { selector: "button" }));
        await act(async () => {
            fireEvent.click(screen.getByLabelText(/^7f 空マス/, { selector: "button" }));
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

        fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));
        const open = screen.getByRole("button", { name: "コメントを開く（コメントあり）" });
        fireEvent.click(open);
        expect(
            (screen.getByRole("textbox", { name: "コメント" }) as HTMLTextAreaElement).value,
        ).toBe("角道を開ける");

        // 開いたままにすれば、手を送っても出続ける。
        fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));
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

    it("長すぎて保存できないコメントは、「完了」で書きかけを残して閉じ、保存の状態から開き直して短くすると元の表示に戻る", async () => {
        const onOps = vi.fn();
        const { doc } = createTestStudy();
        render(<Harness initialDoc={doc} onOps={onOps} />);
        const tooLong = "あ".repeat(2000);
        fireEvent.change(commentTextbox(), { target: { value: tooLong } });
        expect(screen.getByRole("alert").textContent).toMatch(/^あと約 .+文字短くしてください$/);
        expect(screen.getByText("長すぎて未保存")).toBeTruthy();
        expect(screen.queryByText("このブラウザに保存済み")).toBeNull();

        fireEvent.click(screen.getByRole("button", { name: "完了" }));
        expect(screen.queryByRole("textbox", { name: "コメント" })).toBeNull();
        expect(onOps).not.toHaveBeenCalledWith([expect.objectContaining({ type: "setComment" })]);
        expect(
            screen.getByRole("button", { name: "コメントを開く（保存していない書きかけあり）" }),
        ).toBeTruthy();

        fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));
        expect(screen.queryByRole("textbox", { name: "コメント" })).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "コメントが未保存" }));
        expect(currentMove()).toContain("開始局面");
        const comment = screen.getByRole("textbox", { name: "コメント" }) as HTMLTextAreaElement;
        expect(comment.value).toBe(tooLong);
        await waitFor(() => expect(document.activeElement).toBe(comment));

        fireEvent.change(comment, { target: { value: "短くした" } });
        expect(screen.queryByRole("button", { name: "コメントが未保存" })).toBeNull();
        expect(screen.getByText("このブラウザに保存済み")).toBeTruthy();
    });

    it("「コメントを開く」で入力欄へ移り、Esc で閉じると開いたボタンへ戻る。手を送っても入力欄へは移らない", async () => {
        const { doc } = createTestStudy();
        render(<Harness initialDoc={doc} />);
        const open = screen.getByRole("button", { name: "コメントを開く" });
        fireEvent.click(open);
        await waitFor(() =>
            expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "コメント" })),
        );

        const forward = navigation().getByRole("button", { name: "1 手進む（→）" });
        forward.focus();
        fireEvent.click(forward);
        await act(() => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))));
        expect(document.activeElement).toBe(forward);

        fireEvent.keyDown(screen.getByRole("textbox", { name: "コメント" }), { key: "Escape" });
        expect(screen.queryByRole("textbox", { name: "コメント" })).toBeNull();
        await waitFor(() => expect(document.activeElement).toBe(open));
    });

    it("保存できていない書きかけがある手へ移ると、畳んでいてもコメント欄を開いて見せ、直している間も開いたままにする", () => {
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

        // 長すぎる書きかけのある手へ移ると、ボタンを押さなくても欄が開く。
        fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));
        const comment = () =>
            screen.getByRole("textbox", { name: "コメント" }) as HTMLTextAreaElement;
        expect(comment().value).toBe(tooLong);

        // 短くして上限に収まっても、入力中の欄は閉じない。
        fireEvent.change(comment(), { target: { value: "短くした" } });
        expect(comment().value).toBe("短くした");
        expect(screen.getByRole("button", { name: "コメントを閉じる" })).toBeTruthy();
    });

    it("保存できなかった書きかけがある手は、欄を畳んでもボタンの名前で分かる", async () => {
        const { doc } = createTestStudy();
        render(<Harness initialDoc={doc} rejectOps />);

        fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));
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

        fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));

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

    it("盤のマスを押してフォーカスが付いた後も、← で 1 手戻る", () => {
        const { container } = render(<Harness initialDoc={createTestStudy().doc} />);
        fireEvent.keyDown(document, { key: "ArrowRight" });
        fireEvent.keyDown(document, { key: "ArrowRight" });
        const square = container.querySelector<HTMLElement>('[data-square="3d"]');
        if (!square) throw new Error("3四のマスがありません");
        fireEvent.pointerDown(square, { pointerType: "mouse" });
        square.focus();
        fireEvent.keyDown(square, { key: "ArrowLeft" });
        expect(currentMove()).toContain("☗7六歩(77)");
        expect(document.activeElement).toBe(square);
    });

    it("変化は確認してから削除する", async () => {
        const { doc, ids } = createTestStudy();
        const branchId = studyChildNodeId(ids[0], "5g5f");
        const withBranch = applyStudyOps(doc, [
            { type: "addMoves", parentId: ids[0], moves: ["5g5f"] },
        ]);
        const onOps = vi.fn();
        render(<Harness initialDoc={withBranch} onOps={onOps} />);

        const opener = within(moveList()).getByRole("button", { name: "変化 ☗5六歩(57) を削除" });
        fireEvent.click(opener);
        fireEvent.click(await screen.findByRole("button", { name: "キャンセル" }));
        await waitFor(() => expect(document.activeElement).toBe(opener));
        fireEvent.click(opener);
        expect(onOps).not.toHaveBeenCalled();
        fireEvent.click(await screen.findByRole("button", { name: "削除する" }));

        expect(onOps).toHaveBeenCalledWith([{ type: "deleteSubtree", nodeId: branchId }]);
        await waitFor(() =>
            expect(document.activeElement).toBe(
                within(moveList()).getByRole("button", { current: true }),
            ),
        );
        await waitFor(() =>
            expect(
                within(moveList()).queryByRole("button", { name: /変化\s*☗5六歩\(57\)\s*1 手/ }),
            ).toBeNull(),
        );
    });

    it.each([
        { name: "続きだけなら棋譜が短くなる", variation: [], line: ["☗7六歩", "☖3四歩"] },
        {
            name: "同じ局面の変化が残れば、それが本譜になる",
            variation: ["6g6f", "8c8d"],
            line: ["☗7六歩", "☖3四歩", "☗6六歩", "☖8四歩"],
        },
    ])("本譜の 3 手目から先を削除すると 2 手目に移り、$name", async ({ variation, line }) => {
        const played = createStudyDocumentFromMoves({
            id: "mistake",
            title: "平手",
            origin: { kind: "paste", ref: null },
            startSfen: "startpos",
            moves: ["7g7f", "3c3d", "2g2f"],
        });
        const second = studyChildNodeId(studyChildNodeId(played.tree.rootId, "7g7f"), "3c3d");
        const doc = applyStudyOps(
            played,
            variation.length ? [{ type: "addMoves", parentId: second, moves: variation }] : [],
        );
        render(<Harness initialDoc={doc} />);
        // 開始局面は消せない。
        expect(within(moveList()).queryByRole("button", { name: "この手から先を削除" })).toBeNull();
        selectMove("2六歩");
        fireEvent.click(within(moveList()).getByRole("button", { name: "この手から先を削除" }));
        const dialog = screen.getByRole("alertdialog", { name: "この手から先を削除しますか？" });
        expect(dialog.textContent?.includes("残った変化が本譜になります。")).toBe(
            variation.length > 0,
        );
        fireEvent.click(within(dialog).getByRole("button", { name: "削除する" }));

        await waitFor(() => expect(currentMove()).toContain("☖3四歩"));
        const rows = [...moveList().querySelectorAll("ol > li")].map((row) => row.textContent);
        expect(rows).toHaveLength(line.length + 1);
        line.forEach((move, index) => {
            expect(rows[index + 1]).toContain(move);
        });
        expect(within(moveList()).getByText("本譜")).toBeTruthy();
    });

    it.each([
        { first: "2g2f", label: "☗2六歩(27)", shared: false },
        { first: "7g7f", label: "☗7六歩(77)", shared: true },
    ])("読み筋を変化として追加し、$label から続きをたどれる", ({ first, label, shared }) => {
        const { doc, ids } = createTestStudy();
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
                            pv: [first, "8c8d"],
                        },
                    ],
                },
            },
        ]);
        expect(doc.id).toBe(analyzed.id);
        const onOps = vi.fn();
        render(<Harness initialDoc={analyzed} onOps={onOps} />);

        fireEvent.click(screen.getByRole("button", { name: "候補 1 の読み筋を変化として追加" }));
        fireEvent.click(screen.getByRole("button", { name: "分岐を作る" }));

        expect(onOps).toHaveBeenCalledWith([
            {
                type: "addMoves",
                parentId: ids[shared ? 1 : 0],
                moves: shared ? ["8c8d"] : [first, "8c8d"],
            },
        ]);
        expect(currentMove()).toContain(label);
        expect(screen.getByText("読み筋を変化として追加しました（2 手）")).toBeTruthy();
        fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));
        expect(currentMove()).toContain("☖8四歩(83)");
    });

    it("変化を足す確認に、長い読み筋の最後の手まで出す", () => {
        const shuffle = ["2h3h", "8b7b", "3h2h", "7b8b"];
        const pv = [...Array.from({ length: 40 }, (_, i) => shuffle[i % 4]), "9g9f"];
        const { doc, ids } = createTestStudy([cp(30)]);
        const analyzed = applyStudyOps(doc, [putScoreOp(ids[0], cp(60), { depth: 20, pv })]);
        render(<Harness initialDoc={analyzed} />);

        fireEvent.click(screen.getByRole("button", { name: "候補 1 の読み筋を変化として追加" }));

        expect(screen.getByRole("alertdialog").textContent).toContain("☗9六歩(97)");
    });

    it("「読む」は、いま見ている局面を読む", async () => {
        const { doc, ids } = createTestStudy();
        const analysis = createAnalysis();
        render(<Harness initialDoc={doc} analysis={analysis} />);

        fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));
        selectAndStartReading("読む");
        await waitFor(() =>
            expect(analysis.startDeep).toHaveBeenCalledWith(ids[1], expect.anything()),
        );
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
        expect(lineStatus().queryByText("変化")).toBeNull();
        expect(list.queryByRole("button", { name: "本譜と入れ替える" })).toBeNull();
        expect(list.queryByRole("button", { name: "いま見ている変化を削除" })).toBeNull();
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
            fireEvent.click(dialog.getByRole("button", { name: "読み筋の最後へ" }));
            expect(dialog.getByText("1/1手")).toBeTruthy();
            fireEvent.click(dialog.getByRole("button", { name: "閉じる" }));
        }
        fireEvent.click(add);
        if (!disabled) fireEvent.click(screen.getByRole("button", { name: "分岐を作る" }));
        expect(onOps).not.toHaveBeenCalled();
        if (!disabled) expect(currentMove()).toContain("7六歩");
    });

    it("棋譜の読み筋に非表示のパスがあると、盤で見られない理由を画面に通知する", () => {
        const { doc, ids } = createTestStudy([cp(1)]);
        const pv = ["pass", "3c3d"];
        const analyzed = applyStudyOps(doc, [
            {
                type: "setSource",
                nodeId: ids[0],
                value: { kind: "csa", score: null, pv, elapsedMs: null },
            },
        ]);
        const onOps = vi.fn();
        render(<Harness initialDoc={analyzed} onOps={onOps} />);
        const reason = "パスの変化は隠しています（解析の設定の「パスを使う」で表示）";
        const description = `棋譜の読み筋を見る（${reason}）`;
        fireEvent.click(
            screen.getByRole("button", {
                name: "棋譜の読み筋を見るを使えない理由",
                description,
            }),
        );
        expect(
            screen.getAllByRole("status").some((el) => within(el).queryByText(description)),
        ).toBe(true);
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(onOps).not.toHaveBeenCalled();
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
        fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));
        expect(currentMove()).toContain("3四歩");
    });
});

describe("StudyWorkspaceView の読み方と局面の移動", () => {
    it("設定でパスを有効にして読み、無効にすると停止して直前の局面に戻る", async () => {
        useReadingTimers();
        const { doc, ids } = createTestStudy();
        const analysis = createAnalysis();
        const { rerender } = render(
            <Harness initialDoc={doc} analysis={analysis} fetchLegalMoves={async () => ["pass"]} />,
        );
        const buttons = () =>
            within(screen.getByRole("group", { name: "読み方" }))
                .getAllByRole("button")
                .filter((button) => button.hasAttribute("aria-pressed"));
        const toggle = () => {
            fireEvent.click(screen.getByRole("button", { name: /^解析の設定/ }));
            const dialog = screen.getByRole("dialog", { name: "解析の設定" });
            fireEvent.click(within(dialog).getByRole("switch", { name: "パスを使う" }));
            fireEvent.keyDown(dialog, { key: "Escape" });
        };
        expect(buttons().map((b) => b.textContent)).toEqual(["読む", "詰み"]);
        expect(screen.queryByRole("button", { name: "パス" })).toBeNull();
        toggle();
        expect(buttons()).toHaveLength(2);
        expect(readModeButton("パス")).toBeTruthy();
        fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));
        const parent = currentMove();
        await act(async () => fireEvent.click(readModeButton("パス")));
        await runReadingDecision();
        expect(analysis.startDeep).toHaveBeenCalledWith(
            studyChildNodeId(ids[1], "pass"),
            expect.anything(),
        );
        rerender(<Harness initialDoc={doc} analysis={{ ...analysis, mode: "deep" }} />);
        expect(currentMove()).toContain("パス");
        toggle();
        expect(analysis.cancel).toHaveBeenCalledTimes(1);
        rerender(<Harness initialDoc={doc} analysis={analysis} />);
        await runReadingDecision();
        expect(analysis.startDeep).toHaveBeenCalledTimes(1);
        expect(buttons()).toHaveLength(2);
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

        fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));
        fireEvent.click(readModeButton("パス"));
        await waitFor(() =>
            expect(analysis.startDeep).toHaveBeenCalledWith(
                studyChildNodeId(ids[1], "pass"),
                expect.anything(),
            ),
        );
        expect(onOps).toHaveBeenCalledWith([
            { type: "addMoves", parentId: ids[1], moves: ["pass"] },
        ]);
        expect(currentMove()).toContain("パス");
        expect(isSelected(readModeButton("パス"))).toBe(true);
        // パスの局面を離れたら「読む」になり、移った先を読む。
        fireEvent.click(navigation().getByRole("button", { name: "1 手戻る（←）" }));
        expect(isSelected(readModeButton("読む"))).toBe(true);
        await waitFor(() =>
            expect(analysis.startDeep).toHaveBeenLastCalledWith(ids[1], expect.anything()),
        );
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

        fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));
        fireEvent.click(readModeButton("パス"));
        // 確かめている間も「パス」と出す。
        expect(isSelected(readModeButton("パス"))).toBe(true);
        selectAndStartReading("詰み");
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
        selectAndStartReading("読む");
        writeElsewhere('"stop"');
        fireEvent.click(readModeButton("パス"));
        writeElsewhere('"read"');
        await act(async () => {
            answerLegalMoves(["3c3d", "pass"]);
        });
        expect(onOps).not.toHaveBeenCalled();
        expect(isSelected(readModeButton("読む"))).toBe(true);
    });

    it("全体の解析を始めて終わるまで、別のタブが選んだ読み方を書き換えない", async () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy();
        const analysis = createAnalysis({
            startFull: vi.fn(async () => {
                // 別のタブが「詰み」を選んだ（storage の知らせは、まだこのタブに届いていない）。
                localStorage.setItem("shogi:studyReadMode", '"mate"');
            }),
        });
        render(<Harness initialDoc={doc} analysis={analysis} mate={createMate()} />);
        confirmFullAnalysis();
        await waitFor(() => expect(analysis.startFull).toHaveBeenCalled());
        await act(async () => {
            await vi.mocked(analysis.startFull).mock.results[0].value;
        });
        expect(localStorage.getItem("shogi:studyReadMode")).toBe('"mate"');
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
        fireEvent.click(navigation().getByRole("button", { name: "1 手戻る（←）" }));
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
        let rejectPass = (): void => {};
        const saved = new Promise<boolean>((resolve) => {
            rejectPass = () => resolve(false);
        });
        const save = vi.fn(() => saved);
        render(
            <Harness
                initialDoc={doc}
                analysis={analysis}
                fetchLegalMoves={async () => ["7g7f", "pass"]}
                interceptOps={(ops) =>
                    ops.some((op) => op.type === "addMoves" && op.moves.includes("pass"))
                        ? save()
                        : undefined
                }
            />,
        );
        await act(async () => fireEvent.click(readModeButton("パス")));
        await act(async () => {
            expect(save).toHaveBeenCalledOnce();
            rejectPass();
            await saved;
        });
        expect(analysis.startDeep).not.toHaveBeenCalledWith(
            studyChildNodeId(ids[0], "pass"),
            expect.anything(),
        );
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

    it("「詰み」で読んでいる間に最短手順を求めても、読み方は変えず、求め終えても詰みを調べ直さない", async () => {
        useReadingTimers();
        localStorage.setItem("shogi:studyReadMode", '"mate"');
        const { doc } = createTestStudy();
        const analysis = createAnalysis({});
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
        await runReadingDecision();
        fireEvent.click(screen.getByRole("button", { name: "最短手順を求める" }));
        const shortest = {
            ...mate,
            runningNodeId: doc.tree.rootId,
            runningKind: "shortest" as const,
        };
        view.rerender(<Harness initialDoc={doc} analysis={analysis} mate={shortest} />);
        await runReadingDecision();
        expect(mate.startShortest).toHaveBeenCalled();
        expect(isSelected(readModeButton("詰み"))).toBe(true);
        view.rerender(<Harness initialDoc={doc} analysis={analysis} mate={mate} />);
        await runReadingDecision();
        expect(mate.start).not.toHaveBeenCalled();
        expect(analysis.startDeep).not.toHaveBeenCalled();
    });

    it("最短手順を求めている間に候補手の数を変えたら、求め終えてから新しい数で読み直す", async () => {
        useReadingTimers();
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
        await runReadingDecision();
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
        await runReadingDecision();
        expect(reading.startDeep).not.toHaveBeenCalled();
        expect(start).not.toHaveBeenCalled();
        rerender(renderReading(changed));
        await runReadingDecision();
        expect(start).toHaveBeenCalledWith(nodeId, 5);
        await runReadingDecision();
        expect(start).toHaveBeenCalledTimes(1);
        expect(reading.continueDeep).not.toHaveBeenCalled();
        expect(screen.queryByText("この局面は読み終えました。局面を移ると読みます")).toBeNull();
    });

    it("止めたまま最短手順を求めても、「解析」は入れない", async () => {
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
        fireEvent.click(readModeButton("詰み"));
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

        fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));
        fireEvent.click(readModeButton("パス"));
        fireEvent.click(readModeButton("パス"));
        await act(async () => {
            answerLegalMoves(["3c3d", "pass"]);
        });
        await waitFor(() =>
            expect(analysis.startDeep).toHaveBeenCalledWith(
                studyChildNodeId(ids[1], "pass"),
                expect.anything(),
            ),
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
            /今の読み深さ 13 を読んでいます・1\d 秒・482 万局面・毎秒 39 万局面/,
        );
        expect(panel.textContent).toContain("7六歩");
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
                    "read",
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

        fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));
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
        fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));
        const panel = screen.getByRole("region", { name: "候補手" });
        expect(within(panel).queryByRole("button", { name: "その局面へ" })).toBeNull();
        expect(screen.queryByText(/開始局面を読んでいます/)).toBeNull();
        // 見ている局面を読んでいることにし、前の局面の深さは出さない。
        expect(screen.getByText("開いている局面を読み続けます。1手目を読んでいます")).toBeTruthy();
    });

    it("キーの長押しでは途中の局面を読まず、止まった局面だけを読む", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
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
        await runReadingDecision();
        fireEvent.keyDown(document.body, { key: "ArrowRight" });
        await runReadingDecision();
        expect(analysis.startDeep).toHaveBeenCalledWith(ids[1], expect.anything());
        for (let i = 0; i < 2; i++) {
            fireEvent.keyDown(document.body, { key: "ArrowRight", repeat: true });
            await act(() => vi.advanceTimersByTimeAsync(90));
        }
        expect(analysis.startDeep).toHaveBeenCalledTimes(1);
        await act(() => vi.advanceTimersByTimeAsync(70));
        expect(analysis.startDeep).toHaveBeenCalledTimes(2);
        expect(analysis.startDeep).toHaveBeenLastCalledWith(ids[3], expect.anything());

        fireEvent.keyDown(document.body, { key: "ArrowLeft", repeat: true });
        fireEvent.click(readModeButton("停止"));
        await act(() => vi.advanceTimersByTimeAsync(200));
        expect(analysis.startDeep).toHaveBeenCalledTimes(2);
    });

    it("自動で読む間に局面を移り、前の読みが止まる前に戻ったら、戻った局面を読み直す", async () => {
        useReadingTimers();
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
        await runReadingDecision();
        fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));
        await runReadingDecision();
        expect(analysis.startDeep).toHaveBeenCalledWith(ids[1], expect.anything());
        // 開始局面の読みはまだ止まっていない（live が残っている）うちに戻る。
        fireEvent.click(navigation().getByRole("button", { name: "1 手戻る（←）" }));
        await runReadingDecision();
        expect(analysis.startDeep).toHaveBeenLastCalledWith(doc.tree.rootId, expect.anything());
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

    it("この局面を深く解析している間は、別の局面の行を出さない", () => {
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
    });
});

describe("StudyWorkspaceView の文書と局面の表示", () => {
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
        expect(candidates.getAllByTitle("☖8四歩(83)")).not.toHaveLength(0);
        expect(candidates.queryByTitle("☗6六歩(67)")).toBeNull();

        fireEvent.click(navigation().getByRole("button", { name: "1 手戻る（←）" }));

        expect(candidates.getAllByTitle("☗6六歩(67)")).not.toHaveLength(0);
        fireEvent.click(
            candidates.getByRole("button", { name: "候補 1 の読み筋を変化として追加" }),
        );
        fireEvent.click(screen.getByRole("button", { name: "分岐を作る" }));
        expect(currentMove()).toContain("☗6六歩(67)");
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
            fireEvent.click(screen.getByLabelText(/^5g 先手の歩/, { selector: "button" }));
            await act(async () => {
                fireEvent.click(screen.getByLabelText(/^5f 空マス/, { selector: "button" }));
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
        fireEvent.click(dialog.getByRole("button", { name: "キャンセル" }));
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

    it("同じ AI の旧形式の層が 8 個あっても別の時間で開始できる", () => {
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
        expect(dialog.queryByRole("note")).toBeNull();
        const start = dialog.getByRole("button", { name: "5 局面を解析する" }) as HTMLButtonElement;
        expect(start.disabled).toBe(false);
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

        fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));
        fireEvent.change(comment(), { target: { value: tooLong } });
        fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));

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
        fireEvent.click(navigation().getByRole("button", { name: "1 手戻る（←）" }));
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
        using scrollIntoView = vi
            .spyOn(Element.prototype, "scrollIntoView")
            .mockImplementation(() => {});
        render(<Harness initialDoc={createTestStudy().doc} />);

        fireEvent.keyDown(document, { key: "ArrowRight" });
        fireEvent.keyDown(document, { key: "End" });

        expect(currentMove()).toContain("☖8四歩(83)");
        expect(scrollIntoView).not.toHaveBeenCalled();
    });

    it("変化の中の枝分かれは、どの枝も「変化」として個別に消せる（本譜とは呼ばない）", async () => {
        const { doc, ids } = createTestStudy();
        const head = studyChildNodeId(ids[0], "5g5f");
        const first = studyChildNodeId(head, "3c3d");
        const nested = applyStudyOps(doc, [
            { type: "addMoves", parentId: ids[0], moves: ["5g5f", "3c3d", "2g2f"] },
            { type: "addMoves", parentId: head, moves: ["8c8d"] },
        ]);
        const onOps = vi.fn();
        render(<Harness initialDoc={nested} onOps={onOps} />);

        fireEvent.click(
            within(moveList()).getByRole("button", { name: /変化\s*☗5六歩\(57\)\s*3 手/ }),
        );
        fireEvent.keyDown(document, { key: "ArrowRight" });
        expect(currentMove()).toContain("☖3四歩(33)");
        const sibling = within(moveList()).getByRole("button", {
            name: /変化\s*☖8四歩\(83\)\s*1 手/,
        });
        expect(sibling.textContent).not.toContain("本譜");
        expect(
            within(moveList()).getByRole("button", { name: "変化 ☖8四歩(83) を削除" }),
        ).toBeTruthy();

        fireEvent.click(within(moveList()).getByRole("button", { name: "いま見ている変化を削除" }));
        const dialog = await screen.findByRole("alertdialog");
        expect(dialog.textContent).toContain("2手目 ☖3四歩(33) から先の 2 手");
        fireEvent.click(within(dialog).getByRole("button", { name: "削除する" }));

        expect(onOps).toHaveBeenCalledWith([{ type: "deleteSubtree", nodeId: first }]);
        await waitFor(() => expect(currentMove()).toContain("☗5六歩(57)"));
        fireEvent.keyDown(document, { key: "ArrowRight" });
        expect(currentMove()).toContain("☖8四歩(83)");
    });

    it("上限などで手を足せないときの通知は、次の操作で消えずに残る", async () => {
        const { doc } = createTestStudy();
        render(
            <Harness initialDoc={doc} fetchLegalMoves={async () => ["7g7f", "5g5f"]} rejectOps />,
        );

        fireEvent.click(screen.getByLabelText(/^5g 先手の歩/, { selector: "button" }));
        await act(async () => {
            fireEvent.click(screen.getByLabelText(/^5f 空マス/, { selector: "button" }));
        });

        // 呼び出し側が拒否して文書を変えなかった → 元の局面に戻り、理由が出ている。
        await waitFor(() => expect(currentMove()).toContain("開始局面"));
        expect(screen.getByRole("alert").textContent).toContain("局面の数が上限に達しました");
        // 続けて別の操作をしても、通知は残る。
        fireEvent.keyDown(document, { key: "ArrowRight" });
        expect(screen.getByRole("alert").textContent).toContain("局面の数が上限に達しました");
    });

    describe("ログインが切れて編集できないとき", () => {
        it("画面を残して操作を止め、ログインし直す案内を出す。書きかけのコメントは保存せずに残す", async () => {
            vi.useFakeTimers({ shouldAdvanceTime: true });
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
            await advanceAutosave();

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
            await advanceAutosave();
            expect(onOps).toHaveBeenCalledWith([
                { type: "setComment", nodeId: ids[0], value: "書きかけ" },
            ]);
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
            const saveProblem = () => screen.getByRole("button", { name: "クラウドの上限超過" });
            fireEvent.click(saveProblem());
            fireEvent.click(screen.getByRole("button", { name: "もう一度保存する" }));
            expect(onRetrySave).toHaveBeenCalledTimes(1);
            fireEvent.click(saveProblem());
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
            fireEvent.click(saveProblem());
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
            vi.useFakeTimers({ shouldAdvanceTime: true });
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
            await advanceAutosave();
            expect(onOps).toHaveBeenCalledWith([
                { type: "setComment", nodeId: ids[0], value: "戻ってきた下書き" },
            ]);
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

    it("観戦から開いた局面を、その後の画面更新で巻き戻さず復帰先に記録する", () => {
        const { doc, ids } = createTestStudy();
        const onViewChange = vi.fn();
        const props: ComponentProps<typeof StudyWorkspace> = {
            doc,
            onApplyOps: vi.fn(),
            onViewChange,
            saveStatus: LOCAL_STATUS,
            engineOptions: [],
            manifestUrl: "",
            engine: { kind: "wasm", name: "rshogi", version: null, appVersion: "1" },
            initialView: { currentNodeId: ids[0], rememberOnOpen: true },
        };
        const view = render(<StudyWorkspace {...props} />);
        expect(onViewChange).toHaveBeenLastCalledWith({ currentNodeId: ids[0] });
        fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));
        view.rerender(<StudyWorkspace {...props} />);
        expect(onViewChange).toHaveBeenLastCalledWith({ currentNodeId: ids[1] });
    });

    it("前回の盤の向きで開き、反転したら向きだけを保存に渡す", () => {
        const { doc, ids } = createTestStudy();
        const onViewChange = vi.fn();
        render(
            <StudyWorkspace
                doc={doc}
                onApplyOps={vi.fn()}
                onViewChange={onViewChange}
                saveStatus={LOCAL_STATUS}
                engineOptions={[]}
                manifestUrl=""
                engine={{ kind: "wasm", name: "rshogi", version: null, appVersion: "1" }}
                initialView={{ currentNodeId: ids[1], flipBoard: true }}
            />,
        );
        const flip = screen.getByRole("button", { name: "盤面を反転" });
        expect(flip.getAttribute("aria-pressed")).toBe("true");
        fireEvent.click(flip);
        expect(flip.getAttribute("aria-pressed")).toBe("false");
        expect(onViewChange.mock.calls).toEqual([[{ flipBoard: false }]]);
    });

    describe("コメントの下書きと、あとから届く保存の結果・他の端末の変更", () => {
        const comment = () => commentTextbox() as HTMLTextAreaElement;
        const next = () =>
            fireEvent.click(navigation().getByRole("button", { name: "1 手進む（→）" }));
        const back = () =>
            fireEvent.click(navigation().getByRole("button", { name: "1 手戻る（←）" }));
        beforeEach(() => {
            vi.useFakeTimers({ shouldAdvanceTime: true });
        });

        it("ロック解除後は最新のコメントを確認するまで下書きを保存せず、競合したら両方を示して選ばせる", async () => {
            const { doc, ids } = createTestStudy();
            const nodeId = ids[0];
            const onOps = vi.fn();
            const props: ComponentProps<typeof StudyWorkspace> = {
                doc: applyStudyOps(doc, [{ type: "setComment", nodeId, value: "コメント A" }]),
                initialCommentDrafts: [{ nodeId, text: "書きかけ B", base: "コメント A" }],
                onApplyOps: onOps,
                saveStatus: LOCAL_STATUS,
                engineOptions: [],
                manifestUrl: "",
                engine: { kind: "wasm", name: "rshogi", version: null, appVersion: "1" },
            };
            const view = render(<StudyWorkspace {...props} locked commentBaseConfirmed={false} />);
            view.rerender(<StudyWorkspace {...props} commentBaseConfirmed={false} />);
            expect(comment().value).toBe("書きかけ B");
            await advanceAutosave();
            expect(onOps).not.toHaveBeenCalled();

            const latest = applyStudyOps(props.doc, [
                { type: "setComment", nodeId, value: "コメント C" },
            ]);
            view.rerender(<StudyWorkspace {...props} doc={latest} commentBaseConfirmed />);
            const prompt = screen
                .getByRole("group", { name: "書きかけの扱い" })
                .closest("section") as HTMLElement;
            expect(comment().value).toBe("書きかけ B");
            expect(prompt.textContent).toContain("コメント C");
            expect(within(prompt).getByRole("button", { name: "書きかけを使う" })).toBeTruthy();
            expect(within(prompt).getByRole("button", { name: "捨てる" })).toBeTruthy();
            await advanceAutosave();
            expect(onOps).not.toHaveBeenCalled();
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

        const prompt = () =>
            screen.getByRole("group", { name: "書きかけの扱い" }).closest("section") as HTMLElement;
        const queryPrompt = () => screen.queryByRole("group", { name: "書きかけの扱い" });
        const unsavedMark = () =>
            within(moveList()).queryByRole("img", {
                name: "書きかけのコメントがあります（保存されていません）",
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
            await advanceAutosave();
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
            await advanceAutosave();
            expect(onOps).not.toHaveBeenCalled();
            // 長すぎる間は「書きかけを使う」を押せない（短くすれば押せる）。
            const use = within(prompt()).getByRole("button", { name: "書きかけを使う" });
            expect((use as HTMLButtonElement).disabled).toBe(true);

            fireEvent.click(within(prompt()).getByRole("button", { name: "捨てる" }));
            expect(comment().value).toBe("別の画面のコメント");
            expect(unsavedMark()).toBeNull();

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

    it("前回のタブで開き、タブを替えたら保存に渡す", () => {
        const { doc, ids } = createTestStudy();
        const onViewChange = vi.fn();
        render(
            <StudyWorkspace
                doc={doc}
                onApplyOps={vi.fn()}
                onViewChange={onViewChange}
                saveStatus={LOCAL_STATUS}
                engineOptions={[]}
                manifestUrl=""
                engine={{ kind: "wasm", name: "rshogi", version: null, appVersion: "1" }}
                initialView={{ currentNodeId: ids[1], mobileTab: "moves" }}
            />,
        );
        expect(screen.getByRole("tab", { name: "棋譜" }).getAttribute("aria-selected")).toBe(
            "true",
        );
        fireEvent.click(screen.getByRole("tab", { name: "グラフ" }));
        expect(onViewChange.mock.calls).toEqual([[{ mobileTab: "graph" }]]);
    });

    it("候補手の空の欄から全体の解析の確認を開き、閉じると押したボタンに戻る", async () => {
        const analysis = createAnalysis({ fullTargetCount: 5 });
        render(<Harness initialDoc={createTestStudy().doc} analysis={analysis} />);
        const panel = within(screen.getByRole("region", { name: "候補手" }));
        expect(panel.getByText("上の「解析」を入れると、この局面の候補手が出ます。")).toBeTruthy();
        const start = panel.getByRole("button", { name: "全体を解析" });
        start.focus();
        fireEvent.click(start);
        expect(screen.getByRole("dialog")).toBeTruthy();
        fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
        await waitFor(() => expect(document.activeElement).toBe(start));
    });

    it("「詰み」を選んでいる間は、帯に候補手の値でなく詰みの答えを見える文字で出す", () => {
        const { doc } = createTestStudy([cp(120)]);
        const mate = createMate({
            results: new Map<string, StudyMateState>([
                [
                    doc.tree.rootId,
                    {
                        status: "done",
                        mate: { kind: "noMate" },
                        mateMs: 50,
                        threat: null,
                        threatMs: null,
                    },
                ],
            ]),
        });
        render(<Harness initialDoc={doc} mate={mate} />);
        const band = screen.getByRole("status", { name: "この局面の最善手" });
        expect(band.textContent).toContain("+120");
        fireEvent.click(readModeButton("詰み"));
        expect(within(band).getByText("詰みなし").classList.contains("sr-only")).toBe(false);
        expect(band.textContent).not.toContain("+120");
        fireEvent.click(readModeButton("読む"));
        expect(band.textContent).toContain("+120");
    });

    it("解き直しの問題を開いている間は、「メニュー」からパスを足せない", () => {
        localStorage.setItem("shogi:studyPassEnabled", "true");
        const { doc, ids } = createTestStudy();
        render(
            <Harness
                initialDoc={applyStudyOps(doc, [
                    { type: "ensureLayer", spec: TEST_LAYER_SPEC, display: { label: "テスト" } },
                    putScoreOp(ids[0], cp(30), { pv: ["7g7f"] }),
                    putScoreOp(ids[1], cp(20), { pv: ["8c8d", "2g2f"] }),
                    putScoreOp(ids[2], cp(900), { pv: ["2g2f"] }),
                ])}
            />,
        );
        const pass = () => {
            fireEvent.click(screen.getByRole("button", { name: "研究ノートの操作" }));
            const sheet = screen.getByRole("dialog", { name: "研究ノートの操作" });
            const { disabled } = within(sheet).getByRole<HTMLButtonElement>("button", {
                name: "パス",
            });
            fireEvent.click(within(sheet).getByRole("button", { name: "閉じる" }));
            return disabled;
        };
        expect(pass()).toBe(false);
        fireEvent.click(screen.getByRole("tab", { name: "グラフ" }));
        fireEvent.click(screen.getByRole("button", { name: "悪手を解き直す" }));
        expect(pass()).toBe(true);
    });

    it("読んでいる間の段と局面数は、帯ではなく候補手の欄の見出しに 1 段で出す", () => {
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
        expect(band?.textContent).not.toContain("7.6 億局面");
        const heading = screen.getByRole("region", { name: "今の読み" });
        expect(heading.querySelectorAll("p")).toHaveLength(1);
        expect(heading.textContent).toContain("7.6 億局面");
    });

    it("今の読みが記録に届く前は、候補手の欄の見出しの頭に、並べているのが記録の候補手だと出す", () => {
        localStorage.setItem("shogi:studyReadMode", '"read"');
        const { doc } = createTestStudy([cp(120), cp(0), cp(0), cp(0), cp(0)]);
        const analysis = createAnalysis({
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
                        { rank: 1, score: cp(-300), depth: 5, seldepth: null, pv: ["7g7f"] },
                    ],
                },
            },
        });
        render(<Harness initialDoc={doc} analysis={analysis} />);
        const heading = screen.getByRole("region", { name: "今の読み" });
        expect(heading.textContent).toMatch(/^今の読み記録（深さ 15）・/);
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
        expect(screen.getByRole("status", { name: "この局面の最善手" }).textContent).toContain(
            "未解析",
        );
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
        const band = () =>
            screen.getByRole("status", { name: /^(この局面の最善手|指した手と最善手)$/ });
        expect(band().textContent).toContain("+0");

        fireEvent.click(screen.getByRole("tab", { name: "グラフ" }));
        const review = screen.getByRole("region", { name: "見直す手" });
        fireEvent.click(within(review).getByRole("button", { name: /悪手.*3四歩/ }));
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
            {
                type: "setSource",
                nodeId: ids[0],
                value: { kind: "kif", score: cp(-48), pv: null, elapsedMs: null },
            },
        ]);
        render(<Harness initialDoc={withDeep} />);
        fireEvent.click(screen.getByRole("tab", { name: "グラフ" }));

        // 線の値と帯の値を別々に並べず、帯と同じ値を 1 つだけ、どの読みか・深さを添えて出す。
        const header = graphRegion().firstElementChild?.textContent ?? "";
        expect(header).toContain("RAMU深さ22+61棋譜の値-48");
        expect(header.match(/\+61/g)).toHaveLength(1);
        expect(header).not.toContain("自動読み");
        expect(header).not.toContain("1秒");
        expect(header).not.toContain("30秒");
        expect(screen.getByRole("status", { name: "この局面の最善手" }).textContent).toContain(
            "+61",
        );
    });

    it("局面の帯では深い記録と浅い途中値を並べ、追いついたら途中値を主表示にする", () => {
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
        expect(
            isSelected(
                readModeButton("読む", band().closest("[data-study-analysis-band]") as HTMLElement),
            ),
        ).toBe(true);
        expect(band().querySelectorAll("[data-study-band-row]")).toHaveLength(1);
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
        expect(band().querySelectorAll("[data-study-band-row]")).toHaveLength(2);
        // 並べたときに指し手が長くても、各段内で折り返さない。
        expect(band().querySelector('[title="☗7六歩(77)"]')?.parentElement?.classList).toContain(
            "truncate",
        );
        expect(band().textContent).toContain("7六歩");
        expect(band().textContent).toContain("-300");
        expect(band().textContent).toContain("深さ 15");
        expect(band().textContent).toContain("+120");

        view.rerender(
            <Harness
                initialDoc={doc}
                analysis={createAnalysis({ mode: "deep", live: live(23, ["2g2f"]) })}
            />,
        );
        expect(band().querySelectorAll("[data-study-band-row]")).toHaveLength(1);
        expect(band().textContent).toContain("2六歩");
        expect(band().textContent).toContain("深さ 23");
        // 今の読みが記録を超えたら、記録は出さない（2 つの値を並べない）。
        expect(band().textContent).not.toContain("記録");
        expect(band().textContent).not.toContain("+120");
    });

    it("評価値の無い記録でも、最善手があれば帯に出す", () => {
        const { doc, ids } = createTestStudy([cp(0), cp(0), cp(0), cp(0), cp(0)]);
        const withPv = applyStudyOps(doc, [
            putScoreOp(ids[0], null, { depth: 16, pv: ["2g2f", "8c8d"] }),
        ]);
        render(<Harness initialDoc={withPv} />);
        const band = screen.getByRole("status", { name: "この局面の最善手" });
        expect(band.textContent).toContain("2六歩");
        expect(band.textContent).toContain("深さ 16");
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
        await waitFor(() =>
            expect(analysis.startDeep).toHaveBeenCalledWith(doc.tree.rootId, expect.anything()),
        );

        fireEvent.click(screen.getByRole("button", { name: "1手進む" }));
        expect(band().textContent).toContain("準備中…");
        expect(band().textContent).not.toContain("未解析");
        await waitFor(() =>
            expect(analysis.startDeep).toHaveBeenCalledWith(ids[1], expect.anything()),
        );
    });

    it("自動で読むで読み終えたら、局面の帯に止まったラムと読み終えたことを出す", async () => {
        useReadingTimers();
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
        await runReadingDecision();
        rerender(
            <Harness
                initialDoc={doc}
                analysis={{ ...reading, mode: null, live: null, continuableDeepNodeId: null }}
            />,
        );
        const band = screen.getByRole("status", { name: "この局面の最善手" });
        const bandBox = band.parentElement as HTMLElement;
        // 画面には短く出し、読み上げの領域（先に置いてある）には全文を入れる。
        expect(within(bandBox).getByText("読み終えました。局面を移ると読みます")).toBeTruthy();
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

        fireEvent.click(screen.getByLabelText(/^7g 先手の歩/, { selector: "button" }));
        await act(async () => {
            fireEvent.click(screen.getByLabelText(/^7f 空マス/, { selector: "button" }));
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

    it("タブの下の保存の帯は、ログインが切れて保存が止まっているときだけ出す", () => {
        const onLogin = vi.fn();
        const view = render(<Harness initialDoc={createTestStudy().doc} onLogin={onLogin} />);
        expect(screen.queryByText("このブラウザだけに保存")).toBeNull();
        view.unmount();

        render(
            <Harness
                initialDoc={createTestStudy().doc}
                onLogin={onLogin}
                saveStatus={{ ...SYNCED_STATUS, state: "local", reason: "signed_out" }}
            />,
        );
        expect(screen.getByText("このブラウザだけに保存")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "ログインして再開" }));
        expect(onLogin).toHaveBeenCalledTimes(1);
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
            within(nav()).queryByRole("button", { name: /^本譜へ/ }) as HTMLButtonElement | null;
        expect(backToMain()).toBeNull();

        fireEvent.click(screen.getByLabelText(/^2g 先手の歩/, { selector: "button" }));
        await act(async () => {
            fireEvent.click(screen.getByLabelText(/^2f 空マス/, { selector: "button" }));
        });
        fireEvent.click(screen.getByRole("tab", { name: "候補手" }));
        expect(backToMain()?.getAttribute("aria-label")).toBe("本譜へ（1 / 1 手目）");
        expect(within(nav()).getByText("1/1")).toBeTruthy();

        fireEvent.click(backToMain() as HTMLButtonElement);
        expect(backToMain()).toBeNull();
    });

    it("表題は「メニュー」から変える", async () => {
        const onOps = vi.fn();
        render(<Harness initialDoc={createTestStudy().doc} onOps={onOps} />);
        fireEvent.click(screen.getByRole("button", { name: "研究ノートの操作" }));
        fireEvent.click(screen.getByRole("button", { name: /表題を変更/ }));
        fireEvent.change(screen.getByRole("textbox", { name: "研究ノートの表題" }), {
            target: { value: "新しい表題" },
        });
        fireEvent.click(screen.getByRole("button", { name: "変更する" }));
        await waitFor(() =>
            expect(onOps).toHaveBeenCalledWith([{ type: "setTitle", value: "新しい表題" }]),
        );
        await waitFor(() =>
            expect(document.activeElement).toBe(
                screen.getByRole("button", { name: "研究ノートの操作" }),
            ),
        );
    });

    it("表題のダイアログを開いたまま編集できなくなったら閉じ、戻っても開き直さない", () => {
        const doc = createTestStudy().doc;
        const view = render(<Harness initialDoc={doc} />);
        fireEvent.click(screen.getByRole("button", { name: "研究ノートの操作" }));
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
        fireEvent.click(screen.getByRole("button", { name: "研究ノートの操作" }));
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
        const menuButton = screen.getByRole("button", { name: "研究ノートの操作" });
        menuButton.focus();
        fireEvent.click(menuButton);
        const sheet = screen.getByRole("dialog", { name: "研究ノートの操作" });
        const items = within(sheet)
            .getAllByRole("button")
            .map((button) => button.textContent);
        expect(items.slice(0, 3)).toEqual(["解析の設定RAMU・4 スレッド", "コメントを開く", "共有"]);
        expect(within(sheet).queryByRole("button", { name: "キーボード操作" })).toBeNull();
        // 書き出しは「コピー・保存」に分け、パスを指す操作は置かない。
        expect(within(sheet).queryByRole("button", { name: /棋譜をコピー/ })).toBeNull();
        expect(within(sheet).queryByRole("button", { name: /パスを指す/ })).toBeNull();
        expect(within(sheet).queryByText("入力・取り込み")).toBeNull();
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

    it("保存に失敗したら、帯を足さずに知らせと「操作」の印で伝え、操作の先頭に理由と再送を出す", () => {
        const doc = createTestStudy().doc;
        const onRetrySave = vi.fn();
        const view = render(<Harness initialDoc={doc} onRetrySave={onRetrySave} />);
        const root = view.container.querySelector("[data-study-workspace]") as HTMLElement;
        const rows = root.children.length;
        view.rerender(
            <Harness
                initialDoc={doc}
                onRetrySave={onRetrySave}
                saveStatus={{ state: "error", reason: "rejected", limit: null, retrying: false }}
            />,
        );
        expect(root.children.length).toBe(rows);
        expect(screen.getByRole("alert").textContent).toContain("クラウドへの保存に失敗しました");

        fireEvent.click(
            screen.getByRole("button", {
                name: "研究ノートの操作（確認が必要なことがあります）",
            }),
        );
        const sheet = screen.getByRole("dialog", { name: "研究ノートの操作" });
        fireEvent.click(within(sheet).getByRole("button", { name: "もう一度保存する" }));
        expect(onRetrySave).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole("dialog", { name: "研究ノートの操作" })).toBeNull();
    });

    it("手の無いノートでは、棋譜と候補手の空の欄で、盤で指すと記録されると案内する", () => {
        const empty = createStudyDocumentFromMoves({
            id: "empty",
            title: "平手",
            origin: { kind: "paste", ref: null },
            startSfen: "startpos",
            moves: [],
        });
        const text = "盤で指すと、手がここに記録されます";
        render(<Harness initialDoc={empty} />);
        expect(screen.getByText(text)).toBeTruthy();
        expect(screen.queryByRole("button", { name: "全体を解析" })).toBeNull();
        fireEvent.click(screen.getByRole("tab", { name: "棋譜" }));
        expect(screen.getByText(text)).toBeTruthy();
    });

    it("「コピー・保存」は棋譜・局面を書き出し、通知で知らせて閉じる", async () => {
        const writeText = vi.fn(async (_text: string) => {});
        vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
        try {
            localStorage.setItem("shogi:studyBookRecording", "true");
            render(
                <Harness
                    initialDoc={createTestStudy().doc}
                    bookStore={{ readBookRecords: vi.fn() }}
                    onSaveKifuFile={() => {}}
                    onPlayFromPosition={() => {}}
                />,
            );
            const copyButton = screen.getByRole("button", { name: "コピー・保存・対局" });
            copyButton.focus();
            fireEvent.click(copyButton);
            const sheet = screen.getByRole("dialog", { name: "コピー・保存・対局" });
            expect(
                within(sheet)
                    .getAllByRole("button")
                    .map((item) => item.getAttribute("aria-label") ?? item.textContent),
            ).toEqual([
                "棋譜をコピー（KIF）",
                "棋譜をコピー（CSA）",
                "局面をコピー（SFEN）",
                "棋譜をファイルに保存（KIF）",
                "棋譜をファイルに保存（CSA）",
                "定跡用に書き出す",
                "ここから対局",
                "閉じる",
            ]);
            await waitFor(() => expect(sheet.contains(document.activeElement)).toBe(true));
            fireEvent.click(within(sheet).getByRole("button", { name: "棋譜をコピー（KIF）" }));
            await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
            expect(await screen.findByText(/を KIF でコピーしました/)).toBeTruthy();
            expect(screen.queryByRole("dialog", { name: "コピー・保存・対局" })).toBeNull();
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
        fireEvent.click(screen.getByRole("button", { name: "研究ノートの操作" }));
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
        const menuButton = screen.getByRole("button", { name: "研究ノートの操作" });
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
        const menuButton = screen.getByRole("button", { name: "研究ノートの操作" });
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
        fireEvent.click(screen.getByRole("button", { name: "研究ノートの操作" }));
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
        fireEvent.click(screen.getByRole("button", { name: "研究ノートの操作" }));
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
