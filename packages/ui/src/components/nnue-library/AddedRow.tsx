import { cn } from "@shogi/design-system";
import type { ReactElement, ReactNode } from "react";
import { shortenName } from "./shortenName";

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
    // 狭い行の 2 行に入る長さ。
    const shortTitle = shortenName(title, 38, 20);
    return (
        <li
            data-nnue-row={rowKey}
            className="@container/row flex flex-col gap-1.5 border-b border-border py-2"
        >
            {/* 末尾だけが違う名前を見分けられるよう、狭い行では操作を下の段へ寄せて名前に横幅を使う。 */}
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1">
                <h3
                    title={title}
                    className={cn(
                        "col-span-2 line-clamp-2 break-all text-base font-medium leading-6 @min-[440px]/row:col-span-1",
                        muted ? "text-wafuu-sumi-light" : "text-wafuu-sumi",
                    )}
                >
                    {shortTitle === title ? (
                        title
                    ) : (
                        <>
                            <span aria-hidden className="@min-[440px]/row:hidden">
                                {shortTitle}
                            </span>
                            <span className="sr-only @min-[440px]/row:not-sr-only">{title}</span>
                        </>
                    )}
                </h3>
                <div className="col-start-2 row-start-2 flex items-center gap-1 @min-[440px]/row:row-span-2 @min-[440px]/row:row-start-1">
                    {children}
                </div>
                <div className="col-start-1 row-start-2 grid text-xs leading-4 text-wafuu-sumi-light">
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
            </div>
            {warning && <p className="text-xs text-wafuu-shu">{warning}</p>}
            {(speedLine || accountLine) && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    {speedLine && <div className="min-w-0 grow basis-72">{speedLine}</div>}
                    {accountLine && (
                        <div className="flex min-h-9 shrink-0 items-center text-xs text-wafuu-sumi-light @min-[440px]/row:ml-auto [@media(pointer:coarse)]:min-h-10">
                            {accountLine}
                        </div>
                    )}
                </div>
            )}
        </li>
    );
}
