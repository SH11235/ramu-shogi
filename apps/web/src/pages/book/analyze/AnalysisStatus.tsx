import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { RamRunningIcon } from "@shogi/ui/components/ram-running-icon";
import { Button } from "@shogi/ui/primitives/button";
import type { MoveTable } from "../moves/useMoveTable";
import { useBookViewer } from "../viewer/context";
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
    return (
        <span className={cn("flex min-w-0 items-center", slim ? "gap-1" : "gap-1.5")}>
            {analysis.reading && (
                <>
                    <span className={cn("flex", slim ? "hidden" : "max-[359px]:hidden")}>
                        <RamRunningIcon />
                    </span>
                    <span className={cn("hidden", slim ? "flex" : "max-[359px]:flex")}>
                        <RamRunningIcon dotSize={1} />
                    </span>
                </>
            )}
            {reading ? (
                <span>{t("bookPage.analyze.depth", { n: reading.depth })}</span>
            ) : (
                <span role="status" className="min-w-0 truncate">
                    {analysis.reading &&
                        t(ready ? "bookPage.analyze.searching" : "bookPage.analyze.preparing")}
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
