import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";
import { HIT_AREA_LEFT, HIT_AREA_RIGHT } from "../../kifu-navigation-hit-area";
import {
    BackTenIcon,
    FirstIcon,
    ForwardTenIcon,
    LastIcon,
    NextIcon,
    PrevIcon,
} from "../../kifu-navigation-icons";

interface MobileNavigationProps {
    /** 現在の手数 */
    currentPly: number;
    /** 総手数 */
    totalPly: number;
    onBack: () => void;
    onForward: () => void;
    onToStart: () => void;
    onToEnd: () => void;
    onBackTen: () => void;
    onForwardTen: () => void;
    /** 無効状態 */
    disabled?: boolean;
    /** 進めるか（分岐の途中など、手数だけでは決まらないときに渡す） */
    canGoForward?: boolean;
    /** 手数の表示の代わりに置くもの（研究ノートで変化に入っている間の「本譜へ」など） */
    center?: ReactNode;
    /** 最新の局面から戻して見ている（ライブで進む対局で、手数を目立たせて知らせる） */
    isRewound?: boolean;
    className?: string;
}

// 続けて押す 1 手送りに 40px を取り、幅の余りは、大きく動くボタンを 36px（当たりは 40px）まで広げた
// あと、1 手送りだけに配る。基準の幅を px にするのは、文字を大きくする設定でも 1 行に収め、当たりも
// 1 手送りの方を大きく保つため。
const STEP_CLASS = "max-w-[5rem] flex-[1_1_40px] border-border bg-background text-wafuu-sumi";
const FAR_CLASS = "max-w-[36px] flex-[100_1_28px] border-transparent text-wafuu-sumi-light";

// 見た目は研究ノートの手送り（StudyIconButton）と合わせている。変えるときは両方をそろえる。
function MobileNavButton({
    title,
    onClick,
    disabled,
    atEnd,
    className,
    children,
}: {
    title: string;
    onClick: () => void;
    disabled: boolean;
    /** 端の局面で、その向きへ進めない。 */
    atEnd: boolean;
    className: string;
    children: ReactNode;
}): ReactElement {
    return (
        <button
            type="button"
            onClick={atEnd ? undefined : onClick}
            disabled={disabled}
            // 押したボタンを disabled にするとフォーカスを失うので、端では aria-disabled で伝える。
            aria-disabled={(!disabled && atEnd) || undefined}
            title={title}
            aria-label={title}
            className={cn(
                "inline-flex h-10 min-w-0 touch-manipulation items-center justify-center rounded-md border transition-colors",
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

/**
 * スマートフォンの手送りの行。どの画面でも同じ 6 つのボタンを並べ、画面ごとに替えるのは中央の手数の欄
 * だけにする。続けて押す 1 手送りを大きくし、10 手送りから離して押し間違いを防ぐ。いちばん狭い 320px の
 * 画面でも、左右の余白（16px）を除いた 288px の 1 行に収める。文字を大きくする設定で入らないときだけ折り返す。
 */
export function MobileNavigation({
    currentPly,
    totalPly,
    onBack,
    onForward,
    onToStart,
    onToEnd,
    onBackTen,
    onForwardTen,
    disabled = false,
    canGoForward: canGoForwardProp,
    center,
    isRewound = false,
    className,
}: MobileNavigationProps): ReactElement {
    const canGoBack = currentPly > 0;
    const canGoForward = canGoForwardProp ?? currentPly < totalPly;

    return (
        <nav
            aria-label={t("match.mobileNavigation.navigationLabel")}
            className={cn("flex w-full flex-wrap items-center justify-center gap-[2px]", className)}
        >
            <MobileNavButton
                className={cn(FAR_CLASS, HIT_AREA_LEFT)}
                title={t("match.mobileNavigation.firstButton")}
                onClick={onToStart}
                disabled={disabled}
                atEnd={!canGoBack}
            >
                <FirstIcon className="h-5 w-5" />
            </MobileNavButton>
            <MobileNavButton
                className={cn(FAR_CLASS, HIT_AREA_RIGHT)}
                title={t("match.kifuNavigation.backTenButton")}
                onClick={onBackTen}
                disabled={disabled}
                atEnd={!canGoBack}
            >
                <BackTenIcon className="h-5 w-5" />
            </MobileNavButton>
            {/* 10 手送りとの間は、行の幅に合わせて 3〜20px 足す。 */}
            <MobileNavButton
                className={cn(STEP_CLASS, "ms-[clamp(3px,15%-40px,20px)]")}
                title={t("match.kifuNavigation.previousButton")}
                onClick={onBack}
                disabled={disabled}
                atEnd={!canGoBack}
            >
                <PrevIcon className="h-6 w-6" />
            </MobileNavButton>
            {/* 3 桁の手数（143/143）でも幅が増えないよう、空白を入れず、狭い画面では文字を小さくする。 */}
            <div className="mx-[clamp(0px,15%-50px,2px)] flex min-w-[3.25rem] justify-center min-[375px]:min-w-[3.75rem]">
                {center ?? (
                    // 手が進むたびに読み上げて接続の知らせなどに割り込まないよう、output（role=status）にはしない。
                    <div
                        className={cn(
                            "text-center font-mono text-xs tabular-nums min-[375px]:text-sm",
                            isRewound ? "text-wafuu-shu" : "text-wafuu-sumi",
                        )}
                    >
                        {currentPly}/{totalPly}
                    </div>
                )}
            </div>
            <MobileNavButton
                className={cn(STEP_CLASS, "me-[clamp(3px,15%-40px,20px)]")}
                title={t("match.kifuNavigation.nextButton")}
                onClick={onForward}
                disabled={disabled}
                atEnd={!canGoForward}
            >
                <NextIcon className="h-6 w-6" />
            </MobileNavButton>
            <MobileNavButton
                className={cn(FAR_CLASS, HIT_AREA_LEFT)}
                title={t("match.kifuNavigation.forwardTenButton")}
                onClick={onForwardTen}
                disabled={disabled}
                atEnd={!canGoForward}
            >
                <ForwardTenIcon className="h-5 w-5" />
            </MobileNavButton>
            <MobileNavButton
                className={cn(FAR_CLASS, HIT_AREA_RIGHT)}
                title={t("match.mobileNavigation.lastButton")}
                onClick={onToEnd}
                disabled={disabled}
                atEnd={!canGoForward}
            >
                <LastIcon className="h-5 w-5" />
            </MobileNavButton>
        </nav>
    );
}
