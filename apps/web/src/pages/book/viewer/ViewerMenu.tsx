import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { Popover, PopoverContent, PopoverTrigger } from "@shogi/ui/primitives/popover";
import { Spinner } from "@shogi/ui/primitives/spinner";
import { useRouter } from "@tanstack/react-router";
import { cutBlock } from "../cut/block";
import type { BookExport } from "../export/useBookExport";
import { searchFor } from "../link";
import { SAMPLE_ID } from "../sample";
import { BAND_BUTTON_CLASS } from "./band";
import { useBookViewer } from "./context";
import { type MenuItem, MenuList } from "./MenuList";
import { MoreIcon } from "./MoreIcon";
import { useMenu } from "./useMenu";

interface ViewerMenuProps {
    exporting: Pick<BookExport, "unsaved" | "percent">;
    onEvaluators: () => void;
    onAbout: () => void;
    onHelp: () => void;
}

/** ⋯ のメニュー。 */
export function ViewerMenu({ exporting, onEvaluators, onAbout, onHelp }: ViewerMenuProps) {
    const viewer = useBookViewer();
    const { actions, book, layout, view } = viewer;
    const { buildLocation } = useRouter();
    const { open, setOpen, trigger, pick, onCloseAutoFocus } = useMenu();
    const phone = layout.kind === "phone";
    const { unsaved, percent } = exporting;
    const exportLabel = unsaved
        ? t("bookPage.export.saveResult")
        : percent === null
          ? t("bookPage.added.menuItem")
          : t("bookPage.export.progress", { n: percent });
    /** URL への書き込みは手送りより遅れるので、いま見ている局面から作る。 */
    async function share() {
        const search = searchFor({ ...view, panel: "moves" }, book.id);
        const { searchStr } = buildLocation({ to: "/book", search });
        const url = new URL(`/book${searchStr}`, window.location.origin);
        const message = await navigator.clipboard.writeText(url.href).then(
            () => t("common.shareLinkCopied"),
            () => t("common.shareLinkCopyError"),
        );
        actions.notify({ message });
    }
    // 手元の定跡と渡した棋譜は、URL だけではほかの端末で開けない。
    const isShareable = book.id === SAMPLE_ID && !view.given;
    const groups: MenuItem[][] = [
        [
            { label: t("bookPage.viewer.flip"), onSelect: actions.flip },
            ...(isShareable
                ? [{ label: t("games.detail.copyShareLinkButton"), onSelect: () => void share() }]
                : []),
        ],
        [
            { label: exportLabel, onSelect: () => actions.setPanel("added") },
            {
                label: t("bookPage.viewer.cut"),
                blocked: cutBlock(viewer),
                onSelect: () => actions.setPanel("cut"),
            },
        ],
        [{ label: t("bookPage.evaluator.title"), onSelect: onEvaluators }],
        [
            { label: t("bookPage.viewer.openOther"), onSelect: actions.closeBook },
            { label: t("bookPage.viewer.about"), onSelect: onAbout },
            // キーの無い端末には、書くことが無い。
            ...(phone ? [] : [{ label: t("bookPage.viewer.help"), onSelect: onHelp }]),
        ],
    ];

    return (
        <Popover modal open={open} onOpenChange={setOpen}>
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
                {unsaved && phone && view.panel !== "added" && (
                    <span className="absolute top-1 right-1 size-2 rounded-full bg-wafuu-shu" />
                )}
            </PopoverTrigger>
            <PopoverContent align="end" className="w-56 p-1" onCloseAutoFocus={onCloseAutoFocus}>
                <MenuList groups={groups} pick={pick} />
            </PopoverContent>
        </Popover>
    );
}
