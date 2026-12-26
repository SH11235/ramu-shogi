import type { BookProgress } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { Progress } from "@shogi/ui/components/progress";
import { Button } from "@shogi/ui/primitives/button";

/** 押した行や札の下端に重ねる細い進み。出し入れで並びを動かさない。 */
export function Waiting({ progress }: { progress: BookProgress | null }) {
    const known = progress !== null && progress.total > 0;
    const percent = known ? Math.floor((100 * progress.done) / progress.total) : undefined;
    return (
        <Progress
            value={percent}
            aria-label={t("common.loadingMessage")}
            className="absolute inset-x-0 bottom-0 h-1"
            indicatorClassName="motion-reduce:animate-none"
        />
    );
}

interface FailureLineProps {
    text: string;
    action?: { label: string; onSelect: () => void };
}

export function FailureLine({ text, action }: FailureLineProps) {
    return (
        <p
            role="alert"
            className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-destructive"
        >
            {text}
            {action && (
                <Button variant="outline" size="sm" className="min-h-10" onClick={action.onSelect}>
                    {action.label}
                </Button>
            )}
        </p>
    );
}
