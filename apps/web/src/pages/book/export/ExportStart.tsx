import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import { useBookViewer } from "../viewer/context";
import { ExportElsewhere } from "./ExportElsewhere";
import { ExportFrame } from "./ExportFrame";
import { ExportTrouble } from "./ExportTrouble";
import { type ExportFailure, failureView } from "./failure";
import { useEstimate } from "./useEstimate";

interface ExportStartProps {
    /** 書き出しが失敗した理由。 */
    failure: ExportFailure | null;
    onStart: () => void;
}

/** 書き出しを始める前と、失敗した後。書き出すものが無ければ出さない。 */
export function ExportStart({ failure, onStart }: ExportStartProps) {
    const { book, state } = useBookViewer();
    const { groups, moves } = state.additions;
    const estimated = useEstimate(book, groups);
    // 足した手が無くても、先の手の評価値を手前の手に反映した定跡は作れる。
    const spreads = moves === 0 && state.propagated === false;
    if (moves === 0 && !spreads) return null;

    const problems = [failure, estimated?.failure ?? null].filter((found) => found !== null);
    // もう一度始めても、できないと分かっていることがある。
    const lasting = problems.find((found) => failureView(found).recovery !== "again");
    const problem = lasting ?? problems[0] ?? null;
    const recovery = problem && failureView(problem).recovery;
    if (problem && recovery === "elsewhere") {
        // 端末のメモリは、ほかのものを閉じれば足りることがある。
        const retry = problem.code === "tooLittleMemory" ? onStart : null;
        return <ExportElsewhere failure={problem} onRetry={retry} />;
    }
    if (problem && recovery !== "again") return <ExportTrouble failure={problem} />;

    const note = (
        <>
            <span>{t(spreads ? "bookPage.export.notSpread" : "bookPage.export.originalKept")}</span>
            {state.unscored && (
                <span className="basis-full">{t("bookPage.export.unscoredNote")}</span>
            )}
        </>
    );
    return (
        <ExportFrame alert={problem !== null} text={problem ? t(failureView(problem).text) : note}>
            <Button
                // 足した手が無いときは、検討するほうを勧める。
                variant={spreads ? "outline" : "default"}
                className="max-md:flex-1"
                data-usage-action="book.export"
                onClick={onStart}
            >
                {t(
                    problem
                        ? "bookPage.export.again"
                        : spreads
                          ? "bookPage.export.startSpread"
                          : "bookPage.export.start",
                )}
            </Button>
        </ExportFrame>
    );
}
