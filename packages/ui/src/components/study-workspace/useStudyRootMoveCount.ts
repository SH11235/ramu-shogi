import { useEffect, useEffectEvent, useState } from "react";
import { fetchStudyLegalMoves, type StudyFetchLegalMoves } from "./useStudyMoveEditing";

/** 合法手が指定の候補手数より少ない局面でも、段を読み終えたか判断するために使う。 */
export function useStudyRootMoveCount({
    enabled,
    startSfen,
    moves,
    fetchLegalMoves,
}: {
    enabled: boolean;
    startSfen: string;
    moves: string[];
    fetchLegalMoves: StudyFetchLegalMoves | undefined;
}): number | null {
    const key = `${startSfen}|${moves.join(" ")}`;
    const [count, setCount] = useState<{ key: string; value: number } | null>(null);
    const known = count?.key === key;
    const fetchCount = useEffectEvent((requestKey: string, isCancelled: () => boolean): void => {
        fetchStudyLegalMoves(startSfen, moves, fetchLegalMoves)
            .then((legal) => {
                if (!isCancelled()) setCount({ key: requestKey, value: legal.length });
            })
            .catch(() => {
                // 数が分からなければ「12 手目」とだけ出すので、知らせない。
            });
    });
    useEffect(() => {
        if (!enabled || known) return;
        let cancelled = false;
        fetchCount(key, () => cancelled);
        return () => {
            cancelled = true;
        };
    }, [enabled, known, key]);
    return known ? count.value : null;
}
