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

/** 局面 `at` で手を足すと、一緒に入る手前の手。足した後も、下の行を動かさないように、同じ局面にいる間は返す。 */
export function useTogether(at: ViewerPosition, reads: boolean): readonly AddedStep[] {
    const { line, loading } = useBookViewer();
    const [kept, setKept] = useState<Together | null>(null);
    if (!reads) return [];
    const index = at.ply - line[0].ply;
    const steps = loading ? [] : (stepsBefore(line, index) ?? []);
    const route = line
        .slice(0, index + 1)
        .map(({ ply, sfen, move }) => `${ply} ${move ?? sfen}`)
        .join("\n");
    const key = steps.map(({ sfen, usi }) => `${sfen} ${usi}`).join("\n");
    if (key !== "" && (kept?.route !== route || kept.key !== key)) setKept({ route, key, steps });
    if (steps.length > 0) return steps;
    return kept?.route === route ? kept.steps : [];
}
