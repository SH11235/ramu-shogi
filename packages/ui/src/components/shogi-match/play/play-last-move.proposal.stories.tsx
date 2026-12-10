import { parseStudySfen } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import type { Meta, StoryObj } from "@storybook/react-vite";
import type { CSSProperties, ReactElement } from "react";
import { BoardPatternProvider } from "../../board-appearance";
import { ShogiBoard } from "../../shogi-board";
import { BottomSheet } from "../components/BottomSheet";
import { boardToGrid } from "../utils/positionUtils";
import { PLAY_OUTLINE_BUTTON } from "./playStyles";

// スマホの対局中、手番の行に直前の手を文字で出す案。owner の了承の後に PlayMobileLayout へ実装し、
// この story は消す。盤の上下の帯と操作の行は今の画面の見た目を写した代役。

/** ▲7六歩 △3四歩 の局面 */
const AFTER_TWO_MOVES = "lnsgkgsnl/1r5b1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL b - 3";
const grid = boardToGrid(parseStudySfen(AFTER_TWO_MOVES).board);

type Variant = "before" | "left" | "merged";
type Scene = "yourTurn" | "thinking" | "checkLong" | "english";

interface SceneText {
    status: string;
    tone: "mine" | "theirs";
    check?: string;
    ply: number;
    move: string;
    pliesLabel: string;
    clock: string;
    myName: string;
}

const SCENES: Record<Scene, SceneText> = {
    yourTurn: {
        status: "あなたの番です",
        tone: "mine",
        ply: 2,
        move: "☖3四歩",
        pliesLabel: "2手経過",
        clock: "残り 10:00",
        myName: "あなた",
    },
    thinking: {
        status: "相手が考えています…",
        tone: "theirs",
        ply: 3,
        move: "☗2六歩",
        pliesLabel: "3手経過",
        clock: "残り 9:52",
        myName: "あなた",
    },
    // 幅がいちばん要る組み合わせ: 3 桁の手数・相対表記と不成の付く手・王手の印。
    checkLong: {
        status: "あなたの番です",
        tone: "mine",
        check: "王手",
        ply: 124,
        move: "☖同銀右上不成",
        pliesLabel: "124手経過",
        clock: "残り 0:28",
        myName: "あなた",
    },
    english: {
        status: "Opponent thinking…",
        tone: "theirs",
        ply: 124,
        move: "☗同銀右上不成",
        pliesLabel: "124 moves played",
        clock: "0:28 left",
        myName: "You",
    },
};

function HandRow({ side }: { side: "sente" | "gote" }): ReactElement {
    return (
        <div className="flex h-9 items-center px-1">
            <span className={cn("text-lg", side === "sente" ? "text-wafuu-shu" : "text-wafuu-ai")}>
                {side === "sente" ? "☗" : "☖"}
            </span>
        </div>
    );
}

/** 直前の手。押すと棋譜を下から開く。見た目の高さは 28px のまま、押せる範囲を上下に広げる。 */
function LastMoveChip({
    scene,
    withPly,
    className,
}: {
    scene: SceneText;
    withPly: boolean;
    className?: string;
}): ReactElement {
    return (
        <button
            type="button"
            className={cn(
                "relative flex h-7 min-w-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-border bg-wafuu-washi-warm px-2 text-sm text-wafuu-sumi before:absolute before:-inset-y-2 before:inset-x-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                className,
            )}
        >
            {withPly && (
                <span className="shrink-0 font-mono text-xs tabular-nums text-wafuu-sumi-light">
                    {scene.ply}
                </span>
            )}
            {/* 幅が足りないときは、手番の文ではなく手の後ろ（相対表記・不成）を切る。 */}
            <span className="min-w-0 truncate font-medium">{scene.move}</span>
            <span aria-hidden className="text-wafuu-sumi-light">
                ›
            </span>
        </button>
    );
}

function StatusText({ scene }: { scene: SceneText }): ReactElement {
    return (
        <span
            className={cn(
                "shrink-0 whitespace-nowrap text-sm font-semibold",
                scene.tone === "mine" ? "text-wafuu-shu" : "text-wafuu-sumi-light",
            )}
        >
            {scene.status}
        </span>
    );
}

function CheckBadge({ scene }: { scene: SceneText }): ReactElement | null {
    if (!scene.check) return null;
    return (
        <span className="whitespace-nowrap rounded bg-wafuu-shu px-1.5 py-0.5 text-xs font-semibold text-wafuu-shu-fg">
            {scene.check}
        </span>
    );
}

function PliesLabel({ scene }: { scene: SceneText }): ReactElement {
    return (
        <span className="whitespace-nowrap text-xs font-normal tabular-nums text-wafuu-sumi-light">
            {scene.pliesLabel}
        </span>
    );
}

function TurnRow({
    variant,
    scene,
    withClock,
}: {
    variant: Variant;
    scene: SceneText;
    withClock: boolean;
}): ReactElement {
    return (
        <div className="flex min-h-8 items-center gap-2 px-1">
            <div className="flex min-h-7 min-w-0 flex-1 items-center gap-2">
                {variant === "left" && <LastMoveChip scene={scene} withPly={false} />}
                <StatusText scene={scene} />
                <CheckBadge scene={scene} />
                {variant === "merged" ? (
                    // 右に寄せて、手番の文の長さが変わっても札が左右に動かないようにする。
                    <LastMoveChip scene={scene} withPly className="ml-auto" />
                ) : (
                    <PliesLabel scene={scene} />
                )}
            </div>
            {withClock && (
                <span className="shrink-0 whitespace-nowrap text-sm font-semibold tabular-nums text-wafuu-sumi">
                    {scene.clock}
                </span>
            )}
        </div>
    );
}

function PhoneFrame({
    width,
    height,
    variant,
    scene: sceneKey,
}: {
    width: 375 | 390;
    height: number;
    variant: Variant;
    scene: Scene;
}): ReactElement {
    const scene = SCENES[sceneKey];
    // 背の高い画面は自分の帯を盤の下に出し、低い画面は時間を手番の行の右に出す（今の配置）。
    const myBar = height >= 742;
    const cell = myBar ? 36 : 32;
    return (
        <div
            className="flex flex-col overflow-hidden border border-border bg-background text-wafuu-sumi"
            style={{ width, height }}
        >
            <div className="flex h-[53px] shrink-0 items-center border-b border-border px-4 text-sm">
                ラム将棋 › AI対局
            </div>
            <div className="flex min-h-0 flex-1 flex-col gap-1 px-2 pb-2">
                <div className="flex min-h-10 items-center gap-2 px-1 text-sm font-semibold">
                    <span className="h-8 w-8 rounded-full bg-wafuu-washi-warm" />
                    簡易AI
                    <span className="ml-auto text-xs font-normal text-wafuu-sumi-light">
                        1手1秒
                    </span>
                </div>
                <HandRow side="gote" />
                <div
                    className="mx-auto"
                    style={{ "--shogi-cell-size": `${cell}px` } as CSSProperties}
                >
                    <ShogiBoard
                        grid={grid}
                        lastMove={{ from: "3c", to: "3d" }}
                        showBoardLabels
                        onSelect={() => {}}
                    />
                </div>
                <HandRow side="sente" />
                {myBar && (
                    <div className="flex min-h-10 items-center gap-2 rounded-md bg-wafuu-washi-warm px-3 text-sm font-semibold">
                        <span className="text-wafuu-shu">☗</span>
                        {scene.myName}
                        <span className="ml-auto tabular-nums">{scene.clock}</span>
                    </div>
                )}
                <div className="mt-auto flex flex-col gap-1 pb-1">
                    <TurnRow variant={variant} scene={scene} withClock={!myBar} />
                    <div className="flex w-full items-center gap-2">
                        {["待った", "ヒント", "一時停止", "投了"].map((label) => (
                            <span
                                key={label}
                                className={cn(
                                    "flex flex-1 items-center justify-center rounded-md border text-sm",
                                    PLAY_OUTLINE_BUTTON,
                                )}
                            >
                                {label}
                            </span>
                        ))}
                    </div>
                </div>
            </div>
        </div>
    );
}

const VARIANT_LABELS: Record<Variant, string> = {
    before: "今",
    left: "案1 左に直前の手",
    merged: "案2 「N手経過」を「手数 + 直前の手」の札に",
};

function Compare({
    width,
    height,
    scene,
}: {
    width: 375 | 390;
    height: number;
    scene: Scene;
}): ReactElement {
    return (
        <BoardPatternProvider pattern="plain">
            <div className="flex flex-wrap items-start gap-6 bg-muted p-4">
                {(["before", "left", "merged"] as const).map((variant) => (
                    <figure key={variant} className="flex flex-col gap-2">
                        <figcaption className="text-sm font-semibold text-wafuu-sumi">
                            {VARIANT_LABELS[variant]}（{width}×{height}）
                        </figcaption>
                        <PhoneFrame width={width} height={height} variant={variant} scene={scene} />
                    </figure>
                ))}
            </div>
        </BoardPatternProvider>
    );
}

/** 押したときに下から開く棋譜（終局後の棋譜と同じシート）。対局中は一覧を読むだけで、押しても局面は動かない
 * （PC の棋譜の欄と同じ）。開いたときは最新の手を見せる。 */
function KifuSheet(): ReactElement {
    const rows = [
        { ply: 1, move: "☗7六歩(77)", time: "0.3秒" },
        { ply: 2, move: "☖3四歩(33)", time: "0.8秒" },
    ];
    return (
        <BoardPatternProvider pattern="plain">
            <PhoneFrame width={390} height={664} variant="merged" scene="yourTurn" />
            <BottomSheet open onOpenChange={() => {}} title="棋譜">
                <div className="flex flex-col px-1 pb-4">
                    {rows.map((row) => (
                        <div
                            key={row.ply}
                            className={cn(
                                "grid grid-cols-[1.75rem_minmax(0,1fr)_4rem] items-baseline gap-x-1.5 rounded px-1 py-1 text-sm",
                                row.ply === 2 && "bg-wafuu-washi-warm font-semibold",
                            )}
                        >
                            <span className="text-right font-mono text-xs tabular-nums text-wafuu-sumi-light">
                                {row.ply}
                            </span>
                            <span>{row.move}</span>
                            <span className="text-right font-mono text-xs tabular-nums text-wafuu-sumi-light">
                                {row.time}
                            </span>
                        </div>
                    ))}
                </div>
            </BottomSheet>
        </BoardPatternProvider>
    );
}

const meta = {
    title: "対局/スマホの直前の手（案）",
    component: Compare,
    parameters: { layout: "fullscreen" },
} satisfies Meta<typeof Compare>;

export default meta;
type Story = StoryObj<typeof meta>;

/** 390×664（ブラウザのバーが出た iPhone）。時間は手番の行の右 */
export const Short390YourTurn: Story = { args: { width: 390, height: 664, scene: "yourTurn" } };

/** 375×812（バーを畳んだ背の高い画面）。自分の帯が盤の下に出て、手番の行に時間は無い */
export const Tall375YourTurn: Story = { args: { width: 375, height: 812, scene: "yourTurn" } };

/** 自分が指した後、相手が考えている間。直前の手は自分の手 */
export const Short390Thinking: Story = { args: { width: 390, height: 664, scene: "thinking" } };

/** 幅がいちばん要る組み合わせ（3 桁の手数・相対表記と不成・王手）を 375 幅の低い画面で */
export const Short375CheckLong: Story = {
    args: { width: 375, height: 664, scene: "checkLong" },
};

/** 英語の表示で、幅がいちばん要る組み合わせ */
export const Short375English: Story = { args: { width: 375, height: 664, scene: "english" } };

/** 直前の手を押したときに開く棋譜 */
export const KifuSheetOpen: StoryObj = { render: () => <KifuSheet /> };
