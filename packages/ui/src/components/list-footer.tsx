import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { Button } from "./button";
import { SteadyLabel } from "./steady-label";

/**
 * 一覧の足 (`ListFrame` の `footer`) と、行が無いときの知らせ。
 *
 * 足は左に件数、右に操作を置く。続きや前後のページを読めなかったときは、件数の場所に理由を出し、押したボタンを
 * 「再試行」に替える。どの状態でも行の高さとボタンの幅は変えない。
 *
 * 押せない間も `disabled` にせず `aria-disabled` で止める。`disabled` にすると、キーボードで押したボタンから
 * フォーカスが外れ、続きが届いた後や失敗した後に足の場所を失う。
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
                "min-w-0 pl-2 text-xs tabular-nums",
                isError ? "text-destructive" : "text-wafuu-sumi-light",
            )}
        >
            {children}
        </p>
    );
}

function FooterButton({
    className,
    inactive,
    onClick,
    ...props
}: Omit<ComponentProps<typeof Button>, "disabled"> & { inactive: boolean }): ReactElement {
    return (
        <Button
            type="button"
            variant="outline"
            size="sm"
            aria-disabled={inactive || undefined}
            onClick={inactive ? undefined : onClick}
            className={cn(
                "shrink-0 text-wafuu-sumi aria-disabled:pointer-events-none aria-disabled:opacity-50 max-md:h-11",
                className,
            )}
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
    "data-usage-action"?: string;
}

/** 足の右側に置く「もっと見る」。続きが無くても、押せない形で残す。 */
export function ListMoreButton({
    hasMore,
    isLoading,
    failed,
    onLoadMore,
    ...props
}: ListMoreButtonProps): ReactElement {
    return (
        <FooterButton
            {...props}
            inactive={!hasMore || isLoading}
            onClick={onLoadMore}
            className="min-w-36"
        >
            {isLoading
                ? t("common.loadingMessage")
                : failed
                  ? t("common.retryButton")
                  : t("common.loadMoreButton")}
        </FooterButton>
    );
}

type PageDirection = "previous" | "next";

interface ListPageButtonsProps {
    previousLabel: string;
    nextLabel: string;
    /** 出しているページ。一覧を出せていないときは null。 */
    page: number | null;
    /** 出しているページの次があるか。 */
    hasNext: boolean;
    isLoading: boolean;
    /** 取りに行っているページ。 */
    loadingPage: number | null;
    /** 取得に失敗したページ。その向きのボタンを「再試行」にし、押すと同じページを取り直す。 */
    failedPage: number | null;
    onRequestPage: (page: number) => void;
}

/** 足の右側に置く、前後のページへ移る 2 つのボタン。 */
export function ListPageButtons({
    previousLabel,
    nextLabel,
    page,
    hasNext,
    isLoading,
    loadingPage,
    failedPage,
    onRequestPage,
}: ListPageButtonsProps): ReactElement {
    const directionOf = (target: number | null): PageDirection | null => {
        if (page === null || target === null || target === page) return null;
        return target < page ? "previous" : "next";
    };
    const loading = isLoading ? directionOf(loadingPage) : null;
    const failed = directionOf(failedPage);
    const pageButton = (direction: PageDirection, label: string): ReactElement => {
        const neighbor = (page ?? 0) + (direction === "next" ? 1 : -1);
        const target = failed === direction && failedPage !== null ? failedPage : neighbor;
        const hasNeighbor = direction === "next" ? hasNext : neighbor >= 1;
        const exists = page !== null && (failed === direction || hasNeighbor);
        return (
            <FooterButton
                inactive={!exists || isLoading}
                onClick={() => onRequestPage(target)}
                className="min-w-24 px-2 sm:px-3"
            >
                <SteadyLabel
                    label={label}
                    alternatives={[t("common.loadingMessage"), t("common.retryButton")]}
                >
                    {loading === direction
                        ? t("common.loadingMessage")
                        : failed === direction && t("common.retryButton")}
                </SteadyLabel>
            </FooterButton>
        );
    };
    return (
        <div className="flex shrink-0 gap-2">
            {pageButton("previous", previousLabel)}
            {pageButton("next", nextLabel)}
        </div>
    );
}

interface ListNoticeProps {
    children: ReactNode;
    isError?: boolean;
    onRetry?: () => void;
}

/**
 * 行が 1 つも無いときに、一覧の欄の中央へ出す知らせ（読み込み中・0 件・取得の失敗）。
 * 横に倒したスマートフォンでは、条件の欄と足の間が 70px ほどしか無いので、文とやり直すボタンを 1 行に並べる。
 */
export function ListNotice({ children, isError = false, onRetry }: ListNoticeProps): ReactElement {
    return (
        <div
            role={isError ? "alert" : undefined}
            className={cn(
                "flex flex-col items-center gap-3 px-2 py-12 text-center text-sm landscape-phone:min-h-16 landscape-phone:flex-row landscape-phone:justify-center landscape-phone:py-2",
                isError ? "text-destructive" : "text-wafuu-sumi-light",
            )}
        >
            <div className="flex flex-col gap-1">{children}</div>
            {onRetry && (
                <Button
                    type="button"
                    variant="outline"
                    className="shrink-0 text-wafuu-sumi"
                    onClick={onRetry}
                >
                    {t("common.retryButton")}
                </Button>
            )}
        </div>
    );
}
