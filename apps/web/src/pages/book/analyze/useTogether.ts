import type { AddedStep } from "@shogi/book-client";
import { useState } from "react";
import { useBookViewer, type ViewerPosition } from "../viewer/context";
import { stepsBefore } from "./adding";

interface Together {
    /** 始まりの局面からの手順。同じ局面でも、来た道が違えば、一緒に入る手も違う。 */
    route: string;
    key: string;
    steps: readonly AddedStep[];
}

const NONE: Together = { route: "", key: "", steps: [] };

/**
 * 局面 `at` で手を足すと、一緒に入る手前の手。足した後も、下の行を動かさないように、その局面にいる間は返す。
 * 離れたら忘れる。戻るまでに、手前の手だけを足してあることがある。
 */
export function useTogether(at: ViewerPosition, reads: boolean): readonly AddedStep[] {
    const { line, loading } = useBookViewer();
    const [kept, setKept] = useState(NONE);
    const index = at.ply - line[0].ply;
    const steps = (reads && !loading && stepsBefore(line, index)) || [];
    const route = line
        .slice(0, index + 1)
        .map(({ ply, sfen, move }) => `${ply} ${move ?? sfen}`)
        .join("\n");
    const key = steps.map(({ sfen, usi }) => `${sfen} ${usi}`).join("\n");
    const isHere = kept.route === route;
    if (key !== "" && !(isHere && kept.key === key)) setKept({ route, key, steps });
    else if (!loading && !isHere && kept !== NONE) setKept(NONE);
    if (steps.length > 0) return steps;
    return reads && isHere ? kept.steps : [];
}
