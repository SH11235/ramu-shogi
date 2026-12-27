import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { Popover, PopoverContent, PopoverTrigger } from "@shogi/ui/primitives/popover";
import { Spinner } from "@shogi/ui/primitives/spinner";
import { cutBlock } from "../cut/block";
import type { BookExport } from "../export/useBookExport";
import { BAND_BUTTON_CLASS } from "./band";
import { useBookViewer } from "./context";
import type { BookEntry } from "./entries";
import { MoreIcon } from "./MoreIcon";
import { useMenu } from "./useMenu";
import { useWaysBack } from "./useWaysBack";

interface MenuItem {
    label: string;
    usageAction?: string;
    /** 押せない理由。 */
    blocked?: string | null;
    onSelect: () => void;
}

interface ViewerMenuProps {
    /** 表題の行に出ていない入口。 */
    entries: readonly BookEntry[];
    exporting: Pick<BookExport, "unsaved" | "percent">;
    onAbout: () => void;
    onHelp: () => void;
}

/** ⋯ のメニュー。 */
export function ViewerMenu({ entries, exporting, onAbout, onHelp }: ViewerMenuProps) {
    const viewer = useBookViewer();
    const { actions, layout } = viewer;
    const { open, setOpen, trigger, pick, onCloseAutoFocus } = useMenu();
    const ways = useWaysBack();
    const phone = layout.kind === "phone";
    const { unsaved, percent } = exporting;
    const exportLabel = unsaved
        ? t("bookPage.export.saveResult")
        : percent === null
          ? t("bookPage.added.menuItem")
          : t("bookPage.export.progress", { n: percent });
    const groups: MenuItem[][] = [
        [
            // 幅が足りないと、帰り道は 1 つしか表に出ない。
            ...(layout.kind === "wide" ? [] : ways.slice(1)),
            ...entries,
            { label: t("bookPage.viewer.flip"), onSelect: actions.flip },
        ],
        [
            { label: exportLabel, onSelect: () => actions.setPanel("added") },
            {
                label: t("bookPage.viewer.cut"),
                blocked: cutBlock(viewer),
                onSelect: () => actions.setPanel("cut"),
            },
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
                aria-label={
                    unsaved
                        ? `${t("bookPage.viewer.menu")} ${exportLabel}`
                        : t("bookPage.viewer.menu")
                }
                className={cn(
                    "relative flex shrink-0 cursor-pointer items-center justify-center rounded-md border border-input bg-background text-wafuu-sumi hover:bg-muted/50 focus-visible:focus-ring",
                    phone ? `h-9 w-10 ${BAND_BUTTON_CLASS}` : "size-10",
                )}
            >
                <MoreIcon />
                {percent !== null && phone && (
                    <Spinner
                        size="sm"
                        className="absolute top-0.5 right-0.5 size-3 text-wafuu-sumi"
                    />
                )}
                {unsaved && phone && (
                    <span className="absolute top-1 right-1 size-2 rounded-full bg-wafuu-shu" />
                )}
            </PopoverTrigger>
            <PopoverContent align="end" className="w-56 p-1" onCloseAutoFocus={onCloseAutoFocus}>
                {groups.map((items, i) => (
                    <div
                        key={items[0].label}
                        className={cn(i > 0 && "mt-1 border-t border-border pt-1")}
                    >
                        {items.map(({ label, usageAction, blocked, onSelect }) => (
                            <button
                                type="button"
                                key={label}
                                data-usage-action={usageAction}
                                disabled={Boolean(blocked)}
                                className="flex min-h-10 w-full flex-col justify-center rounded-md px-3 py-1 text-left text-sm text-wafuu-sumi enabled:cursor-pointer enabled:hover:bg-muted/50 focus-visible:focus-ring-inset disabled:text-wafuu-sumi-light"
                                onClick={() => pick(onSelect)}
                            >
                                {label}
                                {blocked && <span className="text-xs">{blocked}</span>}
                            </button>
                        ))}
                    </div>
                ))}
            </PopoverContent>
        </Popover>
    );
}
