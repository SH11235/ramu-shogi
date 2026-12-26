import { t } from "@shogi/i18n";
import { Popover, PopoverContent, PopoverTrigger } from "@shogi/ui/primitives/popover";
import { useState } from "react";
import { MoreIcon } from "../viewer/MoreIcon";

interface AddedMenuProps {
    items: { label: string; disabled: boolean; onSelect: () => void }[];
}

export function AddedMenu({ items }: AddedMenuProps) {
    const [open, setOpen] = useState(false);
    const label = t("bookPage.added.menu");
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
                aria-label={label}
                className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-md text-wafuu-sumi hover:bg-muted/60 focus-visible:outline-none focus-visible:focus-ring"
            >
                <MoreIcon />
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
