import { cn } from "@shogi/design-system";
import type { ReactElement } from "react";

/**
 * 同じ枠で入れ替わる文を、見えないまま重ねて枠の高さを決める。親は grid で、見せる文は 1 行 1 列目に置く。
 * 重ねる文は疑似要素の文字にし、見せている文と二重に読み取られないようにする
 */
export function MessageSizers({
    messages,
    className,
}: {
    messages: string[];
    className?: string;
}): ReactElement[] {
    return messages.map((message) => (
        <span
            key={message}
            aria-hidden="true"
            data-text={message}
            className={cn(
                "invisible col-start-1 row-start-1 whitespace-pre-line before:content-[attr(data-text)]",
                className,
            )}
        />
    ));
}
