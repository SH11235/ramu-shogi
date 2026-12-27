import { t } from "@shogi/i18n";
import { ChevronIcon } from "@shogi/ui/components/chevron-icon";
import { Button } from "@shogi/ui/primitives/button";
import { Popover, PopoverContent, PopoverTrigger } from "@shogi/ui/primitives/popover";
import { useState } from "react";

interface AddedMenuProps {
    items: { label: string; disabled: boolean; onSelect: () => void }[];
}

export function AddedMenu({ items }: AddedMenuProps) {
    const [open, setOpen] = useState(false);
    const label = t("bookPage.added.menu");
    return (
        <Popover modal open={open} onOpenChange={setOpen}>
            {/* 画面の右上にも同じ形の ⋯ があるので、こちらは字にする。 */}
            <PopoverTrigger asChild>
                <Button variant="outline" className="shrink-0 gap-1 pe-2.5">
                    {label}
                    <ChevronIcon className="opacity-100" />
                </Button>
            </PopoverTrigger>
            <PopoverContent align="end" aria-label={label} className="w-60 p-1">
                {items.map(({ label: name, disabled, onSelect }) => (
                    <button
                        type="button"
                        key={name}
                        disabled={disabled}
                        className="flex min-h-10 w-full items-center rounded-md px-3 text-left text-sm text-wafuu-sumi enabled:cursor-pointer enabled:hover:bg-muted/50 focus-visible:focus-ring-inset disabled:opacity-50"
                        onClick={() => {
                            setOpen(false);
                            onSelect();
                        }}
                    >
                        {name}
                    </button>
                ))}
            </PopoverContent>
        </Popover>
    );
}
