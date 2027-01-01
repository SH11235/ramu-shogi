import { t } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";
import { useRef, useState } from "react";
import { ChevronIcon } from "../../chevron-icon";
import { Popover, PopoverContent, PopoverTrigger } from "../../popover";
import type { MoveChoice } from "../utils/branchTreeUtils";
import { handleMenuKeyDown } from "../utils/menuKeyNavigation";

function OtherMoves({ count }: { count: number }): ReactElement {
    return (
        <>
            <span>{t("match.kifuNavigation.otherMovesButton")}</span>
            <span className="text-wafuu-shu font-medium tabular-nums">{count}</span>
            <ChevronIcon />
        </>
    );
}

/** 棋譜の中でいちばん多い手の数で幅を取り、切り替えが出入りしても隣のタブを動かさない。 */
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
                <OtherMoves count={maxCount - 1} />
            </div>
            <div className="col-start-1 row-start-1">{children}</div>
        </div>
    );
}

/** 同じ局面から指された手が複数あるときに、どの手を見るかを選ぶボタンとメニュー。 */
export function KifuBranchSwitch({
    ply,
    choices,
    currentIndex,
    onSwitch,
    onPromoteToMain,
    disabled = false,
}: {
    ply: number;
    choices: MoveChoice[];
    currentIndex: number;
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
                    title={t("match.kifuNavigation.selectMoveLabel", { ply })}
                    className={`
                                        px-2 h-7 flex shrink-0 items-center gap-1 whitespace-nowrap
                                        rounded border border-border bg-background
                                        text-wafuu-sumi text-xs
                                        transition-colors duration-150
                                        ${disabled ? "opacity-40 cursor-not-allowed" : "hover:bg-muted/60 cursor-pointer"}
                                    `}
                >
                    <OtherMoves count={choices.length - 1} />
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
                <p
                    aria-hidden="true"
                    className="whitespace-nowrap border-b border-border px-3 py-1.5 text-xs text-wafuu-sumi-light"
                >
                    {t("match.kifuNavigation.selectMoveLabel", { ply })}
                </p>
                <div
                    ref={menuRef}
                    className="flex flex-col"
                    role="menu"
                    aria-label={t("match.kifuNavigation.selectMoveLabel", { ply })}
                    onKeyDown={(event) =>
                        handleMenuKeyDown(event, {
                            itemSelector: '[role^="menuitem"]',
                            onClose: () => setOpen(false),
                        })
                    }
                >
                    {choices.map((choice, index) => (
                        <button
                            type="button"
                            key={choice.nodeId}
                            onClick={() => select(index)}
                            role="menuitemradio"
                            tabIndex={-1}
                            aria-checked={index === currentIndex}
                            className={`
                                                flex w-full items-baseline justify-between gap-4 whitespace-nowrap
                                                px-3 py-1.5 text-left text-xs transition-colors duration-150
                                                focus-visible:focus-ring-inset
                                                ${
                                                    index === currentIndex
                                                        ? "bg-wafuu-kin/30 font-semibold"
                                                        : "hover:bg-muted"
                                                }
                                            `}
                        >
                            <span>{choice.displayText}</span>
                            <span className="text-wafuu-sumi-light font-normal">
                                {t(
                                    choice.isMainLine
                                        ? "match.kifuView.mainLineTab"
                                        : "match.kifuNavigation.variationTag",
                                )}
                            </span>
                        </button>
                    ))}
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
                                className="w-full px-3 py-1.5 text-left text-xs text-wafuu-shu hover:bg-muted focus-visible:focus-ring-inset transition-colors duration-150"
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
