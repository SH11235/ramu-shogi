import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { Popover, PopoverContent, PopoverTrigger } from "@shogi/ui/primitives/popover";
import { useRef, useState } from "react";
import { MoreIcon } from "../viewer/MoreIcon";

interface RowMenuProps {
    /** どの定跡の操作か。読み上げに使う。 */
    name: string;
    /** `trigger` は、開いた画面を閉じたときにフォーカスを戻すボタン。 */
    items: {
        label: string;
        disabled?: boolean;
        onSelect: (trigger: HTMLButtonElement | null) => void;
    }[];
    className?: string;
}

export function RowMenu({ name, items, className }: RowMenuProps) {
    const [open, setOpen] = useState(false);
    const trigger = useRef<HTMLButtonElement>(null);
    const label = t("bookPage.open.menu", { name });
    return (
        <Popover modal open={open} onOpenChange={setOpen}>
            <PopoverTrigger
                ref={trigger}
                aria-label={label}
                className={cn(
                    "flex size-10 shrink-0 items-center justify-center rounded-md text-wafuu-sumi-light transition-colors hover:bg-muted/60 hover:text-wafuu-sumi focus-visible:focus-ring",
                    className,
                )}
            >
                <MoreIcon />
            </PopoverTrigger>
            <PopoverContent align="end" aria-label={label} className="w-52 p-1">
                <ul>
                    {items.map((item) => (
                        <li key={item.label}>
                            <button
                                type="button"
                                disabled={item.disabled}
                                className="flex min-h-10 w-full items-center rounded-md px-3 text-left text-sm text-wafuu-sumi transition-colors hover:bg-muted/50 focus-visible:focus-ring disabled:pointer-events-none disabled:opacity-50"
                                onClick={() => {
                                    setOpen(false);
                                    item.onSelect(trigger.current);
                                }}
                            >
                                {item.label}
                            </button>
                        </li>
                    ))}
                </ul>
            </PopoverContent>
        </Popover>
    );
}
