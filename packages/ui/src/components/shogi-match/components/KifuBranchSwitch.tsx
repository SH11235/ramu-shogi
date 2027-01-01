import { t } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";
import { useRef, useState } from "react";
import { ChevronIcon } from "../../chevron-icon";
import { Popover, PopoverContent, PopoverTrigger } from "../../popover";
import { handleMenuKeyDown } from "../utils/menuKeyNavigation";

function BranchPosition({ current, count }: { current: number; count: number }): ReactElement {
    return (
        <>
            <span>{t("match.kifuNavigation.branchesButton")}</span>
            <span className="text-wafuu-shu font-medium tabular-nums">
                {current}/{count}
            </span>
            <ChevronIcon />
        </>
    );
}

/** 棋譜の中でいちばん多い分岐の数で幅を取り、切り替えが出入りしても隣のタブを動かさない。 */
export function KifuBranchSwitchSlot({
    maxCount,
    children,
}: {
    maxCount: number;
    children?: ReactNode;
}): ReactElement {
    return (
        <div className="grid h-8 shrink-0 items-center justify-items-end">
            <div
                aria-hidden="true"
                className="invisible col-start-1 row-start-1 flex items-center gap-1 whitespace-nowrap border px-2 text-xs"
            >
                <BranchPosition current={maxCount} count={maxCount} />
            </div>
            <div className="col-start-1 row-start-1">{children}</div>
        </div>
    );
}

/** いまの手で手順が分かれているときに、進む手順を選ぶボタンとメニュー。 */
export function KifuBranchSwitch({
    currentIndex,
    count,
    onSwitch,
    onPromoteToMain,
    disabled = false,
}: {
    currentIndex: number;
    count: number;
    onSwitch: (index: number) => void;
    /** いまの手順を本譜に昇格する */
    onPromoteToMain?: () => void;
    disabled?: boolean;
}): ReactElement {
    const [open, setOpen] = useState(false);
    if (disabled && open) setOpen(false);
    const menuRef = useRef<HTMLDivElement>(null);
    const select = (index: number) => {
        onSwitch(index);
        setOpen(false);
    };
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <button
                    type="button"
                    disabled={disabled}
                    title={t("match.kifuNavigation.currentBranchButton", {
                        current: currentIndex + 1,
                        count: count,
                    })}
                    className={`
                                        px-2 h-7 flex shrink-0 items-center gap-1 whitespace-nowrap
                                        rounded border border-border bg-background
                                        text-wafuu-sumi text-xs
                                        transition-colors duration-150
                                        ${disabled ? "opacity-40 cursor-not-allowed" : "hover:bg-muted/60 cursor-pointer"}
                                    `}
                >
                    <BranchPosition current={currentIndex + 1} count={count} />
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
                    menuRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
                }}
            >
                <div
                    ref={menuRef}
                    className="flex flex-col"
                    role="menu"
                    aria-label={t("match.kifuNavigation.selectBranchLabel")}
                    onKeyDown={(event) =>
                        handleMenuKeyDown(event, {
                            itemSelector: '[role^="menuitem"]',
                            onClose: () => setOpen(false),
                        })
                    }
                >
                    {Array.from({ length: count }, (_, i) => i).map((index) => (
                        <button
                            type="button"
                            key={index}
                            onClick={() => select(index)}
                            role="menuitemradio"
                            tabIndex={-1}
                            aria-checked={index === currentIndex}
                            className={`
                                                w-full px-3 py-1.5 text-left text-xs
                                                transition-colors duration-150
                                                focus-visible:outline-none focus-visible:bg-accent
                                                ${
                                                    index === currentIndex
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
                    ))}
                    {/* メインに昇格ボタン（メイン以外の分岐を選択中の場合） */}
                    {currentIndex > 0 && onPromoteToMain && (
                        <>
                            <div className="border-t border-border my-1" aria-hidden="true" />
                            <button
                                type="button"
                                onClick={() => {
                                    onPromoteToMain();
                                    setOpen(false);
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
    );
}
