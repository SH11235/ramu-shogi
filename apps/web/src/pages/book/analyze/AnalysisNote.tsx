import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import type { ReactNode } from "react";
import type { ReaderState } from "./reader";
import type { AnalysisSwitch } from "./useAnalysisSwitch";

export const NOTE_HEIGHT = 48;

function Note({ children }: { children: ReactNode }) {
    return (
        <div
            role="status"
            className="flex h-12 shrink-0 items-center gap-3 border-b border-border px-3 text-sm"
        >
            {children}
        </div>
    );
}

interface AnalysisNoteProps {
    analysis: AnalysisSwitch;
    exporting: boolean;
    trouble: ReaderState["trouble"];
}

/** 検討が始められないか止まった理由と、やり直すボタン。次の手の欄の見出しの下に出す。 */
export function AnalysisNote({ analysis, exporting, trouble }: AnalysisNoteProps) {
    if (exporting) return <Note>{t("bookPage.export.analysisPaused")}</Note>;
    if (trouble === null) return null;
    return (
        <Note>
            {t(
                trouble === "noEvaluator"
                    ? "bookPage.analyze.noEvaluator"
                    : "bookPage.analyze.failed",
            )}
            <Button className="px-3" onClick={analysis.start}>
                {t("bookPage.analyze.retry")}
            </Button>
        </Note>
    );
}
