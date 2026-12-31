import { cn } from "@shogi/design-system";
import type { ReactElement, ReactNode } from "react";

/**
 * 候補の文言を同じ場所に重ね、`shown` の文言だけを見せる。いちばん大きい文言の大きさを確保するので、
 * 文言が入れ替わっても折り返しの段数や幅が変わらず、まわりのボタンが動かない。
 */
export function StableText<K extends string>({
    options,
    shown,
    className,
}: {
    options: Record<K, ReactNode>;
    shown: NoInfer<K>;
    className?: string;
}): ReactElement {
    return (
        <span className={cn("grid", className)}>
            {(Object.keys(options) as K[])
                // 見せる文言と同じ文言は、重ねても大きさが変わらないので出さない。
                .filter((key) => key === shown || options[key] !== options[shown])
                .map((key) => (
                    <span
                        key={key}
                        aria-hidden={key !== shown}
                        className={cn("col-start-1 row-start-1", key !== shown && "invisible")}
                    >
                        {options[key]}
                    </span>
                ))}
        </span>
    );
}
