/**
 * スマホ向けボトムシートコンポーネント
 *
 * 設定パネルなどを下からスライドして表示する
 * Radix UI Dialog を使用してz-index管理を統一
 */

import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";
import { Button } from "../../button";
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "../../dialog";

interface BottomSheetProps {
    /** シートを開くかどうか */
    open: boolean;
    /** 開閉状態変更時のコールバック */
    onOpenChange: (open: boolean) => void;
    /** タイトル */
    title: string;
    /** 読み上げ用の説明（画面には出さない）。渡したときだけ付け、シートに関連付ける。 */
    description?: string;
    /** コンテンツ */
    children: ReactNode;
    /**
     * 「閉じる」と同じ段に並べる主な操作（ボタン。2 つ以上は Fragment で渡す）。送る箱の外に固定するので、
     * 中身の長さによらず見える。「閉じる」を含めて 2 列に
     * 並ぶ（3 つ渡すと 2 列 2 段）。
     */
    footer?: ReactNode;
    /** 左下の閉じるボタンの文言。開いている間の変更を捨てて閉じるシートで「キャンセル」にする。 */
    closeLabel?: string;
    /** 主な操作の理由や注意。ボタンの段の上に出す（2 行まで）。 */
    footerNote?: ReactNode;
    /** 高さ: 'half' | 'full' | 'auto' */
    height?: "half" | "full" | "auto";
    /** シートの箱に足すクラス（高さの上限など）。 */
    className?: string;
    /** オーバーレイ表示 */
    overlay?: "dim" | "transparent";
    /** シートの見た目 */
    surface?: "solid" | "glass";
    /** 開くボタン。渡すと、閉じたときにフォーカスをこのボタンへ戻す。 */
    trigger?: ReactNode;
    /** 開いたときに、中の最初の操作へフォーカスを移す（既定は移さない）。 */
    autoFocus?: boolean;
    onOpenAutoFocus?: (event: Event) => void;
    /** 閉じたあとのフォーカスの移し方を変える（`event.preventDefault()` で既定の戻し方を止める）。 */
    onCloseAutoFocus?: (event: Event) => void;
}

const heightClassName: Record<NonNullable<BottomSheetProps["height"]>, string> = {
    // 高さは dvh で決める。vh はアドレスバーを畳んだときの高さなので、アドレスバーが出ている間は
    // シートの上端（見出し）が画面の外へ出る。dvh の無いブラウザ（Safari 15.3 以前）では vh のまま。
    half: "h-[50vh] supports-[height:1dvh]:h-[50dvh]",
    // 高さ 600px 以下の画面では、見出しと下端の段で中身の欄が狭くなるので、画面いっぱいまで使う。
    // DialogContent の max-h-[85vh] が残ると 85% で止まるので、上限を外す。
    full: "max-h-none h-[85vh] supports-[height:1dvh]:h-[85dvh] [@media(max-height:600px)]:h-[100vh] supports-[height:1dvh]:[@media(max-height:600px)]:h-[100dvh]",
    // auto の場合も height を設定し、内部の flex レイアウトを機能させる
    // コンテンツが少ない場合は min-content で縮み、多い場合は 85dvh（高さ 600px 以下では画面いっぱい）でスクロール。
    auto: "h-auto max-h-[85vh] supports-[height:1dvh]:max-h-[85dvh] [@media(max-height:600px)]:max-h-[100vh] supports-[height:1dvh]:[@media(max-height:600px)]:max-h-[100dvh]",
};

/** `onOpenAutoFocus` に渡す。中の操作より先にシートの題を読み上げさせ、キーの操作はシートの先頭から始める。 */
export function focusSheet(event: Event): void {
    if (event.currentTarget instanceof HTMLElement) {
        event.currentTarget.focus({ preventScroll: true });
    }
}

/**
 * スマホ向けボトムシートコンポーネント
 * 設定パネルなどを下からスライドして表示する
 */
export function BottomSheet({
    open,
    onOpenChange,
    title,
    description,
    children,
    footer,
    closeLabel,
    footerNote,
    height = "auto",
    className,
    overlay = "dim",
    surface = "solid",
    trigger,
    autoFocus = false,
    onOpenAutoFocus,
    onCloseAutoFocus,
}: BottomSheetProps): ReactElement {
    const overlayClassName =
        overlay === "transparent" ? "bg-transparent backdrop-blur-none" : undefined;
    const surfaceClassName =
        surface === "glass" ? "bg-background/[0.05] backdrop-blur-[1px]" : "bg-background";
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
            <DialogContent
                // 説明を渡したときだけ関連付ける（渡さない呼び出しは、これまでどおり）。
                hasDescription={description !== undefined}
                overlayClassName={overlayClassName}
                onOpenAutoFocus={(event) => {
                    onOpenAutoFocus?.(event);
                    if (!autoFocus) event.preventDefault();
                }}
                onCloseAutoFocus={onCloseAutoFocus}
                data-state={open ? "open" : "closed"}
                className={cn(
                    "fixed bottom-0 left-0 right-0 top-auto",
                    "w-full max-w-full",
                    "rounded-t-2xl",
                    "overflow-hidden",
                    "border-0 p-0",
                    // 横向きの iPhone では左右にノッチがあるので、中身をその内側に置く。
                    "pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]",
                    "flex flex-col",
                    "translate-x-0 translate-y-0",
                    heightClassName[height],
                    surfaceClassName,
                    "duration-200 data-[state=open]:animate-in data-[state=open]:motion-reduce:animate-none data-[state=closed]:animate-out data-[state=closed]:motion-reduce:animate-none motion-reduce:transition-none",
                    "data-[state=closed]:fade-out data-[state=open]:fade-in",
                    "data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom",
                    className,
                )}
            >
                {/* ドラッグハンドル（装飾）。高さの無い画面では、中身の欄を広く取るために出さない。 */}
                <div
                    className={cn(
                        "flex justify-center py-2 [@media(max-height:480px)]:hidden",
                        surfaceClassName,
                    )}
                >
                    <div className="w-10 h-1 bg-muted rounded-full" />
                </div>

                {/* ヘッダー */}
                <DialogHeader
                    className={cn(
                        "px-4 pb-3 border-b border-border [@media(max-height:480px)]:py-2",
                        surfaceClassName,
                    )}
                >
                    <DialogTitle>{title}</DialogTitle>
                    {description !== undefined && (
                        <DialogDescription className="sr-only">{description}</DialogDescription>
                    )}
                </DialogHeader>

                {/* コンテンツ */}
                <div
                    className={cn(
                        "relative px-4 py-4 max-w-full flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y",
                        surfaceClassName,
                        "[webkit-overflow-scrolling:touch]",
                    )}
                >
                    {children}
                </div>

                {/* 下端の固定の段 */}
                <div
                    className={cn(
                        "shrink-0 px-4 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] border-t border-border",
                        surfaceClassName,
                    )}
                >
                    {footerNote && (
                        <div className="pb-2 text-xs text-wafuu-sumi-light">{footerNote}</div>
                    )}
                    <div
                        className={cn(
                            "grid gap-2 [&>*]:h-10 [&>*]:min-w-0 [&>*]:px-2",
                            // 主な操作が 1 つなら文言が長くても入るよう広く取り、2 つ以上なら等分にする。
                            footer &&
                                "grid-cols-[minmax(0,1fr)_minmax(0,2fr)] has-[>:nth-child(3)]:grid-cols-2",
                        )}
                    >
                        <DialogClose asChild>
                            <Button type="button" variant="secondary">
                                {closeLabel ?? t("common.closeButton")}
                            </Button>
                        </DialogClose>
                        {footer}
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}
