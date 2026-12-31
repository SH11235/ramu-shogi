import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";
import { CloseIconButton } from "../close-icon-button";

export interface StatusText {
    text: string;
    /** 幅が足りないときに代わりに見せる、中の名前を縮めた文。読み上げと title には `text` を使う */
    shortText?: string;
}

function StatusLine({ text, shortText }: StatusText): ReactElement {
    if (!shortText) return <>{text}</>;
    return (
        <>
            <span aria-hidden title={text} className="@min-[600px]/library:hidden">
                {shortText}
            </span>
            <span className="sr-only @min-[600px]/library:not-sr-only">{text}</span>
        </>
    );
}

/**
 * 一覧の下の固定の行。ふだんは保存量と連絡先を出し、知らせと失敗は同じ場所に重ねる。一覧の上に差し込むと、
 * 一覧とボタンが下へずれるため。
 */
export function LibraryStatus({
    errors,
    notice,
    reason,
    onDismiss,
    settled,
    className,
    children,
}: {
    errors: StatusText[];
    notice: (StatusText & { tone: "success" | "info" }) | null;
    /** 今は押せない操作の理由。知らせと失敗が無いときに、ふだんの文の代わりに出す */
    reason?: { id: string; text: string };
    /** ✕ で消せる知らせのときだけ渡す */
    onDismiss?: () => void;
    /** 保存量などの文を出してよいか（一覧が決まるまでは場所だけ取る） */
    settled: boolean;
    className?: string;
    /** ふだんの文 */
    children: ReactNode;
}): ReactElement {
    const hasMessage = errors.length > 0 || notice !== null;
    return (
        <div
            className={cn(
                "grid min-h-10 min-w-0 flex-1 grid-rows-[minmax(0,1fr)] text-xs leading-4",
                className,
            )}
        >
            <p
                className={cn(
                    "col-start-1 row-start-1 self-center text-wafuu-sumi-light",
                    (hasMessage || reason || !settled) && "invisible",
                )}
            >
                {children}
            </p>
            {reason && (
                <p
                    id={reason.id}
                    className={cn(
                        "col-start-1 row-start-1 self-center text-wafuu-sumi",
                        hasMessage && "invisible",
                    )}
                >
                    {reason.text}
                </p>
            )}
            <div
                className={cn(
                    "col-start-1 row-start-1 flex min-h-0 min-w-0 items-center gap-1",
                    !hasMessage && "pointer-events-none",
                    hasMessage && "rounded-md border pl-3",
                    errors.length > 0
                        ? "border-destructive/30 bg-destructive/10"
                        : notice?.tone === "success"
                          ? "border-status-success/30 bg-status-success/10"
                          : hasMessage && "border-border bg-wafuu-washi-warm",
                )}
            >
                <div
                    aria-live="polite"
                    className="relative max-h-full min-w-0 flex-1 overflow-y-auto py-2 text-xs leading-4 @min-[600px]/library:text-sm @min-[600px]/library:leading-5"
                >
                    {errors.map((error) => (
                        <p key={error.text} role="alert" className="text-destructive">
                            <StatusLine {...error} />
                        </p>
                    ))}
                    {notice && (
                        <p
                            className={
                                notice.tone === "success"
                                    ? "text-status-success"
                                    : "text-wafuu-sumi"
                            }
                        >
                            <StatusLine {...notice} />
                        </p>
                    )}
                </div>
                {hasMessage && onDismiss && (
                    <CloseIconButton
                        onClick={onDismiss}
                        aria-label={t("nnue.dialog.dismissMessageButton")}
                    />
                )}
            </div>
        </div>
    );
}
