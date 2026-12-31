import { Fragment, type ReactElement } from "react";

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
    const nameClassName = "max-sm:min-w-0 max-sm:truncate";
    return (
        // 狭い幅では、足りない分を長い名前だけが省略記号で引き受ける。名前の列は、文字の幅まで均等に広がる。
        <span className="max-sm:grid max-sm:grid-cols-[auto_minmax(0,max-content)_auto_minmax(0,max-content)] max-sm:justify-start max-sm:gap-x-1 max-sm:whitespace-nowrap sm:wrap-anywhere">
            <span>☗</span>{" "}
            <span className={nameClassName} title={senteName}>
                <BreakableName name={senteName} />
            </span>{" "}
            <span>vs ☖</span>{" "}
            <span className={nameClassName} title={goteName}>
                <BreakableName name={goteName} />
            </span>
        </span>
    );
}
