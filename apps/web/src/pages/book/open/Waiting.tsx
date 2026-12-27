import type { BookProgress } from "@shogi/book-client";
import { cn } from "@shogi/design-system";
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

export interface Failure {
    text: string;
    /** 次の一手が無ければ省く。 */
    action?: { label: string; onSelect: () => void };
}

/** `stacked` は、盤に重ねるときの縦の並び。 */
export function FailureLine({ text, action, stacked = false }: Failure & { stacked?: boolean }) {
    return (
        <p
            role="alert"
            className={cn(
                "flex items-center gap-x-3 gap-y-2 text-sm",
                stacked ? "flex-col text-center" : "flex-wrap",
            )}
        >
            <span className="text-destructive">{text}</span>
            {action && (
                <Button variant="outline" size="sm" className="min-h-10" onClick={action.onSelect}>
                    {action.label}
                </Button>
            )}
        </p>
    );
}
