import { Fragment, type ReactElement, useLayoutEffect, useRef } from "react";

/**
 * 省略記号つきで `available` に収まる最も長い表示の幅。省略は文字単位なので、欄の幅のままだと
 * 省略記号の後ろに最大 1 文字ぶんの空きが残る。
 */
export function truncatedNameWidth(
    name: string,
    available: number,
    measure: (text: string) => number,
): number {
    const characters = Array.from(name);
    for (let length = characters.length - 1; length > 0; length -= 1) {
        // 端数を切り上げないと、丸めの差でさらに 1 文字省かれる。
        const width = Math.ceil(measure(`${characters.slice(0, length).join("")}…`));
        if (width <= available) return width;
    }
    return available;
}

/** 省略された名前の欄を、見えている文字の幅まで縮める。 */
function useTightTruncation(name: string) {
    const rowRef = useRef<HTMLSpanElement>(null);
    const nameRef = useRef<HTMLSpanElement>(null);

    useLayoutEffect(() => {
        const row = rowRef.current;
        const element = nameRef.current;
        if (!row || !element) return;

        const fit = () => {
            element.style.removeProperty("width");
            element.style.removeProperty("flex");
            if (element.scrollWidth <= element.clientWidth) return;
            const context = document.createElement("canvas").getContext("2d");
            if (!context) return;
            const { fontStyle, fontWeight, fontSize, fontFamily } = getComputedStyle(element);
            context.font = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`;
            const width = truncatedNameWidth(
                name,
                element.getBoundingClientRect().width,
                (text) => context.measureText(text).width,
            );
            element.style.width = `${width}px`;
            element.style.flex = "none";
        };
        fit();
        if (typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(fit);
        observer.observe(row);
        return () => observer.disconnect();
    }, [name]);

    return { rowRef, nameRef };
}

/** 「_」の直後を折り返し位置にして、長いエンジン名を区切りで折る。 */
function BreakableName({ name }: { name: string }): ReactElement {
    const parts = name.split("_");
    const offsets = parts.map((_, index) =>
        parts.slice(0, index).reduce((sum, part) => sum + part.length + 1, 0),
    );
    return (
        <>
            {parts.map((part, index) => (
                <Fragment key={offsets[index]}>
                    {index > 0 && (
                        <>
                            _<wbr />
                        </>
                    )}
                    {part}
                </Fragment>
            ))}
        </>
    );
}

export function RshogiMatchup({
    senteName,
    goteName,
}: {
    senteName: string;
    goteName: string;
}): ReactElement {
    const { rowRef, nameRef } = useTightTruncation(senteName);
    const nameClassName = "max-sm:max-w-2/3 max-sm:min-w-0 max-sm:truncate";
    return (
        <span
            ref={rowRef}
            className="max-sm:flex max-sm:gap-1 max-sm:whitespace-nowrap sm:wrap-anywhere"
        >
            ☗{" "}
            <span ref={nameRef} className={nameClassName}>
                <BreakableName name={senteName} />
            </span>{" "}
            vs ☖{" "}
            <span className={nameClassName}>
                <BreakableName name={goteName} />
            </span>
        </span>
    );
}
