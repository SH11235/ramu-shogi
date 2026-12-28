import { isOutside, outsideOf, type Reached } from "../similar/outside";
import type { CutMove } from "../view";

/** 渡された棋譜が、定跡のどこまでに当たるか。 */
export type Conclusion =
    /**
     * `ply` の手から先が、全部定跡に無い。`ends` は、その手前で定跡の方が終わっていたこと。`strays` は、
     * その前にも外れた手。`landing` は、候補手のある最後の局面。
     */
    | {
          kind: "left";
          ply: number;
          ends: boolean;
          strays: readonly number[];
          landing: number;
      }
    | { kind: "throughout" }
    /** 途中で外れたが、最後の局面は定跡にある。 */
    | { kind: "returned"; strays: readonly number[] }
    /** 定跡を外れる前に、`ply` の手が指せないか読めない。 */
    | { kind: "cut"; ply: number }
    | { kind: "unknown" };

/** 棋譜の結論。`record` は、渡された手の分だけの局面。まだ引き終わっていなければ null。 */
export function concludeRecord(record: readonly Reached[], cut: CutMove | null): Conclusion | null {
    if (record.some(({ known }) => known === null)) return null;
    const last = record[record.length - 1];
    const outside = record.flatMap(({ ply }, i) => (isOutside(record, i) ? ply : []));
    if (last.moves.length === 0) {
        const { reason, lastPly } = outsideOf(record, last.ply, true) ?? {};
        if (lastPly == null || !reason || !("ply" in reason)) return { kind: "unknown" };
        const { ply } = reason;
        if (ply <= last.ply) {
            const strays = outside.filter((at) => at < ply);
            const ends = reason.kind === "bookUntil";
            return { kind: "left", ply, ends, strays, landing: lastPly };
        }
    }
    if (cut) return { kind: "cut", ply: last.ply + 1 };
    return outside.length > 0 ? { kind: "returned", strays: outside } : { kind: "throughout" };
}

/** 渡された棋譜を開く手数。候補手がある最後の局面で、1 つも無ければ開始局面。 */
export const landingOf = (positions: readonly Reached[]) =>
    (positions.filter(({ moves }) => moves.length > 0).at(-1) ?? positions[0]).ply;
