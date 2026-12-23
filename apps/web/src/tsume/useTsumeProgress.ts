import { useLocalStorage } from "@shogi/ui/components/shogi-match/hooks/useLocalStorage";
import { TSUME_LENGTHS, type TsumeLength } from "./tsumeLengths";

/** solved は自分で詰ませた問題、tried は駒を動かしたか答えを見て、まだ詰ませていない問題 */
export type TsumeMark = "solved" | "tried";

/** 印を付けた問題。キーは日の番号、値は手数 */
type LengthsByDay = Readonly<Record<string, readonly TsumeLength[]>>;

const NOTHING: LengthsByDay = {};

/** 保存値は利用者の端末にあり、形が壊れていることがある */
const lengthsOn = (saved: LengthsByDay | null, day: number | string): readonly TsumeLength[] => {
    const lengths: unknown = saved?.[day];
    return Array.isArray(lengths) ? TSUME_LENGTHS.filter((length) => lengths.includes(length)) : [];
};

const withLength =
    (day: number, length: TsumeLength) =>
    (saved: LengthsByDay): LengthsByDay => ({
        ...saved,
        [day]: TSUME_LENGTHS.filter((n) => n === length || lengthsOn(saved, day).includes(n)),
    });

export function useTsumeProgress() {
    const [solved, setSolved] = useLocalStorage<LengthsByDay>("shogi-tsume-solved", NOTHING, false);
    // 解いた問題も残す。表示と合計では solved を優先する
    const [tried, setTried] = useLocalStorage<LengthsByDay>("shogi-tsume-tried", NOTHING, false);
    const markOf = (day: number | string, length: TsumeLength): TsumeMark | null => {
        if (lengthsOn(solved, day).includes(length)) return "solved";
        return lengthsOn(tried, day).includes(length) ? "tried" : null;
    };
    const count = (saved: LengthsByDay | null, mark: TsumeMark) =>
        Object.keys(saved ?? {})
            .filter((day) => /^(0|[1-9]\d*)$/.test(day))
            .reduce(
                (sum, day) => sum + TSUME_LENGTHS.filter((n) => markOf(day, n) === mark).length,
                0,
            );
    return {
        markOf,
        totals: { solved: count(solved, "solved"), tried: count(tried, "tried") },
        /** まだ解いていない最も短い問題。全部解いていれば最初の問題 */
        firstUnsolved: (day: number): TsumeLength =>
            TSUME_LENGTHS.find((length) => markOf(day, length) !== "solved") ?? TSUME_LENGTHS[0],
        mark: (day: number, length: TsumeLength, mark: TsumeMark) => {
            const saved = mark === "solved" ? solved : tried;
            if (lengthsOn(saved, day).includes(length)) return;
            (mark === "solved" ? setSolved : setTried)(withLength(day, length));
        },
    };
}
