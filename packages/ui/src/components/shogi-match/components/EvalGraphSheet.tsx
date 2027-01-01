/**
 * スマホで評価値グラフをなぞりながら、その手の読みを見るシート。
 *
 * 読みの長さは手ごとに違う。シートの高さを固定し、読みの欄だけを送るので、手を送っても手送りの
 * ボタンが動かない。
 */

import type { ReactElement, ReactNode } from "react";
import { BottomSheet } from "./BottomSheet";

interface EvalGraphSheetProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onCloseAutoFocus?: (event: Event) => void;
    trigger?: ReactNode;
    title: string;
    graph: ReactNode;
    /** グラフと手送りの間に置く 1 行（いま見ている手など）。高さは変えない */
    summary?: ReactNode;
    navigation: ReactNode;
    /** 変わったら、読みの欄を先頭に戻す（見ている手数） */
    readingKey: number;
    /** 読み */
    children: ReactNode;
}

export function EvalGraphSheet({
    open,
    onOpenChange,
    onCloseAutoFocus,
    trigger,
    title,
    graph,
    summary,
    navigation,
    readingKey,
    children,
}: EvalGraphSheetProps): ReactElement {
    return (
        <BottomSheet
            open={open}
            onOpenChange={onOpenChange}
            autoFocus
            onCloseAutoFocus={onCloseAutoFocus}
            trigger={trigger}
            title={title}
            height="full"
            className="max-h-[480px] gap-0"
            // 盤を見ながらグラフをなぞれるよう、背後を暗くしない。
            overlay="transparent"
        >
            <div className="flex h-full min-h-0 flex-col gap-3 landscape-phone:flex-row">
                {/* 横に並べるときも、手送りの 1 行（324px）を折り返さない幅を取る。 */}
                <div className="flex min-w-0 shrink-0 flex-col gap-3 landscape-phone:min-w-[324px] landscape-phone:flex-1 landscape-phone:shrink">
                    {graph}
                    {summary}
                    {navigation}
                </div>
                <div
                    key={readingKey}
                    className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain"
                >
                    {children}
                </div>
            </div>
        </BottomSheet>
    );
}
