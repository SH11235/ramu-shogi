import type { StudyHighlightKind } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { type SimpleMessageId, t } from "@shogi/i18n";
import type { ReactElement } from "react";

export const STUDY_VERDICT_LABEL: Record<StudyHighlightKind, SimpleMessageId> = {
    blunder: "study.reviewList.blunderBadge",
    dubious: "study.reviewList.mistakeBadge",
};

const BADGE_CLASS: Record<StudyHighlightKind, string> = {
    blunder: "border-study-blunder-border bg-study-blunder-bg text-study-blunder",
    dubious: "border-study-dubious-border bg-study-dubious-bg text-study-dubious",
};

/** 盤の印と同じ、棋譜の慣用の記号。 */
const STUDY_VERDICT_SYMBOL: Record<StudyHighlightKind, string> = {
    blunder: "??",
    dubious: "?",
};

/** 盤の印と同じ形の、小さな丸い印。意味は添える文字か、押すボタンの名前で伝える。 */
export function StudyVerdictSymbol({ kind }: { kind: StudyHighlightKind }): ReactElement {
    return (
        <span
            aria-hidden="true"
            className={cn(
                "flex size-4 shrink-0 items-center justify-center rounded-full text-xs font-bold leading-none tracking-tighter text-card",
                kind === "blunder" ? "bg-study-blunder" : "bg-study-dubious",
            )}
        >
            {STUDY_VERDICT_SYMBOL[kind]}
        </span>
    );
}

/** 悪手・疑問手の札。 */
export function StudyVerdictBadge({
    kind,
    className,
}: {
    kind: StudyHighlightKind;
    className?: string;
}): ReactElement {
    return (
        <span
            className={cn(
                "shrink-0 rounded border px-1 text-xs font-medium",
                BADGE_CLASS[kind],
                className,
            )}
        >
            {t(STUDY_VERDICT_LABEL[kind])}
        </span>
    );
}
