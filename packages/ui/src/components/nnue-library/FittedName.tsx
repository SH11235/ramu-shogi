import { cn } from "@shogi/design-system";
import { type ReactElement, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { shortenNameToFit } from "./shortenName";

/**
 * 決めた行数 (`lines`) に入る分だけ見せる長い名前（入らなければ中ほどを省く）。`format` で名前を文に入れる。
 * 語の切れ目に関わらず折り返す。語で折り返すときは `className` に渡す。
 * 入る字数は、字の種類（全角・半角）と行の幅で変わるので、同じ幅の見えない見本に流し込んで決める。
 */
export function FittedName({
    name,
    format = (shown) => shown,
    lines = 2,
    className,
}: {
    name: string;
    format?: (name: string) => string;
    lines?: 1 | 2;
    className?: string;
}): ReactElement {
    const sampleRef = useRef<HTMLSpanElement>(null);
    const [shown, setShown] = useState(name);
    const fit = useEffectEvent((sample: HTMLElement, full: string) => {
        // 隠れている間は幅が無い。見えるようになると ResizeObserver が呼ぶ。
        if (sample.clientWidth === 0) return;
        const fits = (candidate: string) => {
            sample.textContent = format(candidate);
            // 行の高さの端数で、丸ごと入っていても 1px 大きく出ることがある。
            return sample.scrollHeight <= sample.clientHeight + 1;
        };
        setShown(shortenNameToFit(full, fits));
        sample.textContent = "";
    });
    useLayoutEffect(() => {
        const sample = sampleRef.current;
        if (!sample) return;
        const refit = () => fit(sample, name);
        refit();
        const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(refit);
        observer?.observe(sample);
        // Web フォントが後から届くと、行の幅は同じまま字の幅が変わる
        const fonts: FontFaceSet | undefined = document.fonts;
        fonts?.addEventListener("loadingdone", refit);
        return () => {
            observer?.disconnect();
            fonts?.removeEventListener("loadingdone", refit);
        };
    }, [name]);

    const isShortened = shown !== name;
    const clampClass = lines === 1 ? "line-clamp-1" : "line-clamp-2";
    return (
        <span className={cn("relative block", className ?? "break-all")}>
            <span aria-hidden={isShortened || undefined} className={clampClass}>
                {format(shown)}
            </span>
            {isShortened && <span className="sr-only">{format(name)}</span>}
            <span
                ref={sampleRef}
                aria-hidden
                className={cn("invisible absolute inset-x-0 top-0", clampClass)}
            />
        </span>
    );
}
