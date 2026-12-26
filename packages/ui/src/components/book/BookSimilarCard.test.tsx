import { STUDY_HIRATE_SFEN } from "@shogi/app-core";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { SimilarPosition } from "../../../../book-client/src/types";
import { BookSimilarCard, differenceLines } from "./BookSimilarCard";

afterEach(cleanup);
const labels = {
    first: "最善",
    noValue: "値なし",
    score: "評価値",
    hand: "持ち駒",
    places: (n: number) => `違い ${n}か所`,
    more: (n: number) => `ほか ${n}`,
    turn: () => "手番が後手",
    difference: (text: string) => `違い ${text}`,
    present: (piece: string) => `${piece}がある`,
    absent: (piece: string) => `${piece}が無い`,
    pawnsTraded: (traded: boolean, file: string) => `${file}筋 歩交換${traded ? "" : "なし"}`,
};
const differences: SimilarPosition["differences"] = [
    { kind: "moved", piece: "K", foundPiece: "K", from: "6h", to: "5i" },
    { kind: "hand", side: "sente", piece: "P", count: 1, foundCount: 2 },
    { kind: "added", square: "7g", piece: "P" },
    { kind: "missing", square: "8c", piece: "p" },
    { kind: "added", square: "9c", piece: "p" },
    { kind: "missing", square: "4f", piece: "p" },
];
const best = { usi: "7g7f", value: 33, playable: true };
function position(changes: number): SimilarPosition {
    return {
        sfen: STUDY_HIRATE_SFEN,
        turn: "sente",
        differences: differences.slice(0, changes),
        changes,
        places: changes + 1,
        squares: ["6h", "5i"],
        best,
    };
}
it("移動と持ち駒の種類で数え、3行の末尾に残数、6件からは場所の総数を出す", () => {
    const lines = (n: number, layout: "portrait" | "mobile" | "landscape") =>
        differenceLines({ position: position(n), labels, layout, notation: "japanese" });
    expect(lines(5, "landscape")).toHaveLength(5);
    expect(lines(3, "portrait")).toEqual(["違い ☗6八玉→5九", "☗持ち駒 歩1→2", "☗7七歩がある"]);
    expect(lines(4, "portrait")[2]).toBe("ほか 2");
    expect(lines(5, "mobile")).toEqual(["違い ☗6八玉→5九", "☗持ち駒 歩1→2", "ほか 3"]);
    expect(lines(6, "landscape")).toEqual(["違い 7か所"]);
});
it("無い駒・歩交換・手番の違いを言葉にする", () => {
    const kinds: SimilarPosition["differences"] = [
        { kind: "missing", square: "4f", piece: "p" },
        { kind: "pawnsTraded", squares: ["2d", "2f"], traded: true },
        { kind: "pawnsTraded", squares: ["8f", "8d"], traded: false },
        { kind: "moved", from: "8b", to: "8f", piece: "r", foundPiece: "+r" },
        { kind: "turn", found: "gote" },
    ];
    const found = { ...position(5), differences: kinds };
    const shown = { position: found, labels, layout: "landscape" as const };
    expect(differenceLines({ ...shown, notation: "japanese" })).toEqual([
        "違い ☖4六歩が無い",
        "2筋 歩交換",
        "8筋 歩交換なし",
        "☖8二飛→8六龍",
        "手番が後手",
    ]);
    expect(differenceLines({ ...shown, notation: "western" })[0]).toBe("違い ☖P 46が無い");
    expect(differenceLines({ ...shown, notation: "western" })[3]).toBe("☖R 82→+R 86");
});
it("今も指せる手だけを評価値に添える", () => {
    const onSelect = vi.fn();
    const props = { labels, layout: "mobile" as const, onSelect, position: position(1) };
    const v = render(<BookSimilarCard {...props} />);
    expect(v.container.textContent).toContain("最善 ☗7六歩 +33");
    fireEvent.click(v.getByRole("button"));
    expect(onSelect).toHaveBeenCalledOnce();
    v.rerender(
        <BookSimilarCard
            {...props}
            position={{ ...props.position, best: { ...best, playable: false } }}
        />,
    );
    expect(v.container.textContent).toContain("評価値 +33");
    expect(v.container.textContent).not.toContain("7六歩");
    const unscored = (playable: boolean) => ({
        ...props.position,
        best: { ...best, playable, value: null },
    });
    v.rerender(<BookSimilarCard {...props} position={unscored(true)} />);
    expect(v.container.textContent).toContain("☗7六歩 —値なし");
    expect(v.container.textContent).not.toContain("最善");
    v.rerender(<BookSimilarCard {...props} position={unscored(false)} />);
    expect(v.container.textContent).toContain("評価値 —値なし");
});
