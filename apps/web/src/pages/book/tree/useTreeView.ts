import { useEffect, useState } from "react";
import type { BookView } from "../view";
import type { ViewerPosition } from "../viewer/context";
import { useTrail } from "./useTrail";

export type MovesView = "table" | "tree";

export interface TreeView {
    /** 次の手の横に、棋譜を並べるか、いままでの手を列で並べるか。 */
    shown: MovesView;
    show(view: MovesView): void;
    /**
     * 手順 `line` の手数 `ply` の局面から `usi` へ進んだことがあれば、その先で通った手。別の手に替えた後で元の手を
     * 押すと、その先も戻る。
     */
    restOf(line: readonly ViewerPosition[], ply: number, usi: string): readonly string[];
}

/** 開いたものの見分け。手を進めても変わらない。 */
export const markOf = ({ opened: { from, given, opening, similar, line } }: BookView) =>
    [from, given, opening, similar?.found[similar.index].sfen, line.start].join(" ");

/** いま開いているものと、「戻る」で戻れるもの。 */
const marksOf = (id: string, view: BookView | null): string[] =>
    view ? [`${id} ${markOf(view)}`, ...marksOf(id, view.before)] : [];

const KEY = "shogi-book-trees";

/** 読み込み直す前に、ツリーで見ていたもの。 */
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

/** 定跡 `id` での、ツリーの見せ方。新しく開いたものは表から始め、戻ったときは、そこで選んでいた方を出す。 */
export function useTreeView(id: string, view: BookView): TreeView {
    const marks = marksOf(id, view);
    /** ツリーで見ているもの。戻れなくなったものは忘れる。 */
    const [trees, setTrees] = useKeptTrees();
    if (trees.some((mark) => !marks.includes(mark))) {
        setTrees(trees.filter((mark) => marks.includes(mark)));
    }
    const trail = useTrail(view.line);
    const [mark] = marks;
    return {
        shown: trees.includes(mark) ? "tree" : "table",
        show: (shown) =>
            setTrees([
                ...trees.filter((other) => other !== mark),
                ...(shown === "tree" ? [mark] : []),
            ]),
        restOf(line, ply, usi) {
            const before = line.slice(0, ply - line[0].ply + 1).flatMap(({ move }) => move ?? []);
            return trail([...before, usi]);
        },
    };
}
