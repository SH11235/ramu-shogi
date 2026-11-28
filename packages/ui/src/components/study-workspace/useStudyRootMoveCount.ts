import { getPositionService, studyPassRightsForLine } from "@shogi/app-core";
import { useEffect, useEffectEvent, useState } from "react";
import type { StudyFetchLegalMoves } from "./useStudyMoveEditing";

/**
 * 局面の合法手の数（いま調べている手の「12 / 87 手」の全体）。`enabled` の間だけ確かめ、確かめられ
 * なければ null。
 */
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
        const passRights = studyPassRightsForLine(startSfen, moves);
        const options = passRights ? { passRights } : undefined;
        let legalMoves: Promise<string[]>;
        try {
            legalMoves = fetchLegalMoves
                ? fetchLegalMoves(startSfen, moves, options)
                : getPositionService().getLegalMoves(startSfen, moves, options);
        } catch {
            // 局面の部品を用意していない画面（テストなど）では数えない。
            return;
        }
        legalMoves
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
