import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import {
    BackTenIcon,
    FirstIcon,
    ForwardTenIcon,
    LastIcon,
    NextIcon,
    PrevIcon,
} from "../../kifu-navigation-icons";
/**
 * 棋譜ナビゲーションツールバー
 *
 * 前へ/次へ/最初へ/最後へのナビゲーションボタンを 1 行に並べる
 */

import type { ReactElement } from "react";

export const KIFU_NAV_STEP_TEN = 10;

interface KifuNavigationToolbarProps {
    /** 現在の手数 */
    currentPly: number;
    /** 最大手数（メインライン） */
    totalPly: number;
    /** 1手戻る */
    onBack: () => void;
    /** 1手進む */
    onForward: () => void;
    /** 最初へ */
    onToStart: () => void;
    /** 最後へ */
    onToEnd: () => void;
    /** 10 手戻る・10 手進む。渡したときだけ出す。 */
    onBackTen?: () => void;
    onForwardTen?: () => void;
    /** 無効化（対局中など） */
    disabled?: boolean;
    /** 巻き戻し中か */
    isRewound?: boolean;
    /** 進む操作が可能か（現在ノードに子がある） */
    canGoForward?: boolean;
    /**
     * "large": 押しやすい大きさのボタンで、欄の幅いっぱいに並べる（終局後の振り返りなど、主な操作にするとき）。
     */
    size?: "default" | "large";
    /** 棋譜をまだ読み込んでいない。手数の代わりに同じ高さの空きを出す。 */
    loading?: boolean;
    className?: string;
}

/**
 * ナビゲーションボタン
 */
function NavButton({
    onClick,
    disabled,
    atEnd,
    title,
    large = false,
    step = false,
    className,
    children,
}: {
    onClick: () => void;
    disabled?: boolean;
    /** 端の局面で、その向きへ進めない。 */
    atEnd: boolean;
    title: string;
    large?: boolean;
    /** 続けて押す 1 手送り。大きく動くボタンより大きくする。 */
    step?: boolean;
    className?: string;
    children: React.ReactNode;
}) {
    return (
        <button
            type="button"
            onClick={atEnd ? undefined : onClick}
            disabled={disabled}
            // 押したボタンを disabled にするとフォーカスを失うので、端では aria-disabled で伝える。
            aria-disabled={(!disabled && atEnd) || undefined}
            title={title}
            aria-label={title}
            // 見た目は研究ノートの手送り（StudyIconButton）と合わせている。変えるときは両方をそろえる。
            className={cn(
                large ? "h-10" : "h-8",
                large && (step ? "min-w-[52px] flex-[2]" : "min-w-[40px] flex-1"),
                // 文字を大きくする設定で欄に入らないときは、1 手送りを大きく保ったまま縮める。
                !large &&
                    (step
                        ? "min-w-[32px] max-w-11 flex-[1_1_2.25rem]"
                        : "min-w-[28px] flex-[0_1_2rem]"),
                "inline-flex touch-manipulation items-center justify-center rounded-md border transition-colors",
                step
                    ? "border-border bg-background text-wafuu-sumi"
                    : "border-transparent text-wafuu-sumi-light",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                disabled || atEnd
                    ? "cursor-default opacity-40"
                    : "hover:bg-muted/60 active:bg-muted",
                className,
            )}
        >
            {children}
        </button>
    );
}

export function KifuNavigationToolbar({
    currentPly,
    totalPly,
    onBack,
    onForward,
    onToStart,
    onToEnd,
    onBackTen,
    onForwardTen,
    disabled = false,
    isRewound = false,
    canGoForward: canGoForwardProp,
    size = "default",
    loading = false,
    className,
}: KifuNavigationToolbarProps): ReactElement {
    const large = size === "large";

    const canGoBack = currentPly > 0;
    // canGoForward: propsで明示されていればそれを使用、そうでなければ従来の計算
    const canGoForward = canGoForwardProp ?? currentPly < totalPly;

    return (
        <div
            className={cn(
                "flex w-full items-center",
                // 棋譜の欄は 284px まで狭くなるので、間は欄の幅に合わせて 6px から 2px まで詰める。
                large ? "gap-2" : "gap-[clamp(2px,6%-15px,6px)]",
                className,
            )}
        >
            {/* 最初へ */}
            <NavButton
                onClick={onToStart}
                disabled={disabled}
                atEnd={!canGoBack}
                title={t("match.kifuNavigation.firstButton")}
                large={large}
            >
                <FirstIcon className={large ? "h-5 w-5" : undefined} />
            </NavButton>
            {onBackTen && (
                <NavButton
                    onClick={onBackTen}
                    disabled={disabled}
                    atEnd={!canGoBack}
                    title={t("match.kifuNavigation.backTenButton")}
                    large={large}
                >
                    <BackTenIcon className={large ? "h-5 w-5" : undefined} />
                </NavButton>
            )}
            {/* 1手戻る */}
            <NavButton
                onClick={onBack}
                disabled={disabled}
                atEnd={!canGoBack}
                title={t("match.kifuNavigation.previousButton")}
                large={large}
                step
                className={onBackTen && (large ? "ms-3" : "ms-1.5")}
            >
                <PrevIcon className={large ? "h-5 w-5" : undefined} />
            </NavButton>

            {/* 桁が変わってもボタンが動かないよう、最大の桁数の幅を取っておく。手が進むたびに
                    読み上げて接続の知らせなどに割り込まないよう、output（role=status）にはしない。 */}
            <div
                className={cn(
                    "shrink-0 whitespace-nowrap text-center font-mono text-sm font-medium tabular-nums",
                    large ? "min-w-16" : "grow",
                    isRewound ? "text-wafuu-shu" : "text-wafuu-sumi",
                )}
                style={large ? undefined : { minWidth: `${String(totalPly).length * 2 + 1}ch` }}
            >
                {loading ? "\u00a0" : `${currentPly}/${totalPly}`}
            </div>

            {/* 1手進む */}
            <NavButton
                onClick={onForward}
                disabled={disabled}
                atEnd={!canGoForward}
                title={t("match.kifuNavigation.nextButton")}
                large={large}
                step
                className={onForwardTen && (large ? "me-3" : "me-1.5")}
            >
                <NextIcon className={large ? "h-5 w-5" : undefined} />
            </NavButton>

            {onForwardTen && (
                <NavButton
                    onClick={onForwardTen}
                    disabled={disabled}
                    atEnd={!canGoForward}
                    title={t("match.kifuNavigation.forwardTenButton")}
                    large={large}
                >
                    <ForwardTenIcon className={large ? "h-5 w-5" : undefined} />
                </NavButton>
            )}
            {/* 最後へ */}
            <NavButton
                onClick={onToEnd}
                disabled={disabled}
                atEnd={!canGoForward}
                title={t("match.kifuNavigation.lastButton")}
                large={large}
            >
                <LastIcon className={large ? "h-5 w-5" : undefined} />
            </NavButton>
        </div>
    );
}
