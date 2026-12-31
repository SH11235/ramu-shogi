import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { Button } from "./button";

/**
 * 一覧の足 (`ListFrame` の `footer`) と、行が無いときの知らせ。
 *
 * 足は左に件数、右に操作を置く。続きや前後のページを読めなかったときは、件数の場所に理由を出し、押したボタンを
 * 「再試行」に替える。どの状態でも行の高さとボタンの幅は変えない。
 */

/** 足の左側。件数か、続きを読めなかった理由。 */
export function ListFooterText({
    children,
    isError = false,
}: {
    children?: ReactNode;
    isError?: boolean;
}): ReactElement {
    return (
        <p
            role={isError ? "alert" : undefined}
            className={cn(
                "min-w-0 text-xs tabular-nums",
                isError ? "text-destructive" : "text-wafuu-sumi-light",
            )}
        >
            {children}
        </p>
    );
}

function FooterButton({ className, ...props }: ComponentProps<typeof Button>): ReactElement {
    return (
        <Button
            type="button"
            variant="outline"
            size="sm"
            className={cn("shrink-0 text-wafuu-sumi max-md:h-10", className)}
            {...props}
        />
    );
}

interface ListMoreButtonProps {
    hasMore: boolean;
    isLoading: boolean;
    /** 直前の続きの読み込みに失敗したか。押すと同じ続きを読み直す。 */
    failed: boolean;
    onLoadMore: () => void;
    label?: string;
    "data-usage-action"?: string;
}

/** 足の右側に置く「もっと見る」。続きが無くても、押せない形で残す。 */
export function ListMoreButton({
    hasMore,
    isLoading,
    failed,
    onLoadMore,
    label = t("common.loadMoreButton"),
    ...props
}: ListMoreButtonProps): ReactElement {
    return (
        <FooterButton
            {...props}
            disabled={!hasMore || isLoading}
            onClick={onLoadMore}
            className="min-w-36"
        >
            {isLoading ? t("common.loadingMessage") : failed ? t("common.retryButton") : label}
        </FooterButton>
    );
}

interface ListPageButtonsProps {
    previousLabel: string;
    nextLabel: string;
    hasPrevious: boolean;
    hasNext: boolean;
    isLoading: boolean;
    /** 読み込んでいるページの向き。 */
    loading?: "previous" | "next" | null;
    /** 取得に失敗した向き。そのボタンを「再試行」にする。 */
    failed: "previous" | "next" | null;
    onPrevious: () => void;
    onNext: () => void;
}

/** 足の右側に置く、前後のページへ移る 2 つのボタン。 */
export function ListPageButtons({
    previousLabel,
    nextLabel,
    hasPrevious,
    hasNext,
    isLoading,
    loading,
    failed,
    onPrevious,
    onNext,
}: ListPageButtonsProps): ReactElement {
    const labelOf = (direction: "previous" | "next", label: string): ReactNode => {
        const isPending = loading === direction;
        if (!isPending && failed !== direction) return label;
        // 元の文言の幅を残し、替わった文言が短くてもボタンを動かさない。
        return (
            <span className="grid justify-items-center">
                <span aria-hidden="true" className="invisible col-start-1 row-start-1">
                    {label}
                </span>
                <span className="col-start-1 row-start-1">
                    {isPending ? t("common.loadingMessage") : t("common.retryButton")}
                </span>
            </span>
        );
    };
    return (
        <div className="flex shrink-0 gap-2">
            <FooterButton
                disabled={!hasPrevious || isLoading}
                onClick={onPrevious}
                className="min-w-24 px-2 sm:px-3"
            >
                {labelOf("previous", previousLabel)}
            </FooterButton>
            <FooterButton
                disabled={!hasNext || isLoading}
                onClick={onNext}
                className="min-w-24 px-2 sm:px-3"
            >
                {labelOf("next", nextLabel)}
            </FooterButton>
        </div>
    );
}

interface ListNoticeProps {
    children: ReactNode;
    isError?: boolean;
    onRetry?: () => void;
}

/** 行が 1 つも無いときに、一覧の欄の中央へ出す知らせ（読み込み中・0 件・取得の失敗）。 */
export function ListNotice({ children, isError = false, onRetry }: ListNoticeProps): ReactElement {
    return (
        <div
            role={isError ? "alert" : undefined}
            className={cn(
                "flex flex-col items-center gap-3 px-2 py-12 text-center text-sm",
                isError ? "text-destructive" : "text-wafuu-sumi-light",
            )}
        >
            <div className="flex flex-col gap-1">{children}</div>
            {onRetry && (
                <Button
                    type="button"
                    variant="outline"
                    className="text-wafuu-sumi"
                    onClick={onRetry}
                >
                    {t("common.retryButton")}
                </Button>
            )}
        </div>
    );
}
