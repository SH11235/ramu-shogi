import { t } from "@shogi/i18n";
import { FitText } from "@shogi/ui/components/book/BookText";
import { Button } from "@shogi/ui/primitives/button";
import { Spinner } from "@shogi/ui/primitives/spinner";
import type { MoveTable } from "../moves/useMoveTable";
import { useSlow } from "../moves/useShownPosition";
import { useBookViewer } from "../viewer/context";
import type { AnalysisSwitch } from "./useAnalysisSwitch";

export const STATUS_HEIGHT = 40;

/** 検討の始まりと、移った局面の読みを待っている間だけ出す。 */
export function ReadingWait({ reading, ready }: { reading: boolean; ready: boolean }) {
    const slow = useSlow(!reading);
    if (reading || !slow) return null;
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
}

/** 表と木の下に出す、読みの深さ。止めた後は、並べている読みを隠せる。 */
export function AnalysisStatus({ table: { reading }, analysis }: AnalysisStatusProps) {
    const { state, actions } = useBookViewer();
    const depth = reading && { n: reading.depth };
    return (
        <div className="flex h-10 items-center justify-between gap-2 px-3 text-xs text-wafuu-sumi-light">
            <span className="min-w-0 truncate">
                {state.writable
                    ? depth &&
                      (analysis.reading
                          ? t("bookPage.analyze.depth", depth)
                          : t("bookPage.analyze.stopped", depth))
                    : t("bookPage.analyze.readOnly")}
            </span>
            {depth && !analysis.reading && (
                <Button
                    variant="ghost"
                    className="shrink-0 px-2 text-xs"
                    onClick={() => actions.setPanel("moves")}
                >
                    {t("bookPage.analyze.hide")}
                </Button>
            )}
        </div>
    );
}
