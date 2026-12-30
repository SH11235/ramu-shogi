import { t } from "@shogi/i18n";
import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ReactElement, ReactNode } from "react";
import { cardVariants } from "../../card";
import type { EvalHistory } from "../utils/kifFormat";
import { EvalGraph, type EvalGraphMarker } from "./EvalGraph";
import { EvalPanel } from "./EvalPanel";

// 評価値グラフを、使う画面ごとの高さ・幅で並べる。拮抗した対局と、途中で大きく動く対局の 2 局。

/** 決まった列を返す疑似乱数（見本の値を毎回同じにする）。 */
function noise(seed: number): () => number {
    let state = seed;
    return () => {
        state = (state * 1103515245 + 12345) % 2147483648;
        return state / 2147483648 - 0.5;
    };
}

function toHistory(values: readonly (number | "mate+" | "mate-")[]): EvalHistory[] {
    return values.map((value, ply) => ({
        ply,
        evalCp: typeof value === "number" ? value : null,
        evalMate: value === "mate+" ? 1 : value === "mate-" ? -1 : null,
    }));
}

/** ±200 の中で形勢が行き来する 90 手の対局。 */
function closeGame(): number[] {
    const random = noise(7);
    return Array.from({ length: 91 }, (_, ply) =>
        ply === 0
            ? 0
            : Math.round(
                  150 * Math.sin(ply / 9) + 60 * Math.sin(ply / 3.1) + 40 * random() + ply * 0.6,
              ),
    );
}

/** 中盤まで拮抗し、57 手目に -1618 まで落ち、71 手目に逆転して詰みまで行く対局。 */
function swingGame(): (number | "mate+")[] {
    const random = noise(11);
    return Array.from({ length: 91 }, (_, ply) => {
        if (ply === 0) return 0;
        if (ply === 90) return "mate+";
        const jitter = 50 * random();
        if (ply <= 40) return Math.round(40 + 80 * Math.sin(ply / 6) + jitter);
        if (ply <= 56) return Math.round(-((ply - 40) / 16) * 400 + jitter);
        if (ply <= 70) return Math.round(-1618 + 150 * Math.sin(ply) + jitter);
        return Math.round(900 + (ply - 71) * 90 + jitter);
    });
}

/** 棋譜に付いていた評価値（解析より浅い読みのつもりで、値をずらして鈍らせる）。 */
function importedOf(values: readonly (number | "mate+")[]): (number | "mate+")[] {
    const random = noise(3);
    return values.map((value) =>
        typeof value === "number" ? Math.round(value * 0.8 + 70 * random()) : value,
    );
}

function marks(blunders: readonly number[], dubious: readonly number[]): EvalGraphMarker[] {
    return [
        ...dubious.map((ply) => ({
            ply,
            tone: "dubious" as const,
            label: `${ply}手目（疑問手）`,
        })),
        ...blunders.map((ply) => ({ ply, tone: "blunder" as const, label: `${ply}手目（悪手）` })),
    ];
}

const GAMES = {
    close: {
        values: closeGame(),
        markers: marks([], [18, 33, 47, 61, 74]),
        current: 47,
    },
    swing: {
        values: swingGame(),
        markers: marks([57, 71], [10, 15, 22, 28, 35, 41, 44, 48, 52, 60, 64, 66, 77, 80]),
        current: 57,
    },
} as const;

type GameKey = keyof typeof GAMES;

function Labeled({ label, children }: { label: string; children: ReactNode }): ReactElement {
    return (
        <figure className="m-0 flex flex-col gap-1">
            <figcaption className="text-xs text-wafuu-sumi-light">{label}</figcaption>
            {children}
        </figure>
    );
}

/**
 * 研究ノートの評価値グラフの欄。PC の広い画面は 56px、PC の狭い画面（右の列）は 72px、スマホは盤の下の
 * 残り。PC は見出しの切り替えに破線の見本があるので、凡例に破線を出さない。
 */
function StudyGraph({
    game,
    isMobile,
    height,
}: {
    game: GameKey;
    isMobile: boolean;
    height: number;
}): ReactElement {
    const { values, markers, current } = GAMES[game];
    return (
        <section
            className={cardVariants({ variant: "wafuu", elevation: "raised" })}
            style={{ padding: isMobile ? "4px 8px" : "8px 12px" }}
        >
            <EvalGraph
                compact
                evalHistory={toHistory(values)}
                secondaryHistory={toHistory(importedOf(values))}
                secondaryLabel={isMobile ? t("study.moveList.recordedValueLabel") : undefined}
                currentPly={current}
                height={height}
                markers={markers}
                onPlySelect={() => {}}
                onMarkerSelect={() => {}}
            />
        </section>
    );
}

/** 観戦の単局。PC は右の欄の評価値パネル、スマホは「グラフ・読み筋」のシートの中。 */
function ViewerGraph({ game, isMobile }: { game: GameKey; isMobile: boolean }): ReactElement {
    const { values, current } = GAMES[game];
    if (!isMobile) {
        return (
            <div style={{ ["--panel-width" as string]: "330px" }}>
                <EvalPanel
                    evalHistory={toHistory(values)}
                    currentPly={current}
                    onPlySelect={() => {}}
                    collapsible={false}
                />
            </div>
        );
    }
    return (
        <EvalGraph
            compact
            evalHistory={toHistory(values)}
            currentPly={current}
            height={96}
            onPlySelect={() => {}}
            scrubbable
        />
    );
}

/** AI 対局の終局のダイアログの「評価値の推移」（AI が後手で、AI の手の評価値だけがある）。 */
function PlayEndGraph({ game }: { game: GameKey }): ReactElement {
    const { values } = GAMES[game];
    const aiOnly = toHistory(values).map((entry) =>
        entry.ply % 2 === 0 && entry.ply > 0 ? entry : { ...entry, evalCp: null, evalMate: null },
    );
    return (
        <section className="flex w-full max-w-[300px] flex-col gap-1 rounded-lg bg-border/40 px-3 py-2">
            <h3 className="text-xs font-semibold text-wafuu-sumi">
                {t("match.engineReading.evaluationHistoryHeading")}
            </h3>
            <EvalGraph
                compact
                evalHistory={aiOnly}
                currentPly={-1}
                height={56}
                moverLabels={{ sente: "あなた", gote: "COCO" }}
            />
        </section>
    );
}

function Screens({ game, isMobile }: { game: GameKey; isMobile: boolean }): ReactElement {
    return (
        <div
            className="flex flex-col gap-6 bg-background p-4"
            style={{ width: isMobile ? 375 : 1280, boxSizing: "border-box" }}
        >
            {isMobile ? (
                <Labeled label="研究ノート">
                    <StudyGraph game={game} isMobile height={150} />
                </Labeled>
            ) : (
                <div className="flex items-start gap-6">
                    <Labeled label="研究ノート（PC の広い画面）">
                        <div style={{ width: 612 }}>
                            <StudyGraph game={game} isMobile={false} height={56} />
                        </div>
                    </Labeled>
                    <Labeled label="研究ノート（PC の狭い画面）">
                        <div style={{ width: 333 }}>
                            <StudyGraph game={game} isMobile={false} height={72} />
                        </div>
                    </Labeled>
                </div>
            )}
            <Labeled label="観戦の単局">
                <ViewerGraph game={game} isMobile={isMobile} />
            </Labeled>
            <Labeled label="AI 対局の終局">
                <PlayEndGraph game={game} />
            </Labeled>
        </div>
    );
}

const meta: Meta<typeof Screens> = {
    title: "評価値グラフ/画面ごと",
    component: Screens,
    parameters: { layout: "fullscreen" },
};
export default meta;

type Story = StoryObj<typeof Screens>;

export const 拮抗_PC: Story = { args: { game: "close", isMobile: false } };
export const 急変_PC: Story = { args: { game: "swing", isMobile: false } };
export const 拮抗_スマホ: Story = {
    args: { game: "close", isMobile: true },
    globals: { viewport: { value: "phone", isRotated: false } },
};
export const 急変_スマホ: Story = {
    args: { game: "swing", isMobile: true },
    globals: { viewport: { value: "phone", isRotated: false } },
};
export const 急変_スマホ_英語: Story = {
    args: { game: "swing", isMobile: true },
    globals: { viewport: { value: "phone", isRotated: false }, locale: "en" },
};
