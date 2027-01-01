import { createInitialPositionState, type Player } from "@shogi/app-core";
import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { createRef, useState } from "react";
import { fn } from "storybook/test";
import { AnalysisProvider } from "../contexts/AnalysisContext";
import { MatchSettingsProvider } from "../contexts/MatchSettingsContext";
import { MatchStateProvider } from "../contexts/MatchStateContext";
import { NavigationProvider } from "../contexts/NavigationContext";
import type { PieceBoxConfig } from "../hooks/usePieceBox";
import type { PlayScreenConfig } from "../ShogiMatchContext";
import { ShogiMatchProvider } from "../ShogiMatchContext";
import type { Message } from "../types";
import { boardToGrid } from "../utils/positionUtils";
import { PlayPositionEditorPanel } from "./PlayControls";
import { PlayMobileLayout } from "./PlayMobileLayout";

// AI 対局の開始局面の編集。スマホは盤・持ち駒の下に、編集の操作の帯を下端に留める。

const position = createInitialPositionState();

function Providers({
    children,
    message = null,
    pieceBox,
}: {
    children: ReactNode;
    message?: Message | null;
    pieceBox?: Partial<PieceBoxConfig>;
}): ReactElement {
    const [editTurn, setEditTurn] = useState<Player>("sente");
    const sides = {
        sente: { role: "human" },
        gote: { role: "engine", engineId: "internal", skillLevel: { skillLevel: 20 } },
    };
    const play = {
        phase: "editing",
        editTurn,
        setEditTurn,
        closePositionEditor: fn(),
        cancelPositionEditor: fn(),
        hasEdits: false,
        resetToStartpos: fn(),
        openStudy: fn(),
        playerNames: { sente: "あなた", gote: "簡易AI" },
        hintCount: 0,
        startPly: 0,
        pieceBox: {
            owner: "sente",
            setOwner: fn(),
            picked: null,
            pick: fn(),
            moving: null,
            toggleMovingPromotion: fn(),
            returnMoving: fn(),
            release: fn(),
            arrange: fn(),
            ...pieceBox,
        },
        hintStatus: { phase: "idle" },
    } as unknown as PlayScreenConfig;
    const matchState = {
        position,
        grid: boardToGrid(position.board),
        sides,
        moves: [],
        canUndo: false,
        flipBoard: false,
        onFlipBoardChange: fn(),
        displaySettings: { showEngineReading: true },
        onDisplaySettingsChange: fn(),
        message,
        selection: null,
        moveShadow: null,
        promotionSelection: null,
        isMatchRunning: false,
        isPaused: false,
        isEditMode: true,
        editFromSquare: null,
        hideEmptyHandPieces: false,
        isDraggingPiece: false,
        boardSectionRef: createRef<HTMLDivElement>(),
        getHandInfo: (pos: "top" | "bottom") => {
            const owner: Player = pos === "top" ? "gote" : "sente";
            return { owner, hand: position.hands[owner], isActive: false, isAI: false };
        },
    } as unknown as ComponentProps<typeof MatchStateProvider>;
    const settings = {
        timeSettings: {
            sente: { mainMs: 600_000, byoyomiMs: 30_000, incrementMs: 0, enabled: true },
            gote: { mainMs: 600_000, byoyomiMs: 30_000, incrementMs: 0, enabled: true },
        },
        engineSearchLimits: { sente: { kind: "clock" }, gote: { kind: "clock" } },
        engineThreads: { sente: 0, gote: 4 },
        passRightsSettings: { enabled: false, senteInitialCount: 0, goteInitialCount: 0 },
        engineOptions: [{ id: "internal", kind: "internal", label: "簡易AI" }],
    } as unknown as ComponentProps<typeof MatchSettingsProvider>;
    const navigation = {
        kifMoves: [],
        navigationState: { currentPly: 0, totalPly: 0 },
        navigationHandlers: {},
        positionHistory: [],
    } as unknown as ComponentProps<typeof NavigationProvider>;
    const analysis = {
        analysisSettings: {},
        isAnalyzing: false,
        handleAnalyzeHintPly: async () => false,
    } as unknown as ComponentProps<typeof AnalysisProvider>;
    return (
        <ShogiMatchProvider config={{ play }}>
            <MatchStateProvider {...matchState}>
                <MatchSettingsProvider {...settings}>
                    <AnalysisProvider {...analysis}>
                        <NavigationProvider {...navigation}>{children}</NavigationProvider>
                    </AnalysisProvider>
                </MatchSettingsProvider>
            </MatchStateProvider>
        </ShogiMatchProvider>
    );
}

const meta = {
    title: "AI 対局/開始局面の編集",
    parameters: { layout: "fullscreen" },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/** スマホ: アプリの帯 (53px) の下に編集の画面。画面の幅と高さを変えて、下端の帯が駒台を覆わないかを見る。 */
export const スマホ: Story = {
    globals: { viewport: { value: "phone", isRotated: false } },
    render: () => (
        <Providers>
            <div className="h-[53px] border-b border-border bg-wafuu-washi-warm" />
            <PlayMobileLayout onOpenAbout={() => undefined} />
        </Providers>
    ),
};

/** スマホ: 置けない駒の警告などの知らせは、下端に留める欄の先頭に出す (帯の高さは変えない)。 */
export const スマホの知らせ: Story = {
    globals: { viewport: { value: "phone", isRotated: false } },
    render: () => (
        <Providers message={{ text: "二歩になる位置には置けません", type: "warning" }}>
            <div className="h-[53px] border-b border-border bg-wafuu-washi-warm" />
            <PlayMobileLayout onOpenAbout={() => undefined} />
        </Providers>
    ),
};

/** スマホ: 駒箱の駒を選んだ後。「先に指す人」の行と同じ場所に、次の操作を出す。 */
export const スマホで駒を選んだ後: Story = {
    globals: { viewport: { value: "phone", isRotated: false } },
    render: () => (
        <Providers pieceBox={{ picked: "P" }}>
            <div className="h-[53px] border-b border-border bg-wafuu-washi-warm" />
            <PlayMobileLayout onOpenAbout={() => undefined} />
        </Providers>
    ),
};

/** PC: 盤の右に置く編集の欄。 */
export const PCの欄: Story = {
    render: () => (
        <Providers>
            <div className="flex min-h-screen justify-end bg-background p-6">
                <div className="w-[400px]">
                    <PlayPositionEditorPanel />
                </div>
            </div>
        </Providers>
    ),
};

/** 横に倒したスマホ: 盤の右に置く、狭く低い欄。 */
export const 横に倒したスマホの欄: Story = {
    render: () => (
        <Providers>
            <div className="w-[280px] bg-background p-2">
                <PlayPositionEditorPanel layout="column" />
            </div>
        </Providers>
    ),
};
