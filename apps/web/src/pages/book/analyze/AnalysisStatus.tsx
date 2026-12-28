import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { RamRunningIcon } from "@shogi/ui/components/ram-running-icon";
import { Button } from "@shogi/ui/primitives/button";
import type { MoveTable } from "../moves/useMoveTable";
import { useBookViewer } from "../viewer/context";
import { depthsOf } from "./reading";
import type { AnalysisSwitch } from "./useAnalysisSwitch";

interface AnalysisStatusProps {
    table: MoveTable;
    analysis: AnalysisSwitch;
    /** 検討のエンジンの準備ができた。 */
    ready: boolean;
    /** ツリーの狭い列に出す。 */
    slim: boolean;
}

/** 並べている読みの深さと、読んでいる間だけの走るラム。止めた後は、読みを隠せる。 */
export function AnalysisStatus({ table, analysis, ready, slim }: AnalysisStatusProps) {
    const { reading } = table;
    const { actions } = useBookViewer();
    const [from, to] = reading ? depthsOf(reading) : [0, 0];
    // 狭い列では、どの行も届いている深さだけを書く。
    const depth =
        reading &&
        (from === to || slim
            ? t("bookPage.analyze.depth", { n: from })
            : t("bookPage.analyze.depthRange", { from, to }));
    const waiting = t(ready ? "bookPage.analyze.searching" : "bookPage.analyze.preparing");
    if (slim && analysis.reading) {
        return (
            // 字の長い言語で幅が足りなければ、絵の方が次の段へ折り返して隠れる。字は途中で切らない。
            <span className="flex h-7 min-w-0 flex-row-reverse flex-wrap content-start gap-x-1 overflow-hidden">
                {depth ? (
                    <span className="flex h-7 items-center">{depth}</span>
                ) : (
                    <span role="status" className="max-w-full truncate leading-7">
                        {waiting}
                    </span>
                )}
                <span className="flex h-7 items-center">
                    <RamRunningIcon dotSize={1} />
                </span>
            </span>
        );
    }
    return (
        <span className={cn("flex min-w-0 items-center", slim ? "gap-1" : "gap-1.5")}>
            {analysis.reading && (
                <>
                    {/* 絵の上の 2 ドットは空いている。上げて、足を下の線から離す。 */}
                    <span className="flex -translate-y-1 max-[359px]:hidden">
                        <RamRunningIcon />
                    </span>
                    <span className="hidden max-[359px]:flex">
                        <RamRunningIcon dotSize={1} />
                    </span>
                </>
            )}
            {depth ? (
                <span className={cn(slim && "flex h-7 min-w-0 flex-wrap overflow-hidden")}>
                    {slim && <span className="h-7 w-px" />}
                    <span className="flex h-7 items-center">{depth}</span>
                </span>
            ) : (
                <span role="status" className="min-w-0 truncate">
                    {analysis.reading && waiting}
                </span>
            )}
            {!analysis.reading && (
                <Button
                    variant="outline"
                    className="relative h-6 shrink-0 px-1.5 text-xs after:absolute after:inset-x-0 after:-inset-y-2"
                    onClick={() => actions.setPanel("moves")}
                >
                    {t(slim ? "bookPage.analyze.hideShort" : "bookPage.analyze.hide")}
                </Button>
            )}
        </span>
    );
}
