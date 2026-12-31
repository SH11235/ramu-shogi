import { cn } from "@shogi/design-system";
import type { ReactElement } from "react";

/** まだ届いていない値の場所に置く空の枠。値が入っても行の高さは変わらない。幅は `className` で決める。 */
export function ValuePlaceholder({ className }: { className?: string }): ReactElement {
    return (
        <span
            aria-hidden="true"
            className={cn(
                "inline-block h-[1em] animate-pulse rounded bg-muted align-[-0.125em] motion-reduce:animate-none",
                className,
            )}
        />
    );
}
