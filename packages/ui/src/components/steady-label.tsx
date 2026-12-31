import type { ReactElement, ReactNode } from "react";

/**
 * 押している間だけ文言が替わるボタンの中身。元の文言の幅を残し、替わった文言が短くても隣の操作を動かさない。
 * `children` が無い間は `label` を出す。
 */
export function SteadyLabel({
    label,
    children,
}: {
    label: string;
    children?: ReactNode;
}): ReactElement {
    if (!children) return <>{label}</>;
    return (
        <span className="grid justify-items-center">
            <span aria-hidden="true" className="invisible col-start-1 row-start-1">
                {label}
            </span>
            <span className="col-start-1 row-start-1">{children}</span>
        </span>
    );
}
