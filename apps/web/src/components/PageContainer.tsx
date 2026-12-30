import { cn } from "@shogi/design-system";
import type { ReactElement, ReactNode } from "react";

export type PageContainerWidth = "form" | "narrow" | "standard" | "wide";

// 幅はページ種別ごとの意図でまとめる。form=入力フォーム, narrow=長文,
// standard=一覧/詳細, wide=盤面など横に広い内容。
const widthClass: Record<PageContainerWidth, string> = {
    form: "max-w-[480px]",
    narrow: "max-w-[720px]",
    standard: "max-w-[960px]",
    wide: "max-w-[1100px]",
};

interface PageContainerProps {
    width?: PageContainerWidth;
    /**
     * 本文を画面の高さに収める。長い一覧は `@shogi/ui` の `ListFrame` に入れ、その中だけを送る。
     * 幅 768px 未満か高さ 600px 未満の画面では、本文を画面いっぱいまで伸ばしたうえでページを送る。
     */
    fill?: boolean;
    className?: string;
    children: ReactNode;
}

/** ページ本文の中央寄せコンテナ。幅・左右 padding・縦の section 間隔を一元化する。 */
export function PageContainer({
    width = "standard",
    fill = false,
    className,
    children,
}: PageContainerProps): ReactElement {
    return (
        <main
            className={cn(
                "mx-auto flex w-full flex-col px-4",
                fill
                    ? // 41px は上の帯（PageHeader）の高さ。
                      "min-h-[calc(100svh-41px)] gap-3 pt-4 page-fill:h-[calc(100dvh-41px)] page-fill:min-h-0 page-fill:overflow-hidden page-fill:pb-4"
                    : "gap-6 py-8",
                widthClass[width],
                className,
            )}
        >
            {children}
        </main>
    );
}
