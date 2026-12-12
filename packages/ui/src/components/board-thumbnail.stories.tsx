import { parseStudySfen } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ReactElement } from "react";
import { BoardThumbnail } from "./board-thumbnail";
import { Button } from "./button";
import { ListRow, ListRows, ListRowText, listRowTargetClassName } from "./list-row";

// 研究ノート一覧の行。同じ対局者の対局が並ぶ一覧で、行の左の終局図と meta の先頭の戦型で
// ノートを見分ける。クラウドにだけあるノートは局面が手元に無いので、縮図の場所を空けるだけにする。
// 表題と同じ対局者名は meta に重ねない。狭い幅では解析の状態を meta に移して表題に幅を譲る。

// 実戦の終局図（floodgate の対局）。
const BISHOP_EXCHANGE_END =
    "l3g2nk/1r5g1/p1s+B1p1p1/6pP1/4p4/PPG4lP/3PP1P2/1rSK1G3/LN6L w BSN4Psn2p 1";
const DOUBLE_WING_END = "l3pS1kl/5S3/5pgp1/pb4p+bn/3+R1P3/PPp3PgK/1S1p4P/6GS1/L6+rL b GN3P2n3p 1";
const RANGING_END = "k8/+B2p1p3/+P1ss5/1pp1pBG2/9/SPPG1Pp2/1NN6/1K7/7N1 w 2RGSNL3Pg3l5p 1";

interface SampleRow {
    title: string;
    progress: string;
    meta: string[];
    sfen: string | null;
}

const ROWS: SampleRow[] = [
    {
        title: "nshogi-dev-5070 対 RAMU_TF",
        progress: "解析済み",
        meta: [
            "角換わり",
            "☗nshogi-dev-5070 対 ☖RAMU_TF",
            "観戦の棋譜",
            "更新 2026/12/11 5:44:17",
            "このブラウザに保存",
        ],
        sfen: BISHOP_EXCHANGE_END,
    },
    {
        title: "nshogi-dev-5070 対 RAMU_TF",
        progress: "解析 12/170",
        meta: [
            "相掛かり",
            "☗nshogi-dev-5070 対 ☖RAMU_TF",
            "観戦の棋譜",
            "更新 2026/12/10 22:03:51",
            "このブラウザに保存",
        ],
        sfen: DOUBLE_WING_END,
    },
    {
        title: "Sora_Ginko 対 RAMU_TF",
        progress: "未解析",
        meta: [
            "後手振り飛車",
            "☗Sora_Ginko 対 ☖RAMU_TF",
            "観戦の棋譜",
            "更新 2026/12/09 18:20:02",
            "このブラウザに保存",
        ],
        sfen: RANGING_END,
    },
    {
        title: "nshogi-dev-5070 対 RAMU_TF",
        progress: "解析済み",
        meta: [
            "☗nshogi-dev-5070 対 ☖RAMU_TF",
            "観戦の棋譜",
            "更新 2026/12/08 9:12:40",
            "クラウドに保存",
        ],
        sfen: null,
    },
];

function SampleList({ thumbnail }: { thumbnail: boolean }): ReactElement {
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
                    <a href="#row" className={cn(listRowTargetClassName, thumbnail && "py-1.5")}>
                        {thumbnail && (
                            <BoardThumbnail
                                board={row.sfen ? parseStudySfen(row.sfen).board : null}
                                size={48}
                            />
                        )}
                        <ListRowText
                            title={
                                <span className="flex items-center gap-2">
                                    <span className="truncate">{row.title}</span>
                                    <span
                                        className={cn(
                                            "shrink-0 whitespace-nowrap rounded-md border border-border px-1.5 text-xs font-medium text-wafuu-sumi-light",
                                            thumbnail && "hidden sm:block",
                                        )}
                                    >
                                        {row.progress}
                                    </span>
                                </span>
                            }
                            meta={(thumbnail
                                ? [
                                      ...(row.sfen ? [row.meta[0]] : []),
                                      row.progress,
                                      ...row.meta
                                          .slice(row.sfen ? 1 : 0)
                                          .filter((item) => !item.startsWith("☗")),
                                  ]
                                : row.meta.slice(row.sfen ? 1 : 0)
                            ).map((item, index) => (
                                <span
                                    key={item}
                                    className={cn(
                                        thumbnail && item === row.progress && "sm:hidden",
                                        thumbnail && row.sfen && index === 0 && "text-wafuu-sumi",
                                    )}
                                >
                                    {item}
                                </span>
                            ))}
                        />
                    </a>
                </ListRow>
            ))}
        </ListRows>
    );
}

function Comparison({ width }: { width: number }): ReactElement {
    return (
        <div className="flex flex-col gap-8 bg-background p-4" style={{ width }}>
            <section className="flex flex-col gap-2" data-variant="変更前">
                <h2 className="text-sm font-semibold text-wafuu-sumi">変更前</h2>
                <SampleList thumbnail={false} />
            </section>
            <section className="flex flex-col gap-2" data-variant="変更後">
                <h2 className="text-sm font-semibold text-wafuu-sumi">変更後</h2>
                <SampleList thumbnail />
            </section>
        </div>
    );
}

const meta = {
    title: "研究ノート/一覧の終局図と戦型",
    component: Comparison,
    parameters: { layout: "fullscreen" },
} satisfies Meta<typeof Comparison>;

export default meta;
type Story = StoryObj<typeof meta>;

/** PC の幅（一覧の本文の幅 960px）。 */
export const PC: Story = { args: { width: 960 } };

/** スマホの幅（375px）。 */
export const スマホ: Story = { args: { width: 375 } };
