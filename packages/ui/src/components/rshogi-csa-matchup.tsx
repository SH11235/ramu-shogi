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
    const nameClassName = "max-sm:max-w-2/3 max-sm:min-w-0 max-sm:truncate";
    return (
        <span className="max-sm:flex max-sm:gap-1 max-sm:whitespace-nowrap sm:wrap-anywhere">
            ☗{" "}
            <span className={nameClassName}>
                <BreakableName name={senteName} />
            </span>{" "}
            vs ☖{" "}
            <span className={nameClassName}>
                <BreakableName name={goteName} />
            </span>
        </span>
    );
}
