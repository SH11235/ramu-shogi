import { useLocalStorage } from "@shogi/ui/components/shogi-match/hooks/useLocalStorage";
import { useState } from "react";
import { NO_FOLDS, type TreeFolds } from "./model";

export type MovesView = "table" | "tree";

export interface TreeView {
    /** 候補手と手順を、表で見るか、木で見るか。最後に選んだ方を端末に残す。 */
    shown: MovesView;
    show(view: MovesView): void;
    folds: TreeFolds;
    setFolds(change: (folds: TreeFolds) => TreeFolds): void;
    zoom: number;
    setZoom(zoom: number): void;
}

/** 木の見せ方。表に替えて戻っても、開いた所と拡大率を保つ。`start` が替わると、別の木になる。 */
export function useTreeView(start: string): TreeView {
    const [stored, show] = useLocalStorage<MovesView>("shogi-book-moves-view", "table", false);
    const [kept, setKept] = useState({ start, folds: NO_FOLDS });
    const [zoom, setZoom] = useState(1);
    return {
        shown: stored === "tree" ? "tree" : "table",
        show,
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
