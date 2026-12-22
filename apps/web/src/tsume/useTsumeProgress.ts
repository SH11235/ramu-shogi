import { useLocalStorage } from "@shogi/ui/components/shogi-match/hooks/useLocalStorage";
import { TSUME_LENGTHS, type TsumeLength } from "./tsumeLengths";

/** 解いた問題。キーは日の番号、値は解いた手数 */
type SolvedByDay = Readonly<Record<string, readonly TsumeLength[]>>;

const STORAGE_KEY = "shogi-tsume-solved";
const NOTHING_SOLVED: SolvedByDay = {};

/** 保存値は利用者の端末にあり、形が壊れていることがある */
const solvedOn = (saved: SolvedByDay | null, day: number): readonly TsumeLength[] => {
    const lengths: unknown = saved?.[day];
    return Array.isArray(lengths) ? lengths : [];
};

export function useTsumeProgress() {
    const [solved, setSolved] = useLocalStorage<SolvedByDay>(STORAGE_KEY, NOTHING_SOLVED, false);
    return {
        isSolved: (day: number, length: TsumeLength) => solvedOn(solved, day).includes(length),
        /** まだ解いていない最も短い問題。全部解いていれば最初の問題 */
        firstUnsolved: (day: number): TsumeLength =>
            TSUME_LENGTHS.find((length) => !solvedOn(solved, day).includes(length)) ??
            TSUME_LENGTHS[0],
        markSolved: (day: number, length: TsumeLength) => {
            if (solvedOn(solved, day).includes(length)) return;
            setSolved((previous) => ({
                ...previous,
                [day]: TSUME_LENGTHS.filter(
                    (n) => n === length || solvedOn(previous, day).includes(n),
                ),
            }));
        },
    };
}
