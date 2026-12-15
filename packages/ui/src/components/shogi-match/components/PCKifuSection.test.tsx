import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ShogiMatchProvider } from "../ShogiMatchContext";
import type { GameMode } from "../types";
import { PCKifuSection } from "./PCKifuSection";

let gameMode: GameMode = "reviewing";

vi.mock("../contexts/MatchStateContext", () => ({
    useMatchState: () => ({ gameMode, displaySettings: {} }),
}));
vi.mock("../contexts/AnalysisContext", () => ({
    useAnalysis: () => ({
        analysisSettings: { parallelWorkers: 0, batchAnalysisTimeMs: 1000 },
        nnueList: [],
        presetConfigs: [],
        analysisNnueSelection: { presetKey: null, nnueId: null },
        analyzingState: { type: "none" },
        batchAnalysis: null,
    }),
}));
vi.mock("../contexts/NavigationContext", () => ({
    useNavigation: () => ({
        navigationState: { currentPly: 0, totalPly: 0 },
        navigationHandlers: {},
        kifMoves: [],
        displayEvalHistory: [],
        positionHistory: [],
        isMatchRunning: gameMode === "playing",
    }),
}));
vi.mock("./EvalGraph", () => ({ EvalGraph: () => <div data-testid="eval-graph" /> }));
vi.mock("./EvalGraphModal", () => ({ EvalGraphModal: () => null }));
let kifuPanelProps: Record<string, unknown> = {};
vi.mock("./KifuPanel", () => ({
    KifuPanel: (props: Record<string, unknown>) => {
        kifuPanelProps = props;
        return null;
    },
}));
vi.mock("./CurrentPositionAiHintPanel", () => ({ CurrentPositionAiHintPanel: () => null }));

afterEach(cleanup);

function renderSection(
    mode: GameMode,
    config: { evalGraphPinned?: boolean; viewerMode?: boolean; spectateMode?: boolean } = {},
) {
    gameMode = mode;
    const ui = () => (
        <ShogiMatchProvider config={config}>
            <PCKifuSection />
        </ShogiMatchProvider>
    );
    const view = render(ui());
    return {
        setMode: (next: GameMode) => {
            gameMode = next;
            view.rerender(ui());
        },
    };
}

const expanded = () =>
    screen.getByRole("button", { name: /評価値グラフ/ }).getAttribute("aria-expanded");

describe("PCKifuSection: 評価値グラフを最初に開いておくか", () => {
    it.each<GameMode>(["playing", "paused"])(
        "対局中（%s）は既定で閉じている（開閉はできる）",
        (mode) => {
            renderSection(mode);
            expect(expanded()).toBe("false");
        },
    );

    it.each<GameMode>(["reviewing", "editing"])(
        "対局していないとき（%s）は既定で開いている（開閉はできる）",
        (mode) => {
            renderSection(mode);
            expect(expanded()).toBe("true");
        },
    );

    it("検討中に開いていたグラフは、対局を始めると閉じ、対局が終わるとまた開く", () => {
        const view = renderSection("reviewing");
        expect(expanded()).toBe("true");

        view.setMode("playing");
        expect(expanded()).toBe("false");

        view.setMode("reviewing");
        expect(expanded()).toBe("true");
    });

    it("棋譜ビューア（evalGraphPinned）では常に開いていて、折りたたみの操作が無い", () => {
        renderSection("reviewing", { evalGraphPinned: true });

        expect(screen.getByText("評価値グラフ")).toBeTruthy();
        expect(screen.getByTestId("eval-graph")).toBeTruthy();
        expect(screen.queryByRole("button", { name: /評価値グラフ/ })).toBeNull();
        expect(screen.queryByText("（クリックで展開）")).toBeNull();
    });
});

describe("PCKifuSection: 棋譜を見るだけの画面（ビューア）", () => {
    const ANALYSIS_PROPS = [
        "onAnalyzePly",
        "onStartBatchAnalysis",
        "onAnalyzeNode",
        "onAnalyzeBranch",
        "onStartTreeBatchAnalysis",
        "onAddPvAsBranch",
    ];

    it("解析のタブを出さず、棋譜の欄にも解析・変化の追加の操作を渡さない", () => {
        renderSection("reviewing", { viewerMode: true });

        expect(screen.queryByText("AI解析")).toBeNull();
        for (const name of ANALYSIS_PROPS) {
            expect(kifuPanelProps[name], name).toBeUndefined();
        }
    });

    it.each([
        [{ viewerMode: true, spectateMode: true }, true],
        [{ viewerMode: true }, false],
        [{ spectateMode: true }, false],
        [{}, false],
    ] as const)("観戦の棋譜だけに評価値の色分けを渡す: %o", (config, enabled) => {
        renderSection("reviewing", config);
        expect(kifuPanelProps.colorEvalByAdvantage).toBe(enabled);
    });

    it("対局の画面では、これまでどおり解析のタブを出す", () => {
        renderSection("reviewing");

        expect(screen.getByText("AI解析")).toBeTruthy();
    });
});
