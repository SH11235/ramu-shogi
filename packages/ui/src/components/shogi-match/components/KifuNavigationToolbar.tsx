import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { ChevronIcon } from "../../chevron-icon";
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
 * 前へ/次へ/最初へ/最後へのナビゲーションボタンと
 * 分岐切替機能を提供する
 */

import type { ReactElement } from "react";
import { useRef, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "../../popover";
import { handleMenuKeyDown } from "../utils/menuKeyNavigation";

export const KIFU_NAV_STEP_TEN = 10;

interface BranchInfo {
    hasBranches: boolean;
    currentIndex: number;
    count: number;
    onSwitch: (index: number) => void;
    /** メインラインに昇格 */
    onPromoteToMain?: () => void;
}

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
    /** 分岐情報 */
    branchInfo?: BranchInfo;
    /** 分岐のある棋譜か。分岐の無い手でも切り替えの行の高さを取り、手を送っても下の一覧を動かさない。 */
    reserveBranchRow?: boolean;
    /** 巻き戻し中か */
    isRewound?: boolean;
    /** 進む操作が可能か（現在ノードに子がある） */
    canGoForward?: boolean;
    /**
     * "large": 押しやすい大きさのボタンで、欄の幅いっぱいに並べる（終局後の振り返りなど、主な操作にするとき）。
     */
    size?: "default" | "large";
    className?: string;
}

/**
 * ナビゲーションボタン
 */
function NavButton({
    onClick,
    disabled,
    title,
    large = false,
    step = false,
    className,
    children,
}: {
    onClick: () => void;
    disabled?: boolean;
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
            onClick={onClick}
            disabled={disabled}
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
                "inline-flex touch-manipulation items-center justify-center rounded-md border border-border bg-background text-wafuu-sumi transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                disabled ? "cursor-not-allowed opacity-40" : "hover:bg-muted/60 active:bg-muted",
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
    branchInfo,
    reserveBranchRow = false,
    isRewound = false,
    canGoForward: canGoForwardProp,
    size = "default",
    className,
}: KifuNavigationToolbarProps): ReactElement {
    const large = size === "large";
    const [showBranchMenu, setShowBranchMenu] = useState(false);
    const branchMenuRef = useRef<HTMLDivElement>(null);

    const canGoBack = currentPly > 0;
    // canGoForward: propsで明示されていればそれを使用、そうでなければ従来の計算
    const canGoForward = canGoForwardProp ?? currentPly < totalPly;

    const handleBranchSelect = (index: number) => {
        branchInfo?.onSwitch(index);
        setShowBranchMenu(false);
    };

    return (
        <div className={cn("flex w-full flex-col gap-1", className)}>
            <div
                className={cn(
                    "flex items-center",
                    // 棋譜の欄は 284px まで狭くなるので、間は欄の幅に合わせて 6px から 2px まで詰める。
                    large ? "gap-2" : "gap-[clamp(2px,6%-15px,6px)]",
                )}
            >
                {/* 最初へ */}
                <NavButton
                    onClick={onToStart}
                    disabled={disabled || !canGoBack}
                    title={t("match.kifuNavigation.firstButton")}
                    large={large}
                >
                    <FirstIcon className={large ? "h-5 w-5" : undefined} />
                </NavButton>
                {onBackTen && (
                    <NavButton
                        onClick={onBackTen}
                        disabled={disabled || !canGoBack}
                        title={t("match.kifuNavigation.backTenButton")}
                        large={large}
                    >
                        <BackTenIcon className={large ? undefined : "h-[14px] w-[26px]"} />
                    </NavButton>
                )}
                {/* 1手戻る */}
                <NavButton
                    onClick={onBack}
                    disabled={disabled || !canGoBack}
                    title={t("match.kifuNavigation.previousButton")}
                    large={large}
                    step
                    className={onBackTen && (large ? "ms-3" : "ms-1.5")}
                >
                    <PrevIcon className={large ? "h-5 w-5" : undefined} />
                </NavButton>

                {/* 狭い欄でも 1 行に収まるよう数字だけにし、単位は読み上げに渡す。桁が変わっても
                    ボタンが動かないよう、最大の桁数の幅を取っておく。 */}
                <output
                    aria-label={t("match.kifuNavigation.moveProgress", {
                        current: currentPly,
                        total: totalPly,
                    })}
                    className={cn(
                        "shrink-0 whitespace-nowrap text-center font-mono text-sm font-medium tabular-nums",
                        large ? "min-w-16" : "grow",
                        isRewound ? "text-wafuu-shu" : "text-wafuu-sumi",
                    )}
                    style={large ? undefined : { minWidth: `${String(totalPly).length * 2 + 1}ch` }}
                >
                    {currentPly}/{totalPly}
                </output>

                {/* 1手進む */}
                <NavButton
                    onClick={onForward}
                    disabled={disabled || !canGoForward}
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
                        disabled={disabled || !canGoForward}
                        title={t("match.kifuNavigation.forwardTenButton")}
                        large={large}
                    >
                        <ForwardTenIcon className={large ? undefined : "h-[14px] w-[26px]"} />
                    </NavButton>
                )}
                {/* 最後へ */}
                <NavButton
                    onClick={onToEnd}
                    disabled={disabled || !canGoForward}
                    title={t("match.kifuNavigation.lastButton")}
                    large={large}
                >
                    <LastIcon className={large ? "h-5 w-5" : undefined} />
                </NavButton>
            </div>
            {/* 分岐の切り替え。手送りと同じ行に出すと、分岐のある手でだけボタンの位置がずれ、続けて押した
                指が「最後へ」に当たる。 */}
            {(reserveBranchRow || branchInfo?.hasBranches) && (
                <div className="flex h-8 justify-end">
                    {branchInfo?.hasBranches && (
                        <Popover open={showBranchMenu} onOpenChange={setShowBranchMenu}>
                            <PopoverTrigger asChild>
                                <button
                                    type="button"
                                    disabled={disabled}
                                    title={t("match.kifuNavigation.currentBranchButton", {
                                        current: branchInfo.currentIndex + 1,
                                        count: branchInfo.count,
                                    })}
                                    className={`
                                        px-2 h-8 flex shrink-0 items-center gap-1 whitespace-nowrap
                                        rounded border border-border bg-background
                                        text-wafuu-sumi text-xs
                                        transition-colors duration-150
                                        ${disabled ? "opacity-40 cursor-not-allowed" : "hover:bg-muted/60 cursor-pointer"}
                                    `}
                                >
                                    <span>{t("match.kifuNavigation.branchesButton")}</span>
                                    <span className="text-wafuu-shu font-medium">
                                        {branchInfo.currentIndex + 1}/{branchInfo.count}
                                    </span>
                                    <ChevronIcon />
                                </button>
                            </PopoverTrigger>
                            <PopoverContent
                                side="bottom"
                                align="end"
                                sideOffset={4}
                                className="w-auto max-h-[var(--radix-popover-content-available-height)] min-w-[100px] overflow-y-auto p-0"
                                // 先頭ではなく今の分岐から矢印キーで動けるようにする
                                onOpenAutoFocus={(event) => {
                                    event.preventDefault();
                                    branchMenuRef.current
                                        ?.querySelector<HTMLElement>('[aria-checked="true"]')
                                        ?.focus();
                                }}
                            >
                                <div
                                    ref={branchMenuRef}
                                    className="flex flex-col"
                                    role="menu"
                                    aria-label={t("match.kifuNavigation.selectBranchLabel")}
                                    onKeyDown={(event) =>
                                        handleMenuKeyDown(event, {
                                            itemSelector: '[role^="menuitem"]',
                                            onClose: () => setShowBranchMenu(false),
                                        })
                                    }
                                >
                                    {Array.from({ length: branchInfo.count }, (_, i) => i).map(
                                        (index) => (
                                            <button
                                                type="button"
                                                key={index}
                                                onClick={() => handleBranchSelect(index)}
                                                role="menuitemradio"
                                                tabIndex={-1}
                                                aria-checked={index === branchInfo.currentIndex}
                                                className={`
                                                w-full px-3 py-1.5 text-left text-xs
                                                transition-colors duration-150
                                                focus-visible:outline-none focus-visible:bg-accent
                                                ${
                                                    index === branchInfo.currentIndex
                                                        ? "bg-accent font-medium"
                                                        : "hover:bg-accent/50"
                                                }
                                            `}
                                            >
                                                {t("match.kifuNavigation.variationButton", {
                                                    index: index + 1,
                                                })}
                                                {index === 0 && (
                                                    <span className="ml-1 text-xs text-wafuu-sumi-light">
                                                        {t("match.kifuNavigation.mainLineSuffix")}
                                                    </span>
                                                )}
                                            </button>
                                        ),
                                    )}
                                    {/* メインに昇格ボタン（メイン以外の分岐を選択中の場合） */}
                                    {branchInfo.currentIndex > 0 && branchInfo.onPromoteToMain && (
                                        <>
                                            <div
                                                className="border-t border-border my-1"
                                                aria-hidden="true"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    branchInfo.onPromoteToMain?.();
                                                    setShowBranchMenu(false);
                                                }}
                                                role="menuitem"
                                                tabIndex={-1}
                                                className="w-full px-3 py-1.5 text-left text-xs text-wafuu-shu hover:bg-accent/50 focus-visible:outline-none focus-visible:bg-accent/50 transition-colors duration-150"
                                            >
                                                {t("match.kifuNavigation.promoteBranchButton")}
                                            </button>
                                        </>
                                    )}
                                </div>
                            </PopoverContent>
                        </Popover>
                    )}
                </div>
            )}
        </div>
    );
}
