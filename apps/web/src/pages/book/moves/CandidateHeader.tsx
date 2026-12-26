import { t } from "@shogi/i18n";
import { BookCandidateHeader } from "@shogi/ui/components/book/BookCandidate";
import { withTurnMark } from "@shogi/ui/notation/moveDisplay";
import { Button } from "@shogi/ui/primitives/button";
import { Spinner } from "@shogi/ui/primitives/spinner";
import { pickBookFile } from "../open/pickFile";
import { SAMPLE_ID, sampleUrl } from "../sample";
import { useBookViewer, type ViewerPosition } from "../viewer/context";
import { candidateLabels } from "./labels";
import { useSlow } from "./useShownPosition";

const NEAR_BEST = 30;

export const candidateCounts = ({ moves }: ViewerPosition) => ({
    count: moves.length,
    within30: moves.filter(({ loss }) => loss !== null && loss <= NEAR_BEST).length,
});

export function CandidateHeader({ at }: { at: ViewerPosition }) {
    const { loading, layout } = useBookViewer();
    const slow = useSlow(loading);
    return (
        <div className="relative shrink-0">
            <BookCandidateHeader
                title={withTurnMark(at.position.turn, t("bookPage.viewer.ply", { n: at.ply + 1 }))}
                {...candidateCounts(at)}
                compact={layout.kind === "phone"}
                labels={candidateLabels()}
            />
            {slow && (
                <span className="absolute inset-y-0 right-14 flex items-center">
                    <Spinner size="sm" className="text-wafuu-sumi-light" />
                </span>
            )}
        </div>
    );
}

/** 開いた後に定跡を読めなくなったとき。盤と手順は残っている。 */
export function UnreadableBook() {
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
        <div role="alert" className="flex items-center gap-x-3 px-2 py-1 text-sm text-destructive">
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
