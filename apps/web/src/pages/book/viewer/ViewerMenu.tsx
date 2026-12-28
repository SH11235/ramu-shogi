import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { Popover, PopoverContent, PopoverTrigger } from "@shogi/ui/primitives/popover";
import { Spinner } from "@shogi/ui/primitives/spinner";
import { useRouter } from "@tanstack/react-router";
import { cutBlock } from "../cut/block";
import type { BookExport } from "../export/useBookExport";
import { isShared, sharedSearch } from "../link";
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
    const { actions, layout, view } = viewer;
    const { buildLocation } = useRouter();
    const { open, setOpen, trigger, pick, onCloseAutoFocus } = useMenu();
    const phone = layout.kind === "phone";
    const { unsaved, percent } = exporting;
    // 幅のある画面では、題の横のボタンが書き出しの様子を言うので、項目の名前は替えない。
    const exportLabel =
        phone && unsaved
            ? t("bookPage.export.saveResult")
            : phone && percent !== null
              ? t("bookPage.export.progress", { n: percent })
              : t("bookPage.added.menuItem");
    async function share() {
        // URL への書き込みは手送りより遅れるので、いま見ている局面から作る。
        const { searchStr } = buildLocation({ to: "/book", search: await sharedSearch(viewer) });
        const url = new URL(`/book${searchStr}`, window.location.origin);
        const message = await navigator.clipboard.writeText(url.href).then(
            () => t("common.shareLinkCopied"),
            () => t("common.shareLinkCopyError"),
        );
        actions.notify({ message });
    }
    const groups: MenuItem[][] = [
        [
            { label: t("bookPage.viewer.flip"), onSelect: actions.flip },
            { label: exportLabel, onSelect: () => actions.setPanel("added") },
            { label: t("bookPage.evaluator.title"), onSelect: onEvaluators },
        ],
        [
            { label: t("bookPage.viewer.about"), onSelect: onAbout },
            // キーの無い端末には、書くことが無い。
            ...(phone ? [] : [{ label: t("bookPage.viewer.help"), onSelect: onHelp }]),
        ],
        // 局面によって出ないものは、ほかの項目を動かさないように下に置く。
        [
            ...(cutBlock(viewer) === null
                ? [{ label: t("bookPage.viewer.cut"), onSelect: () => actions.setPanel("cut") }]
                : []),
            ...(isShared(viewer)
                ? [
                      {
                          label: t("games.detail.copyShareLinkButton"),
                          onSelect: () => void share(),
                      },
                  ]
                : []),
        ],
    ].filter((items) => items.length > 0);

    return (
        <Popover modal open={open} onOpenChange={setOpen}>
            <PopoverTrigger
                ref={trigger}
                aria-label={
                    phone && unsaved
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
