import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import { ExportFrame } from "./ExportFrame";
import { ProgressLine } from "./ProgressLine";
import { UnscoredNote } from "./UnscoredNote";

export function ExportRunning({ percent, onCancel }: { percent: number; onCancel: () => void }) {
    const text = t("bookPage.export.running", { n: percent });
    return (
        <ExportFrame
            text={
                <>
                    <span>{text}</span>
                    <UnscoredNote />
                </>
            }
        >
            <span className="min-w-0 flex-1">
                <ProgressLine percent={percent} label={text} />
            </span>
            {/* 始めるボタンの真下に置くと、二度押しで止まってしまう。 */}
            <Button variant="outline" onClick={onCancel}>
                {t("bookPage.export.cancel")}
            </Button>
        </ExportFrame>
    );
}
