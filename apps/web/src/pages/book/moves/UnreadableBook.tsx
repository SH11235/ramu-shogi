import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import { pickBookFile } from "../open/pickFile";
import { SAMPLE_ID, sampleUrl } from "../sample";
import { useBookViewer } from "../viewer/context";

/** 開いた後に定跡を読めなくなったとき。盤と手順は残っている。探し直しても直らないので、開き直させる。 */
export function UnreadableBook({ className }: { className?: string }) {
    const { book, failure, actions } = useBookViewer();
    const sample = book.id === SAMPLE_ID;
    // 並びの崩れは、同じファイルを選び直しても直らない。
    const unsorted = failure === "unsorted";
    async function reopen() {
        if (sample) {
            return actions.openBook({ kind: "sample", url: sampleUrl() }, { keepView: true });
        }
        const picked = await pickBookFile();
        if (!picked) return;
        if (unsorted) return actions.openBook({ kind: "file", ...picked });
        await actions.openBook({ kind: "recent", id: book.id, ...picked }, { keepView: true });
    }
    return (
        <div
            role="alert"
            className={cn("flex items-center gap-x-3 py-1 text-sm text-destructive", className)}
        >
            <span className="min-w-0">
                {t(unsorted ? "bookPage.open.failure.unsorted" : "bookPage.moves.unreadable")}
            </span>
            <Button variant="outline" className="shrink-0" onClick={() => void reopen()}>
                {t(
                    unsorted
                        ? "bookPage.open.chooseOther"
                        : sample
                          ? "bookPage.open.retry"
                          : "bookPage.open.chooseAgain",
                )}
            </Button>
        </div>
    );
}
