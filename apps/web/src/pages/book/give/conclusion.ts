import { outsideOf, type Reached } from "../similar/outside";
import type { CutMove } from "../view";

/** 渡された棋譜が、定跡のどこまでに当たるか。 */
export type Conclusion =
    /** `ply` の手から先に、定跡の局面が無い。 */
    | { kind: "left"; ply: number }
    /** `ply` の手までは定跡にあり、その先が無い。 */
    | { kind: "ended"; ply: number }
    | { kind: "throughout" }
    /** 途中で一度外れたが、最後の局面は定跡にある。 */
    | { kind: "returned" }
    /** 定跡を外れる前に、`ply` の手が指せないか読めない。 */
    | { kind: "cut"; ply: number }
    | { kind: "unknown" };

/** 棋譜の結論。`record` は、渡された手の分だけの局面。まだ引き終わっていなければ null。 */
export function concludeRecord(record: readonly Reached[], cut: CutMove | null): Conclusion | null {
    if (record.some(({ known }) => known === null)) return null;
    const last = record[record.length - 1];
    if (last.moves.length === 0) {
        const { reason } = outsideOf(record, last.ply, true) ?? {};
        if (reason?.kind === "notCandidate") return { kind: "left", ply: reason.ply };
        if (reason?.kind !== "bookUntil") return { kind: "unknown" };
        if (reason.ply < last.ply) return { kind: "ended", ply: reason.ply };
    }
    if (cut) return { kind: "cut", ply: last.ply + 1 };
    const left = record.some(
        ({ move }, i) => i > 0 && !record[i - 1].moves.some(({ usi }) => usi === move),
    );
    return { kind: left ? "returned" : "throughout" };
}

/** 渡された棋譜を開く手数。候補手がある最後の局面で、1 つも無ければ開始局面。 */
export const landingOf = (positions: readonly Reached[]) =>
    (positions.filter(({ moves }) => moves.length > 0).at(-1) ?? positions[0]).ply;
