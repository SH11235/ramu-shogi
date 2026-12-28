import { type Departure, departures, type Reached } from "../similar/outside";
import type { CutMove } from "../view";

/** 渡された棋譜が、定跡のどこまでに当たるか。 */
export type Conclusion =
    /** 定跡から出た所。1 つはある。 */
    | { kind: "left"; departures: readonly Departure[] }
    | { kind: "throughout" }
    /** 定跡を外れる前に、`ply` の手が指せないか読めない。 */
    | { kind: "cut"; ply: number }
    | { kind: "unknown" };

/** 棋譜の結論。`record` は、渡された手の分だけの局面。まだ引き終わっていなければ null。 */
export function concludeRecord(record: readonly Reached[], cut: CutMove | null): Conclusion | null {
    if (record.some(({ known }) => known === null)) return null;
    if (record.every(({ moves }) => moves.length === 0)) return { kind: "unknown" };
    const found = departures(record);
    if (found.length > 0) return { kind: "left", departures: found };
    return cut ? { kind: "cut", ply: record[record.length - 1].ply + 1 } : { kind: "throughout" };
}

/** 渡された棋譜を開く手数。初めに定跡から出る手の手前。出なければ、候補手がある最後の局面。 */
export function landingOf(positions: readonly Reached[]): number {
    const conclusion = concludeRecord(positions, null);
    if (conclusion?.kind === "left") return conclusion.departures[0].ply - 1;
    return (positions.filter(({ moves }) => moves.length > 0).at(-1) ?? positions[0]).ply;
}
