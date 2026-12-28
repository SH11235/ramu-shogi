import { cn } from "@shogi/design-system";

export interface MenuItem {
    label: string;
    /** いま選んでいるもの。 */
    current?: boolean;
    usageAction?: string;
    onSelect: () => void;
}

interface MenuListProps {
    /** 間に線を引くまとまり。 */
    groups: readonly (readonly MenuItem[])[];
    /** メニューを閉じてから `onSelect` を呼ぶ。 */
    pick: (onSelect: () => void) => void;
}

/** 表題の行から開くメニューの中身。 */
export function MenuList({ groups, pick }: MenuListProps) {
    return groups.map((items, i) => (
        <div key={items[0].label} className={cn(i > 0 && "mt-1 border-t border-border pt-1")}>
            {items.map(({ label, current = false, usageAction, onSelect }) => (
                <button
                    type="button"
                    key={label}
                    aria-current={current || undefined}
                    data-usage-action={usageAction}
                    className={cn(
                        "flex min-h-10 w-full cursor-pointer items-center rounded-md px-3 py-1 text-left text-sm text-wafuu-sumi hover:bg-muted/50 focus-visible:focus-ring-inset",
                        current && "bg-wafuu-washi-warm font-semibold",
                    )}
                    onClick={() => pick(onSelect)}
                >
                    {label}
                </button>
            ))}
        </div>
    ));
}
