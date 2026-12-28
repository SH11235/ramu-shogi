import type { AddedStep } from "@shogi/book-client";
import { useState } from "react";
import { useBookViewer, type ViewerPosition } from "../viewer/context";
import { stepsBefore } from "./adding";

interface Together {
    sfen: string;
    key: string;
    steps: readonly AddedStep[];
}

/** 局面 `at` で手を足すと、一緒に入る手前の手。足した後も、下の行を動かさないように、同じ局面にいる間は返す。 */
export function useTogether(at: ViewerPosition, reads: boolean): readonly AddedStep[] {
    const { line, loading } = useBookViewer();
    const [kept, setKept] = useState<Together | null>(null);
    if (!reads) return [];
    const steps = loading ? [] : (stepsBefore(line, at.ply - line[0].ply) ?? []);
    const key = steps.map(({ sfen, usi }) => `${sfen} ${usi}`).join("\n");
    if (key !== "" && (kept?.sfen !== at.sfen || kept.key !== key)) {
        setKept({ sfen: at.sfen, key, steps });
    }
    if (steps.length > 0) return steps;
    return kept?.sfen === at.sfen ? kept.steps : [];
}
