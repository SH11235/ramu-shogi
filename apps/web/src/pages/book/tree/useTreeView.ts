import { useEffect, useState } from "react";
import type { BookView } from "../view";
import { NO_FOLDS, type TreeFolds } from "./model";

export type MovesView = "table" | "tree";

export interface TreeView {
    /** 候補手と手順を、表で見るか、木で見るか。 */
    shown: MovesView;
    show(view: MovesView): void;
    folds: TreeFolds;
    setFolds(change: (folds: TreeFolds) => TreeFolds): void;
    zoom: number;
    setZoom(zoom: number): void;
}

/** 開いたものの見分け。手を進めても変わらない。 */
const markOf = ({ opened: { from, given, opening, similar, line } }: BookView) =>
    [from, given, opening, similar?.found[similar.index].sfen, line.start].join(" ");

/** いま開いているものと、「戻る」で戻れるもの。 */
const marksOf = (view: BookView | null): string[] =>
    view ? [markOf(view), ...marksOf(view.before)] : [];

const KEY = "shogi-book-trees";

/** 読み込み直す前に、木で見ていたもの。 */
function readTrees(): readonly string[] {
    try {
        const kept: unknown = JSON.parse(window.sessionStorage.getItem(KEY) ?? "[]");
        return Array.isArray(kept) ? kept : [];
    } catch {
        return [];
    }
}

function writeTrees(trees: readonly string[]) {
    try {
        window.sessionStorage.setItem(KEY, JSON.stringify(trees));
    } catch {
        // 端末に残せない設定なら、読み込み直すと表に戻る。
    }
}

/** 画面を離れるまでの間だけ、同じタブに残す。離れた後に開き直したら、新しく開いたもの。 */
function useKeptTrees() {
    const [trees, setTrees] = useState(readTrees);
    useEffect(() => {
        writeTrees(trees);
        return () => writeTrees([]);
    }, [trees]);
    return [trees, setTrees] as const;
}

/**
 * 木の見せ方。新しく開いたものは表から始め、戻ったときは、そこで選んでいた方を出す。表に替えて戻っても、
 * 開いた所と拡大率を保つ。`start` が替わると、別の木になる。
 */
export function useTreeView(start: string, view: BookView): TreeView {
    const marks = marksOf(view);
    /** 木で見ているもの。戻れなくなったものは忘れる。 */
    const [trees, setTrees] = useKeptTrees();
    if (trees.some((mark) => !marks.includes(mark))) {
        setTrees(trees.filter((mark) => marks.includes(mark)));
    }
    const [kept, setKept] = useState({ start, folds: NO_FOLDS });
    const [zoom, setZoom] = useState(1);
    const [mark] = marks;
    return {
        shown: trees.includes(mark) ? "tree" : "table",
        show: (shown) =>
            setTrees([
                ...trees.filter((other) => other !== mark),
                ...(shown === "tree" ? [mark] : []),
            ]),
        folds: kept.start === start ? kept.folds : NO_FOLDS,
        setFolds: (change) =>
            setKept((old) => ({
                start,
                folds: change(old.start === start ? old.folds : NO_FOLDS),
            })),
        zoom,
        setZoom,
    };
}
