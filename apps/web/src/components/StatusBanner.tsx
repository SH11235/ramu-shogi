import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";

type StatusBannerVariant = "error" | "success";

const variantClass: Record<StatusBannerVariant, string> = {
    success: "border-status-success-border bg-status-success-bg text-status-success",
    error: "border-destructive/30 bg-destructive/10 text-destructive",
};

interface StatusBannerProps {
    variant: StatusBannerVariant;
    className?: string;
    onRetry?: () => void;
    children: ReactNode;
}

/** 成功 / エラーの帯。色は design system の status-success / destructive トークンで揃える。 */
export function StatusBanner({
    variant,
    className,
    onRetry,
    children,
}: StatusBannerProps): ReactElement {
    return (
        <div
            role={variant === "error" ? "alert" : "status"}
            className={cn(
                "rounded-xl border px-4 py-3 text-sm",
                variantClass[variant],
                onRetry && "flex flex-wrap items-center justify-between gap-2",
                className,
            )}
        >
            {onRetry ? (
                <>
                    <span>{children}</span>
                    <button
                        type="button"
                        className="min-h-9 rounded-md border border-current px-3 font-medium"
                        onClick={onRetry}
                    >
                        {t("common.retryButton")}
                    </button>
                </>
            ) : (
                children
            )}
        </div>
    );
}
