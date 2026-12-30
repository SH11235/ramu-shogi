import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";
import { CloseIconButton } from "../close-icon-button";

/**
 * 一覧の下の固定の行。ふだんは保存量と連絡先を出し、知らせと失敗は同じ場所に重ねる。一覧の上に差し込むと、
 * 一覧とボタンが下へずれるため。
 */
export function LibraryStatus({
    errors,
    notice,
    onDismiss,
    settled,
    children,
}: {
    errors: string[];
    notice: { text: string; tone: "success" | "info" } | null;
    /** ✕ で消せる知らせのときだけ渡す */
    onDismiss?: () => void;
    /** 保存量などの文を出してよいか（一覧が決まるまでは場所だけ取る） */
    settled: boolean;
    /** ふだんの文 */
    children: ReactNode;
}): ReactElement {
    const hasMessage = errors.length > 0 || notice !== null;
    return (
        <div className="grid min-h-10 min-w-0 flex-1 text-xs leading-4">
            <p
                className={cn(
                    "col-start-1 row-start-1 self-center text-wafuu-sumi-light",
                    (hasMessage || !settled) && "invisible",
                )}
            >
                {children}
            </p>
            <div
                className={cn(
                    "col-start-1 row-start-1 flex min-w-0 items-center gap-1",
                    !hasMessage && "pointer-events-none",
                    hasMessage && "rounded-md border pl-3",
                    errors.length > 0
                        ? "border-destructive/30 bg-destructive/10"
                        : notice?.tone === "success"
                          ? "border-status-success/30 bg-status-success/10"
                          : hasMessage && "border-border bg-wafuu-washi-warm",
                )}
            >
                <div aria-live="polite" className="min-w-0 flex-1 text-sm leading-5">
                    {errors.map((message) => (
                        <p key={message} role="alert" className="text-destructive">
                            {message}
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
                            {notice.text}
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
