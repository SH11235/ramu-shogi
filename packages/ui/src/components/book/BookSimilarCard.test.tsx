import { STUDY_HIRATE_SFEN } from "@shogi/app-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { SimilarPosition } from "../../../../book-client/src/types";
import { BookSimilarCard, differenceLines } from "./BookSimilarCard";

afterEach(cleanup);
const labels = {
    changes: (n: number) => `${n}か所違い`,
    turn: (side: string) => (side === "sente" ? "先手番" : "後手番"),
    turnToo: "手番も違う",
    turnOnly: "手番だけ違う",
    hands: "持ち駒",
    noHands: "なし",
    present: (piece: string) => `${piece} あり`,
    absent: (piece: string) => `${piece} なし`,
    now: (found: string, now: string) => `${found}（今 ${now}）`,
    pawnsTraded: (traded: boolean, file: string) => `${file}筋 歩交換${traded ? "" : "なし"}`,
    best: "最善",
    noValue: "値なし",
};
const differences: SimilarPosition["differences"] = [
    { kind: "moved", piece: "P", foundPiece: "P", from: "9e", to: "9f" },
    { kind: "moved", from: "8b", to: "8f", piece: "r", foundPiece: "+r" },
    { kind: "missing", square: "4f", piece: "p" },
    { kind: "added", square: "7g", piece: "P" },
    { kind: "pawnsTraded", squares: ["2d", "2f"], traded: true },
    { kind: "pawnsTraded", squares: ["8f", "8d"], traded: false },
    { kind: "hand", side: "sente", piece: "P", count: 1, foundCount: 2 },
    { kind: "turn", found: "gote" },
];
const position: SimilarPosition = {
    sfen: STUDY_HIRATE_SFEN,
    turn: "sente",
    differences,
    changes: differences.length,
    places: 12,
    squares: ["9e", "9f"],
    best: { usi: "7g7f", value: 33 },
};

it("違いを全部、見つかった局面の形で書き、探した局面の形を添える", () => {
    expect(differenceLines(differences, labels, "japanese")).toEqual([
        "持ち駒 ☗歩 2（今 1）",
        "☗歩 9六（今 9五）",
        "☖龍 8六（今 飛 8二）",
        "☖4六歩 なし",
        "☗7七歩 あり",
        "2筋 歩交換",
        "8筋 歩交換なし",
        "手番も違う",
    ]);
    expect(differenceLines(differences, labels, "western").slice(1, 4)).toEqual([
        "☗P 96（今 95）",
        "☖+R 86（今 R 82）",
        "☖P 46 なし",
    ]);
});

it("同じ升の駒が替わっていれば、見つかった局面の駒に、探した局面の駒を添える", () => {
    const replaced = (piece: string, foundPiece: string) =>
        [{ kind: "replaced", square: "7a", piece, foundPiece }] as const;
    expect(differenceLines(replaced("r", "s"), labels, "japanese")).toEqual(["☖7一銀（今 飛）"]);
    expect(differenceLines(replaced("R", "s"), labels, "japanese")).toEqual(["☖7一銀（今 ☗飛）"]);
    expect(differenceLines(replaced("r", "s"), labels, "western")).toEqual(["☖S 71（今 R）"]);
});

it("手番が違う局面だけを並べる所では、ほかの違いだけを書く", () => {
    const { container } = render(
        <BookSimilarCard {...{ labels, position }} saysTurn={false} onSelect={() => undefined} />,
    );
    expect(container.textContent).toContain("8筋 歩交換なし");
    expect(container.textContent).not.toContain("手番も違う");
});

it("手番だけが違うときは、盤を見比べさせずに、見出しで言う", () => {
    const only = { ...position, differences: [{ kind: "turn", found: "gote" }], changes: 1 };
    const { container } = render(
        <BookSimilarCard
            labels={labels}
            onSelect={() => undefined}
            position={only as SimilarPosition}
        />,
    );
    expect(container.textContent).toContain("手番だけ違う");
    expect(container.textContent).not.toContain("手番も違う");
});

it("違いの数・見つかった局面の最善手と評価値を書き、押すと開く", () => {
    const onSelect = vi.fn();
    const props = { labels, onSelect, position };
    const { container, rerender } = render(<BookSimilarCard {...props} />);
    expect(container.textContent).toContain("7か所違い");
    expect(container.textContent).toContain("最善 ☗7六歩 +33");
    fireEvent.click(screen.getByRole("button"));
    expect(onSelect).toHaveBeenCalledOnce();
    const best = { usi: "7g7f", value: null };
    rerender(<BookSimilarCard {...props} position={{ ...position, best }} />);
    expect(container.textContent).toContain("最善 ☗7六歩 —値なし");
});

it("違いが無ければ見出しと、頼まれたときだけ手番と持ち駒を書く", () => {
    const same = { ...position, differences: [], changes: 0, squares: [] };
    const props = { labels, onSelect: () => undefined, title: "13手目 ☗7八金" };
    const { container, rerender } = render(<BookSimilarCard {...props} position={same} />);
    expect(container.textContent).toContain("13手目 ☗7八金");
    expect(container.textContent).not.toContain("持ち駒");
    rerender(<BookSimilarCard {...props} position={same} showsHands />);
    expect(container.textContent).toContain("先手番 持ち駒 なし");
    const sfen = `${STUDY_HIRATE_SFEN.split(" ")[0]} w B2Pb`;
    const held = { ...same, sfen, turn: "gote" as const };
    rerender(<BookSimilarCard {...props} position={held} showsHands />);
    expect(container.textContent).toContain("後手番 持ち駒 ☗角歩2 ☖角");
});
