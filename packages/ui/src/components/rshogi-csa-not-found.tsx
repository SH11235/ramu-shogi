import type { ReactElement, ReactNode } from "react";

export function RshogiNotFound({
    title,
    description,
    action,
}: {
    title: string;
    description?: ReactNode;
    action?: ReactNode;
}): ReactElement {
    // エラー色は枠と背景だけに使う。淡い赤の背景に赤い文字では読みにくい。
    return (
        <div
            role="alert"
            className="flex flex-col items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-foreground"
        >
            <h1 className="font-semibold">{title}</h1>
            {description && <p className="break-all">{description}</p>}
            {action}
        </div>
    );
}
