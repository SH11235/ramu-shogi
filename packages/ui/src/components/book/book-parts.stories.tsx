import { createInitialPositionState, parseStudySfen, STUDY_HIRATE_SFEN } from "@shogi/app-core";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { type CSSProperties, useState } from "react";
import type { AheadMove, SimilarPosition } from "../../../../book-client/src/types";
import { ShogiBoard } from "../shogi-board";
import { boardToGrid } from "../shogi-match/utils/positionUtils";
import { BookHand, BookMiniBoard } from "./BookBoards";
import { BookCandidateRow, BookMoreRow } from "./BookCandidate";
import { BookLineRow } from "./BookLineRow";
import { BookNotice } from "./BookNotice";
import { BookSimilarCard } from "./BookSimilarCard";

const meta = { title: "Book/Parts", parameters: { layout: "fullscreen" } } satisfies Meta;
export default meta;
const fullHand = { R: 1, B: 1, G: 2, S: 2, N: 2, L: 2, P: 12 };
const labels = {
    value: (value: string) => `評価値 ${value}`,
    count: (n: number) => `${n}手続く`,
    none: "ここまで",
    limit: "60手以上続く",
    repetition: "千日手",
    short: {
        count: (n: number) => `${n}手`,
        none: "ここまで",
        limit: "60手以上",
        repetition: "千日手",
    },
    record: "棋譜",
    outside: "定跡にない",
    added: "足した手",
    revised: "値を更新",
    noValue: "値なし",
    read: (value: string) => `今の読み ${value}`,
    unread: "読んでいない",
    waiting: "読んでいます",
    mate: "詰み",
    rank: (n: number) => `${n}位`,
    more: (n: number) => `別の手 ${n}`,
    move: (ply: number, name: string) => `${ply}手目 ${name}`,
    moreAt: (ply: number, n: number) => `${ply}手目 別の手${n}`,
};
const similarLabels = {
    changes: (n: number) => `${n}か所違い`,
    turn: (side: "sente" | "gote") => (side === "sente" ? "先手番" : "後手番"),
    turnIs: (side: "sente" | "gote") => (side === "sente" ? "手番は先手" : "手番は後手"),
    turnOnly: "手番だけ違う",
    placed: (piece: string, square: string, from: string) => `${piece}が${from}でなく${square}`,
    hands: "持ち駒",
    noHands: "なし",
    present: (piece: string) => `${piece} あり`,
    absent: (piece: string) => `${piece} なし`,
    pawnsTraded: (traded: boolean, file: string) => `${file}筋 歩交換${traded ? "" : "なし"}`,
    best: "最善",
    noValue: "値なし",
};
const start = createInitialPositionState();
const differences: SimilarPosition["differences"] = [
    { kind: "moved", piece: "K", foundPiece: "K", from: "6h", to: "5i" },
    { kind: "hand", side: "sente", piece: "P", count: 1, foundCount: 2 },
    { kind: "missing", square: "4f", piece: "p" },
    { kind: "added", square: "7g", piece: "P" },
    { kind: "added", square: "8c", piece: "p" },
    { kind: "added", square: "9c", piece: "p" },
];
function example(changes: number): SimilarPosition {
    return {
        sfen: STUDY_HIRATE_SFEN,
        turn: "sente",
        differences: differences.slice(0, changes),
        changes,
        places: changes + 1,
        squares: ["6h", "5i", "4f", "7g", "8c", "9c"].slice(0, Math.max(2, changes)),
        best: { usi: "7g7f", value: 33 },
    };
}
function Candidates() {
    const [selected, select] = useState("7g7f");
    const ahead: AheadMove[] = [
        { usi: "7g7f", end: "stop", count: 4, replies: ["3c3d", "2g2f", "8c8d"] },
        { usi: "2g2f", end: "stop", count: 24, replies: ["8c8d", "2f2e", "8d8e"] },
        { usi: "6i7h", end: "stop", count: 0, replies: [] },
        { usi: "9g9f", end: "repetition", count: 8, replies: ["9c9d", "2g2f", "8c8d"] },
        { usi: "5g5f", end: "limit", count: 60, replies: ["5c5d", "2h5h", "8b5b"] },
        { usi: "3g3f", end: "stop", count: 1, replies: ["3c3d"] },
    ];
    return (
        <>
            {ahead.map((a, i) => (
                <BookCandidateRow
                    key={a.usi}
                    position={start}
                    labels={labels}
                    move={{
                        usi: a.usi,
                        value: [38, 33, 8, 0, -62, -32000][i],
                        origin: i === 5 ? "revised" : i === 3 ? "added" : "book",
                    }}
                    rank={i + 1}
                    best={i === 0}
                    next={selected === a.usi}
                    played={i === 1 || i === 5}
                    ahead={a}
                    onSelect={select}
                />
            ))}
            <BookCandidateRow
                position={parseStudySfen("4k4/9/9/6S1S/9/9/9/9/4K4 b -")}
                labels={labels}
                move={{ usi: "1d2c", value: null, origin: "added" }}
                rank={7}
                next={selected === "1d2c"}
                onSelect={select}
            />
            <BookMoreRow label="ほか 16" name="25手目 ほか16" onPress={() => select("7g7f")} />
        </>
    );
}

function Notices() {
    const [show, setShow] = useState([true, true, true]);
    const close = (i: number) => () => setShow((s) => s.map((v, j) => (i === j ? false : v)));
    return (
        <div className="flex w-full max-w-sm flex-col gap-2">
            <button type="button" className="h-10" onClick={() => setShow([true, true, true])}>
                知らせを表示
            </button>
            {show[0] && <BookNotice message="足した手 1" onDismiss={close(0)} />}
            {show[1] && (
                <BookNotice
                    message="取り消す"
                    action={{ label: "元に戻す", onSelect: close(0) }}
                    onDismiss={close(1)}
                />
            )}
            {show[2] && (
                <BookNotice
                    message="足した手を端末に保存できなかった。ファイルに保存してください"
                    persistent
                    onDismiss={close(2)}
                />
            )}
        </div>
    );
}

function LineRows() {
    const [ply, select] = useState(3);
    const rows = [
        { name: "開始局面" },
        { name: "☗7六歩", value: 38, more: 24 },
        { name: "☖3四歩", value: 35, more: 8 },
        { name: "☗2三銀右不成", value: -32000, more: 106 },
        { name: "☖8四歩", value: null },
        { name: "☗2六歩", value: 12, added: true, more: 1 },
        { name: "☖7四歩", note: "定跡にない", more: 12 },
        { name: "☗2四歩" },
        { name: "☖同歩", value: 44, extended: true, more: 3 },
    ];
    return rows.map((row, i) => (
        <div key={row.name} className="h-8">
            <BookLineRow
                {...row}
                labels={labels}
                ply={i}
                current={i === ply}
                onSelect={() => select(i)}
                onMore={() => select(i - 1)}
            />
        </div>
    ));
}

function Parts() {
    const [flip, toggle] = useState(false);
    const grid = boardToGrid(start.board);
    const cards = {
        labels: similarLabels,
        flipBoard: flip,
        onSelect: () => toggle(!flip),
    };
    return (
        <div className="flex flex-wrap items-start gap-4 text-wafuu-sumi">
            <div className="flex w-full max-w-[564px] flex-col gap-2">
                <div
                    className="flex items-end justify-center gap-0.5 md:gap-1.5"
                    style={
                        {
                            "--shogi-cell-size": "min(48px,calc((100vw - 38px)/10.6))",
                        } as CSSProperties
                    }
                >
                    <BookHand
                        owner={flip ? "sente" : "gote"}
                        flipBoard={flip}
                        hand={flip ? {} : fullHand}
                    />
                    <ShogiBoard
                        grid={flip ? [...grid].reverse().map((row) => [...row].reverse()) : grid}
                        showBoardLabels
                        flipBoard={flip}
                        balanceLeftLabelSpace={false}
                        balanceBottomLabelSpace={false}
                        readOnly
                    />
                    <BookHand
                        owner={flip ? "gote" : "sente"}
                        flipBoard={flip}
                        hand={flip ? fullHand : {}}
                    />
                </div>
            </div>
            <div className="flex w-full max-w-[390px] flex-col gap-3">
                <div className="w-full max-w-[330px]">
                    <Candidates />
                </div>
                <div className="w-full max-w-[300px]">
                    <Candidates />
                </div>
                <div>
                    <Candidates />
                </div>
            </div>
            <div className="flex w-full max-w-[312px] flex-col">
                <LineRows />
                <div className="w-full max-w-[212px]">
                    <LineRows />
                </div>
                {[1, 5, 6].map((n) => (
                    <BookSimilarCard key={n} {...cards} position={example(n)} />
                ))}
            </div>
            <div className="grid w-full max-w-[390px] grid-cols-2">
                {[1, 2].map((n) => (
                    <BookSimilarCard
                        key={n}
                        {...cards}
                        stacked
                        showsHands
                        title="13手目 ☗7八金"
                        position={example(0)}
                    />
                ))}
            </div>
            <div className="flex gap-2">
                <BookMiniBoard
                    sfen={STUDY_HIRATE_SFEN}
                    marked={new Set(["7g", "7f"])}
                    cellSize={10}
                    flipBoard
                />
                <BookMiniBoard
                    sfen={STUDY_HIRATE_SFEN}
                    marked={new Set(["7g", "7f"])}
                    cellSize={15}
                />
            </div>
            <Notices />
        </div>
    );
}
export const All: StoryObj<typeof meta> = { render: () => <Parts /> };
