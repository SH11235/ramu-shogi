import { t } from "@shogi/i18n";
import { FitText } from "@shogi/ui/components/book/BookText";
import { Button } from "@shogi/ui/primitives/button";
import { Spinner } from "@shogi/ui/primitives/spinner";
import type { MoveTable } from "../moves/useMoveTable";
import { useSlow } from "../moves/useShownPosition";
import { useBookViewer } from "../viewer/context";
import type { AnalysisSwitch } from "./useAnalysisSwitch";

/** 検討の始まりと、移った局面の読みを待っている間だけ出す。 */
function ReadingWait({ ready }: { ready: boolean }) {
    const slow = useSlow(true);
    if (!slow) return null;
    return (
        <span role="status" className="flex min-w-0 items-center gap-1">
            <Spinner size="sm" />
            <FitText align="start">
                {t(ready ? "bookPage.analyze.searching" : "bookPage.analyze.preparing")}
            </FitText>
        </span>
    );
}

interface AnalysisStatusProps {
    table: MoveTable;
    analysis: AnalysisSwitch;
    /** 検討のエンジンの準備ができた。 */
    ready: boolean;
}

/** 並べている読みの深さ。止めた後は、読みを隠せる。 */
export function AnalysisStatus({ table: { reading }, analysis, ready }: AnalysisStatusProps) {
    const { actions } = useBookViewer();
    if (!reading) return analysis.reading && <ReadingWait ready={ready} />;
    return (
        <span className="flex min-w-0 items-center gap-1">
            <FitText>{t("bookPage.analyze.depth", { n: reading.depth })}</FitText>
            {!analysis.reading && (
                <Button
                    variant="ghost"
                    className="relative -me-2 h-7 shrink-0 px-2 text-xs after:absolute after:inset-x-0 after:-inset-y-1.5"
                    onClick={() => actions.setPanel("moves")}
                >
                    {t("bookPage.analyze.hide")}
                </Button>
            )}
        </span>
    );
}
