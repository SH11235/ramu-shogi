import { cn } from "@shogi/design-system";

export interface MenuItem {
    label: string;
    /** いま選んでいるもの。 */
    current?: boolean;
    usageAction?: string;
    /** 押せない理由。 */
    blocked?: string | null;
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
            {items.map(({ label, current = false, usageAction, blocked, onSelect }) => (
                <button
                    type="button"
                    key={label}
                    aria-current={current || undefined}
                    data-usage-action={usageAction}
                    disabled={Boolean(blocked)}
                    className={cn(
                        "flex min-h-10 w-full flex-col justify-center rounded-md px-3 py-1 text-left text-sm text-wafuu-sumi enabled:cursor-pointer enabled:hover:bg-muted/50 focus-visible:focus-ring-inset disabled:text-wafuu-sumi-light",
                        current && "bg-wafuu-washi-warm font-semibold",
                    )}
                    onClick={() => pick(onSelect)}
                >
                    {label}
                    {blocked && <span className="text-xs [word-break:auto-phrase]">{blocked}</span>}
                </button>
            ))}
        </div>
    ));
}
