import { t } from "@shogi/i18n";
import { ExportResult } from "./ExportResult";
import { ExportRunning } from "./ExportRunning";
import { ExportStart } from "./ExportStart";
import type { BookExport } from "./useBookExport";

function ExportStep({ exporting }: { exporting: BookExport }) {
    const { phase } = exporting;
    if (phase.kind === "running")
        return <ExportRunning phase={phase} onCancel={exporting.cancel} />;
    if (phase.kind === "done") return <ExportResult done={phase} exporting={exporting} />;
    return (
        <ExportStart
            failure={phase.kind === "failed" ? phase.failure : null}
            onStart={exporting.start}
        />
    );
}

/** 足した手を合流し、評価値を伝え直した新しい定跡を作る欄。 */
export function ExportPanel({ exporting }: { exporting: BookExport }) {
    return (
        <>
            {/* 中身は段ごとに替わる。読み上げる所は、替わる前から置いておく。 */}
            <p role="status" className="sr-only">
                {exporting.phase.kind === "done" && t("bookPage.export.made")}
            </p>
            <ExportStep exporting={exporting} />
        </>
    );
}
