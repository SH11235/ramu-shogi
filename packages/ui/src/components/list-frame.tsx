import { cn } from "@shogi/design-system";
import type { ReactElement, ReactNode, Ref } from "react";

interface ListFrameProps {
    children: ReactNode;
    /** 一覧の下にいつも見せておく行（件数・前へ・次へ・さらに読み込む）。中身が無くても、行の高さは変わらない。 */
    footer: ReactNode;
    /** 送る欄。ページを移ったら `scrollTo({ top: 0 })` で先頭へ戻す。 */
    scrollRef?: Ref<HTMLDivElement>;
    className?: string;
}

/**
 * 長い一覧と、その足の行。高さを決めた縦並びの中（`PageContainer` の `fill`）に置く。
 *
 * 幅 768px 以上かつ高さ 600px 以上では一覧の欄の中だけを送る。それより小さい画面ではページを送り、足は画面の
 * 下端に貼り付く。その足は、置き場所（`PageContainer`）の左右の余白 1rem とノッチの分まで地を広げ、画面の端で切る。
 */
export function ListFrame({
    children,
    footer,
    scrollRef,
    className,
}: ListFrameProps): ReactElement {
    return (
        <div className={cn("flex flex-1 flex-col page-fill:min-h-0", className)}>
            <div
                ref={scrollRef}
                data-list-scroll
                // relative が無いと、行の中の sr-only などの絶対配置の要素が欄の外へ抜け、ページまで送れてしまう。
                className="relative flex-1 page-fill:min-h-0 page-fill:overflow-y-auto page-fill:overscroll-contain"
            >
                {children}
            </div>
            <div
                data-list-footer
                className="sticky bottom-0 z-10 -ml-[calc(1rem+env(safe-area-inset-left))] -mr-[calc(1rem+env(safe-area-inset-right))] flex min-h-[calc(52px+env(safe-area-inset-bottom))] shrink-0 items-center justify-between gap-2 border-t border-border bg-background pb-[env(safe-area-inset-bottom)] pl-[calc(1rem+env(safe-area-inset-left))] pr-[calc(1rem+env(safe-area-inset-right))] page-fill:static page-fill:mx-0 page-fill:h-11 page-fill:min-h-0 page-fill:px-0 page-fill:pb-0"
            >
                {footer}
            </div>
        </div>
    );
}
