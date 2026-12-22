import type { Player, StudyHighlightKind } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { RetryIcon } from "./StudyIcons";
import { STUDY_VERDICT_LABEL, StudyVerdictSymbol } from "./StudyVerdictBadge";
import type { StudyVerdictCounts as Counts } from "./studyMoveVerdict";

const SIDES = [
    { side: "sente", mark: "☗", label: "common.senteLabel" },
    { side: "gote", mark: "☖", label: "common.goteLabel" },
] as const;
const KINDS: readonly StudyHighlightKind[] = ["dubious", "blunder"];

/** 先手・後手ごとの疑問手・悪手の件数。押すと、いまの局面より先のその手へ移る。 */
export function StudyVerdictCounts({
    counts,
    onSelect,
    layout,
    onRetry,
    retrying = false,
    retryButtonId,
}: {
    counts: Counts;
    onSelect: (side: Player, kind: StudyHighlightKind) => void;
    /**
     * touch はスマートフォン（押せる高さを取り、先手と後手を左右に等分する）。symbols は狭い PC の欄
     * （判定の名前の代わりに、盤と同じ印を出す）。
     */
    layout: "touch" | "names" | "symbols";
    /** 悪手・疑問手を盤で解き直す。解ける手が無ければ渡さない。 */
    onRetry?: () => void;
    retrying?: boolean;
    retryButtonId?: string;
}): ReactElement {
    const touch = layout === "touch";
    const counters = (
        <fieldset
            className={cn(
                "m-0 min-w-0 border-0 p-0 text-xs",
                touch
                    ? "sticky top-0 z-10 grid grid-cols-2 bg-card ps-1"
                    : cn("flex shrink-0 items-center", layout === "names" ? "gap-3" : "gap-1.5"),
            )}
        >
            <legend className="sr-only">{t("study.verdictCounts.legend")}</legend>
            {SIDES.map(({ side, mark, label }) => (
                <span key={side} className="flex min-w-0 items-center">
                    <span aria-hidden="true" className="px-0.5 text-wafuu-sumi">
                        {mark}
                    </span>
                    {KINDS.map((kind) => {
                        const count = counts[side][kind];
                        return (
                            <button
                                key={kind}
                                type="button"
                                disabled={count === 0}
                                aria-label={t("study.verdictCounts.jumpButton", {
                                    side: t(label),
                                    kind: t(STUDY_VERDICT_LABEL[kind]),
                                    count,
                                })}
                                onClick={() => onSelect(side, kind)}
                                className={cn(
                                    "flex items-center gap-1 whitespace-nowrap rounded-md px-1 text-wafuu-sumi-light transition-colors enabled:hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
                                    touch ? "h-10" : "h-7",
                                )}
                            >
                                {layout === "symbols" ? (
                                    <StudyVerdictSymbol kind={kind} />
                                ) : (
                                    t(STUDY_VERDICT_LABEL[kind])
                                )}
                                <span
                                    className={cn(
                                        "font-mono text-sm font-semibold tabular-nums",
                                        count > 0 &&
                                            (kind === "blunder"
                                                ? "text-study-blunder"
                                                : "text-study-dubious"),
                                    )}
                                >
                                    {count}
                                </span>
                            </button>
                        );
                    })}
                </span>
            ))}
        </fieldset>
    );
    if (!onRetry) return counters;
    const retryLabel = t("study.retry.heading");
    return (
        <>
            {counters}
            <button
                id={retryButtonId}
                type="button"
                data-usage-action="study.retry_mistakes"
                aria-label={retryLabel}
                title={retryLabel}
                disabled={retrying}
                onClick={onRetry}
                className={cn(
                    "flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-xs text-wafuu-sumi transition-colors enabled:hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                    touch ? "h-10 w-full border border-border" : "h-7 border border-border px-2",
                )}
            >
                <RetryIcon className="size-4 shrink-0" />
                {touch
                    ? retryLabel
                    : layout === "names" && <span>{t("study.retry.startButton")}</span>}
            </button>
        </>
    );
}
