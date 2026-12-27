import { createInitialPositionState, parseStudySfen, STUDY_HIRATE_SFEN } from "@shogi/app-core";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { type CSSProperties, useState } from "react";
import type { AheadMove, SimilarPosition } from "../../../../book-client/src/types";
import { ShogiBoard } from "../shogi-board";
import { boardToGrid } from "../shogi-match/utils/positionUtils";
import { BookHand, BookMiniBoard } from "./BookBoards";
import { BookCandidateHeader, BookCandidateRow } from "./BookCandidate";
import { BookEvalGraph } from "./BookEvalGraph";
import { BookLineRow } from "./BookLineRow";
import { BookNavigation } from "./BookNavigation";
import { BookNotice } from "./BookNotice";
import { BookSimilarCard } from "./BookSimilarCard";

const meta = { title: "Book/Parts", parameters: { layout: "fullscreen" } } satisfies Meta;
export default meta;
const fullHand = { R: 1, B: 1, G: 2, S: 2, N: 2, L: 2, P: 12 };
const labels = {
    first: "最初へ",
    prev: "前の手",
    next: "次の手",
    last: "最後へ",
    ply: (n: number) => `${n}手目`,
    outside: "定跡に無い",
    analyze: "検討する",
    analyzeShort: "検討",
    stop: "止める",
    candidates: (n: number) => `候補 ${n}`,
    within30: (n: number) => `差30以内 ${n}`,
    loss: "差",
    lossBy: (n: number) => `1位との差 ${n}`,
    value: (value: string) => `評価値 ${value}`,
    ahead: "この先",
    count: (n: number) => `${n}手`,
    merge: (n: number) => `↳ ${n}手目`,
    limit: "60手+",
    repetition: "千日手",
    record: "棋譜",
    added: "足した手",
    unranked: "定跡外",
    revised: "値を更新",
    noValue: "値なし",
    rank: (n: number) => `${n}位`,
    more: (n: number) => `ほか ${n}`,
    move: (ply: number, rank: number | null, name: string) =>
        `${ply}手目 ${rank === null ? "" : `${rank}位 `}${name}`,
    moreAt: (ply: number, n: number) => `${ply}手目 ほか${n}`,
    score: "評価値",
};
const similarLabels = {
    changes: (n: number) => `${n}か所違い`,
    turn: (side: "sente" | "gote") => (side === "sente" ? "先手番" : "後手番"),
    hands: "持ち駒",
    noHands: "なし",
    present: (piece: string) => `${piece} あり`,
    absent: (piece: string) => `${piece} なし`,
    pawnsTraded: (traded: boolean, file: string) => `${file}筋 歩交換${traded ? "" : "なし"}`,
    best: "最善",
    noValue: "値なし",
};
const start = createInitialPositionState();
const moves = ["7六歩", "2六歩", "7八金", "5五角打", "2三銀右不成", "3三桂不成"].map((name, i) => ({
    name,
    usi: ["7g7f", "2g2f", "6i7h", "B*5e", "1d2c", "4e3c"][i],
    loss: [0, 5, 30, 31, 100, 200][i],
    added: i === 1,
}));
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
        { usi: "2g2f", end: "merge", mergePly: 24, count: 2, replies: [] },
        { usi: "6i7h", end: "stop", count: 0, replies: [] },
        { usi: "9g9f", end: "repetition", count: 8, replies: [] },
        { usi: "5g5f", end: "limit", count: 60, replies: [] },
        { usi: "3g3f", end: "merge", mergePly: 124, count: 12, replies: [] },
    ];
    return (
        <>
            <BookCandidateHeader title="☗25手目" count={7} within30={3} labels={labels} />
            {ahead.map((a, i) => (
                <BookCandidateRow
                    key={a.usi}
                    position={start}
                    labels={labels}
                    move={{
                        usi: a.usi,
                        value: [38, 33, 8, 0, -62, -32000][i],
                        loss: [0, 5, 30, 38, 100, 32038][i],
                        origin: i === 5 ? "revised" : i === 3 ? "added" : "book",
                    }}
                    next={selected === a.usi}
                    played={i === 1 || i === 5}
                    ahead={a}
                    onSelect={select}
                />
            ))}
            <BookCandidateRow
                position={parseStudySfen("4k4/9/9/6S1S/9/9/9/9/4K4 b -")}
                labels={labels}
                move={{ usi: "1d2c", value: null, loss: null, origin: "added" }}
                next={selected === "1d2c"}
                onSelect={select}
            />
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

function Parts() {
    const [flip, toggle] = useState(false);
    const [analyzing, setAnalyzing] = useState(false);
    const [ply, select] = useState(4);
    const [passed, setPassed] = useState("4e3c");
    const grid = boardToGrid(start.board);
    const values = [
        0,
        35,
        42,
        39,
        38,
        10,
        null,
        -50,
        51,
        18,
        20,
        30,
        -15,
        -22,
        -10,
        30,
        11,
        -6,
        -4,
        -46,
        -150,
    ];
    const nav = {
        labels,
        ply,
        total: values.length - 1,
        known: true,
        analyzing,
        onFlip: () => toggle(!flip),
        onAnalysis: () => setAnalyzing(!analyzing),
        onPlySelect: select,
        move: "☖4二玉",
        value: values[ply],
    };
    const graph = {
        values,
        currentPly: ply,
        currentText: `${ply}手目`,
        onPlySelect: select,
        emptyLabel: "評価値が無い",
        width: 340,
    };
    const line = {
        labels,
        moves,
        current: false,
        onSelect: setPassed,
        onMore: () => setPassed(moves[5].usi),
    };
    const cards = { labels: similarLabels, flipBoard: flip, onSelect: nav.onFlip };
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
                <BookNavigation {...nav} />
                <BookEvalGraph
                    {...graph}
                    width={564}
                    height={80}
                    bookPlies={new Set([1, 2, 3, 4, 5, 8, 9, 10])}
                />
                <div className="w-full max-w-[500px]">
                    <BookNavigation
                        {...nav}
                        ply={124}
                        total={200}
                        move="☖3三銀左上不成"
                        value={-32000}
                    />
                </div>
                <div className="w-full max-w-[340px]">
                    <BookNavigation
                        {...nav}
                        compact
                        ply={124}
                        total={124}
                        move="☖2三銀右不成"
                        value={-32000}
                        analyzing
                    />
                    <BookNavigation
                        {...nav}
                        compact
                        ply={0}
                        move=""
                        value={null}
                        known={false}
                        analysisFirst
                    />
                    <BookNavigation
                        {...nav}
                        compact
                        ply={24}
                        startPly={24}
                        total={47}
                        move="☖4二玉"
                        value={null}
                    />
                    <BookEvalGraph {...graph} compact height={40} currentPly={20} />
                    <BookEvalGraph
                        {...graph}
                        compact
                        height={40}
                        values={Array.from({ length: 201 }, (_, i) =>
                            Math.round(38 * Math.sin(i / 8)),
                        )}
                        currentPly={124}
                    />
                    <BookEvalGraph {...graph} compact height={40} values={[null]} currentPly={0} />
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
                <BookLineRow {...line} columns={5} ply={23} passed={moves[0].usi} />
                <div className="w-full max-w-[262px]">
                    <BookLineRow
                        {...line}
                        columns={4}
                        ply={24}
                        passed={passed}
                        current
                        previous={moves[1].usi}
                    />
                </div>
                <div className="w-full max-w-[212px]">
                    <BookLineRow
                        {...line}
                        columns={3}
                        ply={25}
                        moves={Array.from({ length: 106 }, (_, i) => ({
                            ...moves[i % 6],
                            name: i === 2 ? "3三銀左上不成" : moves[i % 6].name,
                            usi: String(i),
                        }))}
                    />
                </div>
                <BookLineRow
                    {...line}
                    columns={4}
                    ply={26}
                    moves={moves.slice(0, 1)}
                    passed={moves[0].usi}
                />
                {[1, 6].map((n) => (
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
