import { useEffect } from "react";
import { isAtSimilar } from "../view";
import { useBookViewer } from "../viewer/context";

/** 似た局面の札を開いたところでだけ、盤に、探した局面との違いを出す。 */
export function useSimilarMarks(): void {
    const { view, setBoardMarks } = useBookViewer();
    const similar = isAtSimilar(view) ? view.similar : null;
    const squares = similar?.found[similar.index].squares ?? null;
    useEffect(() => {
        if (!squares) return;
        setBoardMarks({ squares, arrows: "none" });
        return () => setBoardMarks(null);
    }, [squares, setBoardMarks]);
}
