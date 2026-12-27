import { t } from "@shogi/i18n";
import { FitText } from "@shogi/ui/components/book/BookText";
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
}

/** 並べている読みの深さと、読んでいる間だけの走るラム。止めた後は、読みを隠せる。 */
export function AnalysisStatus({ table: { reading }, analysis, ready }: AnalysisStatusProps) {
    const { actions } = useBookViewer();
    return (
        <span className="flex min-w-0 items-center gap-1.5">
            {analysis.reading && (
                <>
                    <span className="flex max-[359px]:hidden">
                        <RamRunningIcon />
                    </span>
                    <span className="hidden max-[359px]:flex">
                        <RamRunningIcon dotSize={1} />
                    </span>
                </>
            )}
            {reading ? (
                <FitText>{t("bookPage.analyze.depth", { n: reading.depth })}</FitText>
            ) : (
                <span role="status" className="min-w-0">
                    <FitText>
                        {analysis.reading &&
                            t(ready ? "bookPage.analyze.searching" : "bookPage.analyze.preparing")}
                    </FitText>
                </span>
            )}
            {!analysis.reading && (
                <Button
                    variant="outline"
                    className="relative h-7 shrink-0 px-2 text-xs after:absolute after:inset-x-0 after:-inset-y-1.5"
                    onClick={() => actions.setPanel("moves")}
                >
                    {t("bookPage.analyze.hide")}
                </Button>
            )}
        </span>
    );
}
