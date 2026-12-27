import { createInitialPositionState, positionToBookKey } from "@shogi/app-core";
import type { BookLine } from "@shogi/book-client";
import { type BookView, lineEnd, startView } from "./view";

export const SAMPLE_ID = "sample";
/** 展開した後の大きさ。 */
export const SAMPLE_FILE_BYTES = 14_909_348;
/** 切り出す前の、公開されている定跡の局面数。 */
export const SAMPLE_SOURCE_POSITIONS = 2_330_000;
/** 出どころと利用条件。 */
export const SAMPLE_LICENSE_URL = `${import.meta.env.BASE_URL}book/sample-LICENSE.txt`;

export const sampleUrl = () => `${import.meta.env.BASE_URL}book/sample.ybb.gz`;

/** 開いてすぐ行き止まりにならないように、見本の中で 1 位の手が 10 手ほど続く局面で終える。 */
const MOVES = {
    kakugawari: "2g2f 8c8d 7g7f 8d8e 8h7g 3c3d 7i8h 2b7g+ 8h7g 3a2b 2f2e 4a3b",
    aigakari: "2g2f 8c8d 2f2e 8d8e 6i7h 4a3b 3i3h 7a7b",
    yagura: "7g7f 8c8d 7i6h 3c3d 6h7g 7c7d 2g2f 6c6d 2f2e 7a6b",
    yokofudori:
        "7g7f 3c3d 2g2f 8c8d 2f2e 8d8e 6i7h 4a3b 2e2d 2c2d 2h2d 8e8f 8g8f 8b8f 2d3d 2b3c 5i5h 5a5b 3g3f 8f7f 8h7g",
    shikenbisha: "7g7f 3c3d 6g6f 8c8d 2h6h 1c1d 1g1f 5c5d 3i3h 5a4b 7i7h",
    nakabisha: "2g2f 3c3d 7g7f 5c5d 2f2e 8b5b 5i6h 5d5e 3g3f 5a6b",
    gangi: "7g7f 3c3d 2g2f 4c4d 3i4h 3a4b",
};

/** 見本の戦型。URL の `opening` に出る名前。 */
export type SampleOpening = keyof typeof MOVES;
export const SAMPLE_OPENINGS = Object.keys(MOVES) as SampleOpening[];

export const isSampleOpening = (value: unknown): value is SampleOpening =>
    SAMPLE_OPENINGS.some((opening) => opening === value);

/** 平手の開始局面。まだ 1 手も指していない。 */
export const hirateLine = (): BookLine => ({
    start: positionToBookKey(createInitialPositionState()),
    startPly: 0,
    moves: [],
});

export const sampleLine = (opening: SampleOpening): BookLine => ({
    ...hirateLine(),
    moves: MOVES[opening].split(" "),
});

/** 手順が戦型の手順の続きなら、その戦型。 */
export const openingOf = ({ start, moves }: BookLine) =>
    SAMPLE_OPENINGS.find((opening) => {
        const line = sampleLine(opening);
        return line.start === start && line.moves.every((move, i) => move === moves[i]);
    });

/** 手順が見本の戦型の手順の途中か続きで、1 つに決まれば、その戦型。 */
export function openingAlong({ start, moves }: BookLine): SampleOpening | undefined {
    const found = SAMPLE_OPENINGS.filter((opening) => {
        const line = sampleLine(opening);
        const shared = line.moves.slice(0, moves.length);
        return line.start === start && shared.every((move, i) => move === moves[i]);
    });
    return found.length === 1 ? found[0] : undefined;
}

/** 後手が組む戦型。 */
const GOTE_OPENINGS: readonly SampleOpening[] = ["nakabisha", "gangi"];

/** 見本の戦型を見始める。後手の戦型は、後手を手前にする。null は、戦型を決める前の初めの局面。 */
export function sampleView(opening: SampleOpening | null): BookView {
    const line = opening ? sampleLine(opening) : hirateLine();
    const flipped = opening !== null && GOTE_OPENINGS.includes(opening);
    return { ...startView(line, Infinity, { opening }), flipped };
}

/** 戦型を開いただけで、まだ手を進めていないか。戦型の札からいつでも開けるので、「続きから」には並べない。 */
export const isJustOpened = ({ from, line, ply, opened: { opening } }: BookView) =>
    from === "book" &&
    isSampleOpening(opening) &&
    ply === lineEnd(line) &&
    line.moves.length === sampleLine(opening).moves.length;
