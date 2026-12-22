import type { GameResult } from "@shogi/app-core";
import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { useState } from "react";
import { fn } from "storybook/test";
import { MatchSettingsProvider } from "../contexts/MatchSettingsContext";
import { MatchStateProvider } from "../contexts/MatchStateContext";
import { NavigationProvider } from "../contexts/NavigationContext";
import type { PlayScreenConfig } from "../ShogiMatchContext";
import { ShogiMatchProvider } from "../ShogiMatchContext";
import type { KifMove } from "../utils/kifFormat";
import { PlayResultCard, PlayResultHeadline } from "./PlayResult";
import { PlayResultDialog } from "./PlayResultDialog";

const LOST_BY_RESIGNATION: GameResult = {
    winner: "gote",
    reason: { kind: "resignation", loser: "sente" },
    totalMoves: 62,
};

const EVALS = [30, 45, 20, -60, -120, -180, -260, -400, -650, -900];
const kifMoves = Array.from({ length: 62 }, (_, index): KifMove => {
    const ply = index + 1;
    const engineMove = ply % 2 === 0;
    const scoreCp = EVALS[Math.min(EVALS.length - 1, Math.floor(index / 6))];
    return {
        ply,
        kifText: "",
        displayText: "",
        usiMove: "7g7f",
        engineSearch: engineMove
            ? { depth: 18, nodes: 1_200_000, nps: 1_200_000, timeMs: 1000, scoreCp, threads: 4 }
            : undefined,
    };
});

function Providers({
    children,
    initiallyOpen = true,
}: {
    children: (play: PlayScreenConfig) => ReactNode;
    /** false: シートを閉じた後から始める（開き直しは判子を押さない） */
    initiallyOpen?: boolean;
}): ReactElement {
    const [open, setOpen] = useState(initiallyOpen);
    const sides = {
        sente: { role: "human" },
        gote: { role: "engine", engineId: "internal", skillLevel: { skillLevel: 20 } },
    };
    const play = {
        phase: "finished",
        gameResult: LOST_BY_RESIGNATION,
        resultDialogOpen: open,
        resultReopened: !initiallyOpen,
        openResultDialog: () => setOpen(true),
        closeResultDialog: () => setOpen(false),
        rematch: fn(),
        newGame: fn(),
        openStudy: fn(),
        hintCount: 0,
        startPly: 0,
        playerNames: { sente: "あなた", gote: "簡易AI" },
    } as unknown as PlayScreenConfig;
    const matchState = {
        sides,
        displaySettings: { showEngineReading: true },
    } as unknown as ComponentProps<typeof MatchStateProvider>;
    const settings = {
        timeSettings: {
            sente: { mainMs: 600_000, byoyomiMs: 30_000, incrementMs: 0, enabled: true },
            gote: { mainMs: 0, byoyomiMs: 1_000, incrementMs: 0, enabled: true },
        },
        engineSearchLimits: { sente: { kind: "clock" }, gote: { kind: "clock" } },
        engineThreads: { sente: 0, gote: 4 },
        engineOptions: [{ id: "internal", kind: "internal", label: "簡易AI" }],
    } as unknown as ComponentProps<typeof MatchSettingsProvider>;
    const navigation = {
        kifMoves,
        kifuTree: { startSfen: "startpos" },
        navigationState: { currentPly: 62, totalPly: 62 },
        positionHistory: [],
        handleCopyKif: () => "",
        handlePlySelect: () => {},
    } as unknown as ComponentProps<typeof NavigationProvider>;
    return (
        <ShogiMatchProvider config={{ play }}>
            <MatchStateProvider {...matchState}>
                <MatchSettingsProvider {...settings}>
                    <NavigationProvider {...navigation}>{children(play)}</NavigationProvider>
                </MatchSettingsProvider>
            </MatchStateProvider>
        </ShogiMatchProvider>
    );
}

const meta = {
    title: "対局/終局",
    parameters: { layout: "fullscreen" },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/** PC: 終局で中央に開くダイアログ。開いている間、右欄には結果を出さない。 */
export const PCダイアログ: Story = {
    render: () => (
        <Providers>
            {(play) => (
                <div className="flex min-h-screen justify-end bg-background p-6">
                    <div className="w-[400px]">
                        <PlayResultCard
                            className={play.resultDialogOpen ? "invisible" : undefined}
                        />
                    </div>
                    <PlayResultDialog variant="center" />
                </div>
            )}
        </Providers>
    ),
};

/** PC: ダイアログを閉じた後の右欄。結果はここ 1 か所にだけ出る。 */
export const PC右欄: Story = {
    render: () => (
        <Providers>
            {() => (
                <div className="flex min-h-screen justify-end bg-background p-6">
                    <div className="w-[400px]">
                        <PlayResultCard />
                    </div>
                </div>
            )}
        </Providers>
    ),
};

/** スマホ: 終局で下から開くシート。 */
export const スマホのシート: Story = {
    globals: { viewport: { value: "phone", isRotated: false } },
    render: () => (
        <Providers>
            {() => (
                <div className="min-h-screen bg-background">
                    <PlayResultDialog variant="sheet" />
                </div>
            )}
        </Providers>
    ),
};

/**
 * スマホ: シートを閉じた後。盤の上に結果の 1 行、盤の下に「結果・もう一局・研究ノートで開く」。
 * 「結果」でシートを開き直せる (開き直しでは判子を押さない)。
 */
export const スマホの閉じた後: Story = {
    globals: { viewport: { value: "phone", isRotated: false } },
    render: () => (
        <Providers initiallyOpen={false}>
            {() => (
                <div className="flex min-h-screen flex-col bg-background px-2">
                    <div className="flex min-h-10 items-center">
                        <PlayResultHeadline className="min-w-0 flex-1 px-1" />
                    </div>
                    <div className="mt-auto pb-2">
                        <PlayResultCard singleRow hideSummary />
                    </div>
                    <PlayResultDialog variant="sheet" />
                </div>
            )}
        </Providers>
    ),
};
