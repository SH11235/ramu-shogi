import { cn } from "@shogi/design-system";
import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ReactElement, ReactNode } from "react";
import { EvalChartIcon } from "../../line-icons";
import { type KifuMove, MobileKifuBar } from "../components/MobileKifuBar";
import { MobileNavigation } from "../components/MobileNavigation";

// スマホの観戦の盤の下 (棋譜の帯・評価値と操作の行・手送り) の見た目の案。owner の了承の後に
// MobileLayout へ実装し、この story は消す。

const MOVES: KifuMove[] = [
    "☗2六歩(27)",
    "☖8四歩(83)",
    "☗2五歩(26)",
    "☖8五歩(84)",
    "☗7八金(69)",
    "☖3二金(41)",
].map((displayText, index) => ({ ply: index + 1, displayText }));

const noop = () => {};

type Action = "graph" | "study" | "info" | "hint";

type Labels = {
    evaluation: string;
    graph: string;
    study: string;
    info: string;
    hint: string;
};

const JA: Labels = {
    evaluation: "評価値",
    graph: "グラフ",
    study: "研究ノート",
    info: "対局情報",
    hint: "ヒント",
};

const EN: Labels = {
    evaluation: "Eval",
    graph: "Graph",
    study: "Study",
    info: "Game info",
    hint: "Hint",
};

function NoteIcon({ className }: { className?: string }): ReactElement {
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            className={cn("h-4 w-4 shrink-0", className)}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z" />
            <path d="M5 17a3 3 0 0 1 3-3h11" />
            <path d="M9 8h6" />
        </svg>
    );
}

function InfoIcon({ className }: { className?: string }): ReactElement {
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            className={cn("h-4 w-4 shrink-0", className)}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <circle cx="12" cy="12" r="9" />
            <path d="M12 11v5" />
            <path d="M12 8h.01" />
        </svg>
    );
}

function HintIcon({ className }: { className?: string }): ReactElement {
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            className={cn("h-4 w-4 shrink-0", className)}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <path d="M9 18h6" />
            <path d="M10 21h4" />
            <path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z" />
        </svg>
    );
}

const ICONS: Record<Action, (props: { className?: string }) => ReactElement> = {
    graph: EvalChartIcon,
    study: NoteIcon,
    info: InfoIcon,
    hint: HintIcon,
};

// --- 今の行 (main の MobileLayout・MobileGameInfo・OpenStudyButton の compact を写したもの) ---

function CurrentRow({
    actions,
    evaluation,
}: {
    actions: Action[];
    evaluation: string;
}): ReactElement {
    return (
        <div className="flex items-center justify-between gap-2 px-1 text-sm">
            <div className="flex min-w-0 items-baseline gap-1.5">
                <span className="shrink-0 text-wafuu-sumi-light">評価:</span>
                <span className="truncate font-mono tabular-nums">{evaluation}</span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
                {actions.includes("graph") && (
                    <button
                        type="button"
                        className="relative rounded bg-muted px-2 py-0.5 text-xs transition-all"
                    >
                        <span className="inline-flex items-center gap-1">
                            <EvalChartIcon className="h-3.5 w-3.5" />
                            グラフ・読み筋
                        </span>
                    </button>
                )}
                {actions.includes("study") && (
                    <button
                        type="button"
                        className="whitespace-nowrap rounded-md bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground shadow"
                    >
                        研究ノート
                    </button>
                )}
                {actions.includes("info") && (
                    <button
                        type="button"
                        className="shrink-0 rounded px-2 py-0.5 text-xs text-wafuu-shu"
                    >
                        対局情報
                    </button>
                )}
            </div>
        </div>
    );
}

// --- 案: 評価値と操作を、手送りの行と同じ幅で、線のアイコン + 短い名前の 44px の ghost ボタンで並べる ---

function ActionButton({
    action,
    label,
    primary = false,
}: {
    action: Action;
    label: string;
    primary?: boolean;
}): ReactElement {
    const Icon = ICONS[action];
    return (
        <button
            type="button"
            className={cn(
                "flex h-11 min-w-0 flex-1 basis-0 flex-col items-center justify-center gap-0.5 rounded-md px-0.5 text-xs transition-colors hover:bg-muted/60 active:bg-muted",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                primary ? "font-medium text-wafuu-shu" : "text-wafuu-sumi",
            )}
        >
            <Icon className="h-5 w-5" />
            <span className="max-w-full truncate leading-tight">{label}</span>
        </button>
    );
}

function ProposedRow({
    actions,
    evaluation,
    labels,
}: {
    actions: Action[];
    evaluation: string;
    labels: Labels;
}): ReactElement {
    return (
        // 手送りの行の幅に合わせる (幅 0 から親の幅まで伸ばし、行の中身で親を広げない)。
        <div className="flex h-11 w-0 min-w-full items-stretch gap-1">
            {/* 評価値の桁数 (+5 から mate -15 まで) で幅を変えない (手を送るたびにボタンが左右に動かないように)。 */}
            <div className="flex w-[4.5rem] shrink-0 flex-col justify-center leading-tight">
                <span className="text-xs text-wafuu-sumi-light">{labels.evaluation}</span>
                <span className="truncate font-mono text-sm tabular-nums">{evaluation}</span>
            </div>
            {actions.map((action) => (
                <ActionButton
                    key={action}
                    action={action}
                    label={labels[action]}
                    primary={action === "study"}
                />
            ))}
        </div>
    );
}

function Navigation(): ReactElement {
    return (
        <MobileNavigation
            currentPly={3}
            totalPly={143}
            onBack={noop}
            onForward={noop}
            onToStart={noop}
            onToEnd={noop}
            onBackTen={noop}
            onForwardTen={noop}
        />
    );
}

function Frame({ title, children }: { title: string; children: ReactNode }): ReactElement {
    return (
        <div className="flex flex-col gap-1">
            <p className="px-2 text-xs text-wafuu-sumi-light">{title}</p>
            <div className="flex flex-col gap-1 border-y border-dashed border-border bg-background px-2 py-2 text-wafuu-sumi">
                {children}
            </div>
        </div>
    );
}

function Variant({
    variant,
    actions,
    evaluation = "+120",
    labels = JA,
}: {
    variant: "current" | "proposed";
    actions: Action[];
    evaluation?: string;
    labels?: Labels;
}): ReactElement {
    return (
        <Frame title={variant === "current" ? "今" : "案"}>
            <MobileKifuBar moves={MOVES} currentPly={3} onPlySelect={noop} arrowNavigation />
            {variant === "current" ? (
                <>
                    <CurrentRow actions={actions} evaluation={evaluation} />
                    <Navigation />
                </>
            ) : (
                <div className="mx-auto flex w-fit flex-col gap-1.5">
                    <ProposedRow actions={actions} evaluation={evaluation} labels={labels} />
                    <Navigation />
                </div>
            )}
        </Frame>
    );
}

// 手送りのボタンの幅は画面の幅 (375px 未満で詰める) で決まるので、Storybook の表示の幅を
// 320・375・390 に切り替えて見る。今と案を上下に並べる。
function Compare({
    actions,
    currentActions = actions,
    evaluation,
    labels,
    proposedOnly = false,
}: {
    actions: Action[];
    currentActions?: Action[];
    evaluation?: string;
    labels?: Labels;
    proposedOnly?: boolean;
}): ReactElement {
    return (
        <div className="flex flex-col gap-4 py-3">
            {!proposedOnly && (
                <Variant variant="current" actions={currentActions} evaluation={evaluation} />
            )}
            <Variant variant="proposed" actions={actions} evaluation={evaluation} labels={labels} />
        </div>
    );
}

const meta = {
    title: "提案/観戦のスマホの操作の行",
    parameters: { layout: "fullscreen" },
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

/** 観戦の単局 (rshogi の棋譜)。グラフ・研究ノート・対局情報の 3 つ。 */
export const RecordViewer: Story = {
    name: "観戦の単局",
    render: () => <Compare actions={["graph", "study", "info"]} />,
};

/** ライブ観戦はグラフと対局情報の 2 つ。 */
export const LiveViewer: Story = {
    name: "ライブ観戦",
    render: () => <Compare actions={["graph", "info"]} />,
};

/** 公開棋譜。今は「研究ノートで開く」が手送りの下にあり、案では観戦の単局と同じ行に入れる。 */
export const PublicGame: Story = {
    name: "公開棋譜",
    render: () => (
        <Compare actions={["graph", "study", "info"]} currentActions={["graph", "info"]} />
    ),
};

/** いちばん長い評価値 (詰みの手数つき) でも行の高さとボタンの形が変わらないか。 */
export const LongEvaluation: Story = {
    name: "長い評価値",
    render: () => (
        <Compare actions={["graph", "study", "info"]} evaluation="mate -15" proposedOnly />
    ),
};

export const English: Story = {
    name: "英語",
    render: () => (
        <Compare
            actions={["graph", "study", "info"]}
            evaluation="mate -15"
            labels={EN}
            proposedOnly
        />
    ),
};
