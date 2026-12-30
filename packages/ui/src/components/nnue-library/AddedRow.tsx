import { cn } from "@shogi/design-system";
import type { ReactElement, ReactNode } from "react";

/**
 * 追加した AI の 1 行。処理中の知らせは詳細と同じ場所に重ね、アカウントへの保存の段は、押せる・途中・保存済みの
 * どれでも同じ高さにするので、保存や計測をしても行の高さが変わらない。
 */
export function AddedRow({
    rowKey,
    title,
    details,
    warning,
    busyLabel,
    speedLine,
    accountLine,
    muted = false,
    children,
}: {
    /** 削除した後に、次の行を探すための鍵 */
    rowKey: string;
    title: string;
    details: Array<string | null>;
    speedLine?: ReactNode;
    /** アカウントに保存する・この端末で使う操作と、その状態 */
    accountLine?: ReactNode;
    warning: string | null;
    busyLabel: string | null;
    muted?: boolean;
    children: ReactNode;
}): ReactElement {
    return (
        <li data-nnue-row={rowKey} className="flex flex-col gap-1.5 border-b border-border py-2">
            <div className="flex items-center gap-2">
                <h3
                    title={title}
                    className={cn(
                        "min-w-0 flex-1 truncate text-base font-medium leading-6",
                        muted ? "text-wafuu-sumi-light" : "text-wafuu-sumi",
                    )}
                >
                    {title}
                </h3>
                <div className="flex shrink-0 items-center gap-1">{children}</div>
            </div>
            <div className="grid text-xs leading-4 text-wafuu-sumi-light">
                <p
                    className={cn(
                        "col-start-1 row-start-1 flex flex-wrap gap-x-3",
                        busyLabel && "invisible",
                    )}
                >
                    {details.filter(Boolean).map((detail) => (
                        <span key={detail}>{detail}</span>
                    ))}
                </p>
                <p aria-live="polite" className="col-start-1 row-start-1">
                    {busyLabel}
                </p>
            </div>
            {warning && <p className="text-xs text-wafuu-shu">{warning}</p>}
            {(speedLine || accountLine) && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    {speedLine && <div className="min-w-0 grow basis-72">{speedLine}</div>}
                    {accountLine && (
                        <div className="flex min-h-9 shrink-0 items-center text-xs text-wafuu-sumi-light [@media(pointer:coarse)]:min-h-10">
                            {accountLine}
                        </div>
                    )}
                </div>
            )}
        </li>
    );
}
