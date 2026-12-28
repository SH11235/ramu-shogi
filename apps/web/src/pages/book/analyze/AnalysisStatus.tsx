import { t } from "@shogi/i18n";
import { textWidth } from "@shogi/ui/components/book/textWidth";
import { RamRunningIcon } from "@shogi/ui/components/ram-running-icon";
import { Button } from "@shogi/ui/primitives/button";
import type { MoveTable } from "../moves/useMoveTable";
import { useBookViewer } from "../viewer/context";
import { depthsOf } from "./reading";
import type { AnalysisSwitch } from "./useAnalysisSwitch";

const GAP = 6;
/** 走るラムの、1 ドットの大きさごとの幅。 */
const RAM_WIDTH = { 2: 44, 1: 22 };
/** ボタンの、字の左右の余白と枠。 */
const BUTTON_AROUND = 14;

/** 1 行に並べる物。`depth` が無ければ、深さを書かない。 */
interface Shown {
    depth?: string;
    ram?: 1 | 2;
    hide?: string;
}

const widthOf = ({ depth, ram, hide }: Shown) =>
    (depth ? textWidth(depth, 12) + GAP : 0) +
    (ram ? RAM_WIDTH[ram] : 0) +
    (hide ? textWidth(hide, 12) + BUTTON_AROUND : 0);

const depthText = (from: number, to: number) =>
    from === to
        ? t("bookPage.analyze.depth", { n: from })
        : t("bookPage.analyze.depthRange", { from, to });

/** 読んでいる間に出す物。幅は 2 桁の深さで見積もり、読みが進むたびに出す物を替えない。 */
function whileRunning(from: number, to: number, room: number): Shown {
    const options = [
        { ranges: true, ram: 2 },
        { ranges: true, ram: 1 },
        { ranges: false, ram: 1 },
    ] as const;
    const fitting = options.find(
        ({ ranges, ram }) => widthOf({ depth: depthText(20, ranges ? 21 : 20), ram }) <= room,
    );
    return { depth: depthText(from, fitting?.ranges ? to : from), ram: fitting?.ram };
}

/** 止めた後に出す物。ボタンは、いつも端まで見せる。 */
function afterStop(from: number, to: number, room: number): Shown {
    const [long, short] = [t("bookPage.analyze.hide"), t("bookPage.analyze.hideShort")];
    const options: Shown[] = [
        { depth: depthText(from, to), hide: long },
        { depth: depthText(from, to), hide: short },
        // 1 つだけ書くなら、どの行も届いている深さにする。
        { depth: depthText(from, from), hide: short },
    ];
    return options.find((option) => widthOf(option) <= room) ?? { hide: short };
}

interface AnalysisStatusProps {
    table: MoveTable;
    analysis: AnalysisSwitch;
    /** 検討のエンジンの準備ができた。 */
    ready: boolean;
    /** 使える幅。 */
    room: number;
}

/** 並べている読みの深さと、読んでいる間だけの走るラム。止めた後は、読みを隠せる。 */
export function AnalysisStatus({ table, analysis, ready, room }: AnalysisStatusProps) {
    const { reading } = table;
    const { actions } = useBookViewer();
    const [from, to] = reading ? depthsOf(reading) : [0, 0];
    const { depth, ram, hide } = (analysis.reading ? whileRunning : afterStop)(from, to, room);
    return (
        <span className="flex min-w-0 items-center gap-1.5">
            {ram === 2 && (
                // 絵の上の 2 ドットは空いている。上げて、足を下の線から離す。
                <span className="flex -translate-y-1">
                    <RamRunningIcon />
                </span>
            )}
            {ram === 1 && (
                <span className="flex">
                    <RamRunningIcon dotSize={1} />
                </span>
            )}
            {reading ? (
                depth && <span>{depth}</span>
            ) : (
                <span role="status" className="min-w-0 truncate">
                    {analysis.reading &&
                        t(ready ? "bookPage.analyze.searching" : "bookPage.analyze.preparing")}
                </span>
            )}
            {hide && (
                <Button
                    variant="outline"
                    className="relative h-6 shrink-0 px-1.5 text-xs after:absolute after:inset-x-0 after:-inset-y-2"
                    onClick={() => actions.setPanel("moves")}
                >
                    {hide}
                </Button>
            )}
        </span>
    );
}
