import { parseStudySfen } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ReactElement } from "react";
import { BoardThumbnail } from "./board-thumbnail";
import { Button } from "./button";
import { ListRow, ListRows, ListRowText, listRowTargetClassName } from "./list-row";

// 研究ノート一覧の行の左に局面の縮図を置く案。同じ対局者の対局が並ぶ一覧で、
// 縮図の描き方（駒の字・先後で塗り分けた印）と大きさを、スマホと PC の幅で比べる。

const HIRATE = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
const MIDDLE = "ln1g3nl/1r1s1kg2/p1ppppsp1/1p5Pp/9/2P5P/PPSPPPP2/2G1S2R1/LN2KG1NL b Bb 29";
const ENDGAME =
    "ln1g4l/1r1s1+P3/p1pp1pkp1/4p1p1p/1p7/2P1P1P1P/PPSP1P3/2GKS2+r1/LN3G1NL b BGSNPbp 81";

interface SampleRow {
    title: string;
    progress: string;
    meta: string[];
    sfen: string | null;
}

const ROWS: SampleRow[] = [
    {
        title: "rs-ramu-9k84 対 rs-peta-7995wx",
        progress: "解析済み",
        meta: [
            "☗rs-ramu-9k84 対 ☖rs-peta-7995wx",
            "観戦の棋譜",
            "更新 2026/12/11 5:44:17",
            "このブラウザに保存",
        ],
        sfen: ENDGAME,
    },
    {
        title: "rs-ramu-9k84 対 rs-peta-7995wx",
        progress: "解析 12/96",
        meta: [
            "☗rs-ramu-9k84 対 ☖rs-peta-7995wx",
            "観戦の棋譜",
            "更新 2026/12/10 22:03:51",
            "このブラウザに保存",
        ],
        sfen: MIDDLE,
    },
    {
        title: "平手",
        progress: "未解析",
        meta: ["棋譜", "更新 2026/12/09 18:20:02", "このブラウザに保存"],
        sfen: HIRATE,
    },
    {
        title: "rs-ramu-9k84 対 rs-suisho-5950x",
        progress: "解析済み",
        meta: [
            "☗rs-ramu-9k84 対 ☖rs-suisho-5950x",
            "観戦の棋譜",
            "更新 2026/12/08 9:12:40",
            "クラウドに保存",
        ],
        sfen: null,
    },
];

type Variant = { label: string; size: number; pieces: "glyph" | "mark"; padding: string } | null;

function SampleList({ variant }: { variant: Variant }): ReactElement {
    return (
        <ListRows>
            {ROWS.map((row) => (
                <ListRow
                    key={`${row.title}-${row.progress}`}
                    data-testid="study-row"
                    trailing={
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="px-3 text-wafuu-sumi"
                        >
                            削除
                        </Button>
                    }
                >
                    <a href="#row" className={cn(listRowTargetClassName, variant?.padding)}>
                        {variant && (
                            <BoardThumbnail
                                board={row.sfen ? parseStudySfen(row.sfen).board : null}
                                size={variant.size}
                                pieces={variant.pieces}
                            />
                        )}
                        <ListRowText
                            title={
                                <span className="flex items-center gap-2">
                                    <span className="truncate">{row.title}</span>
                                    <span className="shrink-0 whitespace-nowrap rounded-md border border-border px-1.5 text-xs font-medium text-wafuu-sumi-light">
                                        {row.progress}
                                    </span>
                                </span>
                            }
                            meta={row.meta.map((item) => <span key={item}>{item}</span>)}
                        />
                    </a>
                </ListRow>
            ))}
        </ListRows>
    );
}

const VARIANTS: { name: string; variant: Variant }[] = [
    { name: "変更前", variant: null },
    {
        name: "案 A: 駒の字 48px",
        variant: { label: "A", size: 48, pieces: "glyph", padding: "py-1.5" },
    },
    {
        name: "案 B: 先後で塗り分けた印 48px",
        variant: { label: "B", size: 48, pieces: "mark", padding: "py-1.5" },
    },
    {
        name: "案 C: 駒の字 56px",
        variant: { label: "C", size: 56, pieces: "glyph", padding: "py-0.5" },
    },
];

function Comparison({ width }: { width: number }): ReactElement {
    return (
        <div className="flex flex-col gap-8 bg-background p-4" style={{ width }}>
            {VARIANTS.map(({ name, variant }) => (
                <section key={name} className="flex flex-col gap-2" data-variant={name}>
                    <h2 className="text-sm font-semibold text-wafuu-sumi">{name}</h2>
                    <SampleList variant={variant} />
                </section>
            ))}
        </div>
    );
}

const meta = {
    title: "研究ノート/一覧の局面の縮図",
    component: Comparison,
    parameters: { layout: "fullscreen" },
} satisfies Meta<typeof Comparison>;

export default meta;
type Story = StoryObj<typeof meta>;

/** PC の幅（一覧の本文の幅 960px）。 */
export const PC: Story = { args: { width: 960 } };

/** スマホの幅（375px）。 */
export const スマホ: Story = { args: { width: 375 } };
