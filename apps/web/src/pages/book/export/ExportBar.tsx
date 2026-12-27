import { useBookViewer } from "../viewer/context";
import { madeText } from "./command";
import { ExportResult } from "./ExportResult";
import { ExportRunning } from "./ExportRunning";
import { ExportStart } from "./ExportStart";
import type { BookExport } from "./useBookExport";

function ExportStep({ exporting }: { exporting: BookExport }) {
    const { phase } = exporting;
    if (phase.kind === "running") {
        return <ExportRunning percent={phase.percent} onCancel={exporting.cancel} />;
    }
    if (phase.kind === "done") return <ExportResult done={phase} exporting={exporting} />;
    return (
        <ExportStart
            failure={phase.kind === "failed" ? phase.failure : null}
            onStart={exporting.start}
        />
    );
}

/** 足した手の一覧のすぐ下で、それを入れた新しい定跡を作り、保存するか開く。 */
export function ExportBar({ exporting }: { exporting: BookExport }) {
    const { book } = useBookViewer();
    const { phase } = exporting;
    return (
        <div className="min-h-0 overflow-y-auto px-2 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] md:px-3 md:pb-3">
            {/* 中身は段ごとに替わる。読み上げる所は、替わる前から置いておく。 */}
            <p role="status" className="sr-only">
                {phase.kind === "done" && madeText(book)}
            </p>
            <ExportStep exporting={exporting} />
        </div>
    );
}
