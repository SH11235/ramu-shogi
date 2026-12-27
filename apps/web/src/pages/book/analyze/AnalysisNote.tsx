import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import { type ReactNode, useState } from "react";
import { EvaluatorDialog } from "./EvaluatorDialog";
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
    const [choosing, setChoosing] = useState(false);
    if (exporting) return <Note>{t("bookPage.export.analysisPaused")}</Note>;
    if (trouble === "failed") {
        return (
            <Note>
                {t("bookPage.analyze.failed")}
                <Button className="px-3" onClick={analysis.start}>
                    {t("bookPage.analyze.retry")}
                </Button>
            </Note>
        );
    }
    if (trouble === null) return null;
    return (
        <Note>
            {t("bookPage.analyze.noEvaluator")}
            <Button
                className="px-3"
                onClick={({ currentTarget }) => {
                    // 閉じるころには、このボタンが無い。フォーカスの戻る先を見出しにする。
                    currentTarget.closest("section")?.querySelector("h2")?.focus();
                    setChoosing(true);
                }}
            >
                {t("bookPage.analyze.chooseEvaluator")}
            </Button>
            {choosing && (
                <EvaluatorDialog
                    onClose={() => {
                        setChoosing(false);
                        analysis.start();
                    }}
                />
            )}
        </Note>
    );
}
