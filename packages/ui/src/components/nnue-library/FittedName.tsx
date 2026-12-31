import { type ReactElement, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { shortenNameToFit } from "./shortenName";

/**
 * 2 行に入る分だけ見せる、利用者の付けた名前（入らなければ中ほどを省く）。`format` で名前を文に入れる。
 * 入る字数は、字の種類（全角・半角）と行の幅で変わるので、同じ幅の見えない見本に流し込んで決める。
 */
export function FittedName({
    name,
    format = (shown) => shown,
}: {
    name: string;
    format?: (name: string) => string;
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
    return (
        <span className="relative block break-all">
            <span aria-hidden={isShortened || undefined} className="line-clamp-2">
                {format(shown)}
            </span>
            {isShortened && <span className="sr-only">{format(name)}</span>}
            <span
                ref={sampleRef}
                aria-hidden
                className="invisible absolute inset-x-0 top-0 line-clamp-2"
            />
        </span>
    );
}
