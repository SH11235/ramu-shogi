import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";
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

// 見た目は研究ノートの手送り（StudyIconButton）と合わせている。変えるときは両方をそろえる。
function MobileNavButton({
    title,
    onClick,
    disabled,
    atEnd,
    children,
}: {
    title: string;
    onClick: () => void;
    disabled: boolean;
    /** 端の局面で、その向きへ進めない。 */
    atEnd: boolean;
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
                // 375px 未満の画面では、左右の余白を含めて 1 行に収まるよう 36px に詰める。
                "inline-flex h-10 w-9 shrink-0 items-center justify-center rounded-md border border-border bg-background text-wafuu-sumi transition-colors min-[375px]:w-10",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                disabled || atEnd
                    ? "cursor-default opacity-40"
                    : "hover:bg-muted/60 active:bg-muted",
            )}
        >
            {children}
        </button>
    );
}

/**
 * スマートフォンの手送りの行。どの画面でも同じ 7 つの操作だけを並べる（画面ごとのボタンはこの行に
 * 置かない）。375px 幅では 40px のボタンで約 324px、それより狭い画面では 36px に詰めて約 286px にし、
 * 左右の余白（12〜16px）を含めて 1 行に収める。文字を大きくする設定で入らないときだけ折り返す。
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
            className={cn(
                "flex flex-wrap items-center justify-center gap-[3px] min-[375px]:gap-1",
                className,
            )}
        >
            <MobileNavButton
                title={t("match.mobileNavigation.firstButton")}
                onClick={onToStart}
                disabled={disabled}
                atEnd={!canGoBack}
            >
                <FirstIcon className="h-5 w-5" />
            </MobileNavButton>
            <MobileNavButton
                title={t("match.kifuNavigation.backTenButton")}
                onClick={onBackTen}
                disabled={disabled}
                atEnd={!canGoBack}
            >
                <BackTenIcon className="h-5 w-5" />
            </MobileNavButton>
            <MobileNavButton
                title={t("match.kifuNavigation.previousButton")}
                onClick={onBack}
                disabled={disabled}
                atEnd={!canGoBack}
            >
                <PrevIcon className="h-5 w-5" />
            </MobileNavButton>
            {/* 3 桁の手数（143/143）でも幅が増えないよう、空白を入れず、狭い画面では文字を小さくする。 */}
            <div className="flex min-w-[3.25rem] justify-center min-[375px]:min-w-[3.75rem]">
                {center ?? (
                    <output
                        className={cn(
                            "text-center font-mono text-xs tabular-nums min-[375px]:text-sm",
                            isRewound ? "text-wafuu-shu" : "text-wafuu-sumi",
                        )}
                    >
                        {currentPly}/{totalPly}
                    </output>
                )}
            </div>
            <MobileNavButton
                title={t("match.kifuNavigation.nextButton")}
                onClick={onForward}
                disabled={disabled}
                atEnd={!canGoForward}
            >
                <NextIcon className="h-5 w-5" />
            </MobileNavButton>
            <MobileNavButton
                title={t("match.kifuNavigation.forwardTenButton")}
                onClick={onForwardTen}
                disabled={disabled}
                atEnd={!canGoForward}
            >
                <ForwardTenIcon className="h-5 w-5" />
            </MobileNavButton>
            <MobileNavButton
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
