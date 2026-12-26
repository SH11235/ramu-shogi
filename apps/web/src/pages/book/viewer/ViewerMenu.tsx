import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { Popover, PopoverContent, PopoverTrigger } from "@shogi/ui/primitives/popover";
import { Spinner } from "@shogi/ui/primitives/spinner";
import { BAND_BUTTON_CLASS } from "./band";
import { useBookViewer } from "./context";
import type { BookEntry } from "./entries";
import { MoreIcon } from "./MoreIcon";
import { useMenu } from "./useMenu";
import { useWaysBack } from "./useWaysBack";

interface MenuItem {
    label: string;
    usageAction?: string;
    onSelect: () => void;
}

interface ViewerMenuProps {
    /** 表題の行に出ていない入口。 */
    entries: readonly BookEntry[];
    /** 進んでいる書き出しの割合。 */
    exporting: number | null;
    onAbout: () => void;
    onHelp: () => void;
}

/** ⋯ のメニュー。 */
export function ViewerMenu({ entries, exporting, onAbout, onHelp }: ViewerMenuProps) {
    const { actions, layout } = useBookViewer();
    const { open, setOpen, trigger, pick, onCloseAutoFocus } = useMenu();
    const ways = useWaysBack();
    const phone = layout.kind === "phone";
    const groups: MenuItem[][] = [
        [
            // 幅が足りないと、帰り道は 1 つしか表に出ない。
            ...(layout.kind === "wide" ? [] : ways.slice(1)),
            ...entries,
            { label: t("bookPage.viewer.flip"), onSelect: actions.flip },
        ],
        [
            { label: t("bookPage.viewer.added"), onSelect: () => actions.setPanel("added") },
            {
                label:
                    exporting === null
                        ? t("bookPage.viewer.export")
                        : t("bookPage.export.progress", { n: exporting }),
                onSelect: () => actions.setPanel("export"),
            },
            { label: t("bookPage.viewer.cut"), onSelect: () => actions.setPanel("cut") },
        ],
        [
            { label: t("bookPage.viewer.openOther"), onSelect: actions.closeBook },
            { label: t("bookPage.viewer.about"), onSelect: onAbout },
            { label: t("bookPage.viewer.help"), onSelect: onHelp },
        ],
    ];

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
                ref={trigger}
                aria-label={t("bookPage.viewer.menu")}
                className={cn(
                    "relative flex shrink-0 cursor-pointer items-center justify-center rounded-md border border-input bg-background text-wafuu-sumi hover:bg-muted/50 focus-visible:focus-ring",
                    phone ? `h-9 w-10 ${BAND_BUTTON_CLASS}` : "size-10",
                )}
            >
                <MoreIcon />
                {exporting !== null && phone && (
                    <Spinner
                        size="sm"
                        className="absolute top-0.5 right-0.5 size-3 text-wafuu-sumi"
                    />
                )}
            </PopoverTrigger>
            <PopoverContent align="end" className="w-56 p-1" onCloseAutoFocus={onCloseAutoFocus}>
                {groups.map((items, i) => (
                    <div
                        key={items[0].label}
                        className={cn(i > 0 && "mt-1 border-t border-border pt-1")}
                    >
                        {items.map(({ label, usageAction, onSelect }) => (
                            <button
                                type="button"
                                key={label}
                                data-usage-action={usageAction}
                                className="flex min-h-10 w-full cursor-pointer items-center rounded-md px-3 text-left text-sm text-wafuu-sumi hover:bg-muted/50 focus-visible:focus-ring-inset"
                                onClick={() => pick(onSelect)}
                            >
                                {label}
                            </button>
                        ))}
                    </div>
                ))}
            </PopoverContent>
        </Popover>
    );
}
