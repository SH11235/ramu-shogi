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
        const width = measure(`${characters.slice(0, length).join("")}…`);
        // 端数を切り上げないと、丸めの差でさらに 1 文字省かれる。
        if (width <= available) return Math.min(Math.ceil(width), available);
    }
    return available;
}

/** 省略された先手名の欄を、見えている文字の幅まで縮める。 */
function useTightSenteName(senteName: string) {
    const rowRef = useRef<HTMLSpanElement>(null);
    const nameRef = useRef<HTMLSpanElement>(null);

    // 欄の幅は後手名の長さでも変わるので、依存を絞らず描画のたびに測り直す。
    useLayoutEffect(() => {
        const row = rowRef.current;
        const element = nameRef.current;
        if (!row || !element) return;

        const fit = () => {
            element.style.removeProperty("width");
            if (element.scrollWidth <= element.clientWidth) return;
            const context = document.createElement("canvas").getContext("2d");
            if (!context) return;
            const { fontStyle, fontWeight, fontSize, fontFamily } = getComputedStyle(element);
            context.font = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`;
            const width = truncatedNameWidth(
                senteName,
                element.getBoundingClientRect().width,
                (text) => context.measureText(text).width,
            );
            element.style.width = `${width}px`;
        };
        fit();
        if (typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(fit);
        observer.observe(row);
        return () => observer.disconnect();
    });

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
                            _{/* nowrap の中でも wbr では折れるので、1 行に収める幅では外す。 */}
                            <wbr className="max-sm:hidden" />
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
    const { rowRef, nameRef } = useTightSenteName(senteName);
    const nameClassName = "max-sm:min-w-0 max-sm:truncate";
    return (
        // 狭い幅では、足りない分を長い名前だけが省略記号で引き受ける。名前の列は、文字の幅まで均等に広がる。
        <span
            ref={rowRef}
            className="max-sm:grid max-sm:grid-cols-[auto_minmax(0,max-content)_auto_minmax(0,max-content)] max-sm:justify-start max-sm:gap-x-1 max-sm:whitespace-nowrap sm:whitespace-normal sm:wrap-anywhere"
        >
            <span>☗</span>{" "}
            <span ref={nameRef} className={nameClassName} title={senteName}>
                <BreakableName name={senteName} />
            </span>{" "}
            <span>vs ☖</span>{" "}
            <span className={nameClassName} title={goteName}>
                <BreakableName name={goteName} />
            </span>
        </span>
    );
}
