import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { FitText } from "@shogi/ui/components/book/BookText";
import { Spinner } from "@shogi/ui/primitives/spinner";
import type { MoveTable } from "../moves/useMoveTable";
import { useSlow } from "../moves/useShownPosition";
import { TEXT_LINK_CLASS } from "../textLink";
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
                <button
                    type="button"
                    className={cn(
                        "relative ms-1 h-7 shrink-0 text-xs after:absolute after:-inset-x-2 after:-inset-y-1.5",
                        TEXT_LINK_CLASS,
                    )}
                    onClick={() => actions.setPanel("moves")}
                >
                    {t("bookPage.analyze.hide")}
                </button>
            )}
        </span>
    );
}
