import type { ReactElement, ReactNode } from "react";

/**
 * 観戦の画面で、開こうとした棋譜が無いときの表示。選手の詳細の「見つかりません」と同じ帯の形で、
 * 何が無いかと次の行き先 (`action`) を並べる。
 */
export function RshogiNotFound({
    title,
    description,
    action,
}: {
    title: string;
    description?: ReactNode;
    /** 次の行き先 (観戦の一覧へのリンクなど)。 */
    action?: ReactNode;
}): ReactElement {
    return (
        <div
            role="alert"
            className="flex flex-col items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
            <h2 className="font-semibold">{title}</h2>
            {description && <p className="break-all">{description}</p>}
            {action}
        </div>
    );
}
