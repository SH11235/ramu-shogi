import type { ReactElement, ReactNode } from "react";

/**
 * 押している間だけ文言が替わるボタンの中身。元の文言の幅を残し、替わった文言が短くても隣の操作を動かさない。
 * `children` が無い間は `label` を出す。替わる文言のほうが長くなり得るときは `alternatives` に渡し、先に幅を取る。
 */
export function SteadyLabel({
    label,
    alternatives = [],
    children,
}: {
    label: string;
    alternatives?: string[];
    children?: ReactNode;
}): ReactElement {
    if (!children && alternatives.length === 0) return <>{label}</>;
    return (
        <span className="grid justify-items-center">
            {children ? (
                <span aria-hidden="true" className="invisible col-start-1 row-start-1">
                    {label}
                </span>
            ) : null}
            {/* 文字として置くと、出していない文言が画面の文字の検索に当たる。 */}
            {alternatives.map((text) => (
                <span
                    key={text}
                    aria-hidden="true"
                    data-text={text}
                    className="invisible col-start-1 row-start-1 before:content-[attr(data-text)]"
                />
            ))}
            <span className="col-start-1 row-start-1">{children || label}</span>
        </span>
    );
}
