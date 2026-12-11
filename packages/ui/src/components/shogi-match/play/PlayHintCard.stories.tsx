import { createInitialPositionState, type PositionState } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ReactElement } from "react";
import { cardVariants } from "../../card";
import type { AiHintMove } from "../components/AiHintPanel";
import { formatEval, MATE_WITHOUT_PLY } from "../utils/kifFormat";
import { HintBestLine, HintCandidateItems } from "./PlayHintCard";

// AI 対局のヒントの候補を、評価値と詰みの書き方ごとに並べる。評価は模擬で、読み筋は平手から。

const hint = (
    usi: string,
    displayText: string,
    score: { cp?: number; mate?: number },
    pv: string[],
): AiHintMove => ({
    usi,
    displayText,
    pv: [usi, ...pv],
    depth: 18,
    evalCp: score.cp,
    evalMate: score.mate,
    scoreText: formatEval(score.cp, score.mate),
    scoreTone: "neutral",
});

const senteToMove = createInitialPositionState();
const goteToMove: PositionState = { ...senteToMove, turn: "gote" };

const SENTE_WITH_LOSING_MATE = [
    hint("7g7f", "☗7六歩", { cp: 350 }, ["3c3d", "2g2f", "8c8d"]),
    hint("2g2f", "☗2六歩", { cp: 120 }, ["8c8d", "7g7f", "8d8e"]),
    hint("5i4h", "☗4八玉", { mate: -16 }, ["3c3d", "4h3h", "8c8d"]),
];
const SENTE_WITH_WINNING_MATE = [
    hint("7g7f", "☗7六歩", { mate: 7 }, ["3c3d", "2g2f", "8c8d"]),
    hint("2g2f", "☗2六歩", { mate: MATE_WITHOUT_PLY }, ["8c8d", "7g7f"]),
    hint("6i7h", "☗7八金", { cp: 2800 }, ["3c3d", "7g7f"]),
];
const GOTE_WITH_LOSING_MATE = [
    hint("3c3d", "☖3四歩", { cp: -400 }, ["2g2f", "8c8d"]),
    hint("8c8d", "☖8四歩", { mate: 16 }, ["2g2f", "3c3d"]),
    hint("4a3b", "☖3二金", { mate: MATE_WITHOUT_PLY }, ["7g7f"]),
];

function Panel({
    title,
    moves,
    position,
}: {
    title: string;
    moves: AiHintMove[];
    position: PositionState;
}): ReactElement {
    return (
        <section className="flex flex-col gap-2">
            <p className="text-xs text-wafuu-sumi-light">{title}</p>
            <div className={cn(cardVariants({ variant: "washi" }), "p-4")}>
                <HintCandidateItems moves={moves} position={position} />
            </div>
            {/* スマホの盤の下の 1 行（いちばんの候補だけを出すが、ここでは詰みの行も並べる） */}
            {moves
                .filter((move, index) => index === 0 || move.evalMate !== undefined)
                .map((move) => (
                    <HintBestLine
                        key={move.usi}
                        best={move}
                        viewer={position.turn}
                        onOpen={() => {}}
                    />
                ))}
        </section>
    );
}

function HintMateSamples(): ReactElement {
    return (
        <div className="flex max-w-md flex-col gap-6 p-4">
            <Panel
                title="先手番・3 番目が詰まされる手"
                moves={SENTE_WITH_LOSING_MATE}
                position={senteToMove}
            />
            <Panel
                title="先手番・詰ませる手 (手数あり・手数なし)"
                moves={SENTE_WITH_WINNING_MATE}
                position={senteToMove}
            />
            <Panel
                title="後手番・詰まされる手"
                moves={GOTE_WITH_LOSING_MATE}
                position={goteToMove}
            />
        </div>
    );
}

const meta = {
    title: "AI 対局/ヒントの詰み",
    component: HintMateSamples,
} satisfies Meta<typeof HintMateSamples>;

export default meta;
type Story = StoryObj<typeof meta>;

export const 候補と1行の表示: Story = {};
