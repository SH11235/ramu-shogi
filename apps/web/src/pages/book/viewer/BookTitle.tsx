import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { ChevronIcon } from "@shogi/ui/components/chevron-icon";
import { PAGE_TITLE_CLASS, SECTION_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import { Popover, PopoverContent, PopoverTrigger } from "@shogi/ui/primitives/popover";
import { useState } from "react";
import { bookName, openingName } from "../open/text";
import { hirateLine, openingOf, SAMPLE_ID, SAMPLE_OPENINGS, sampleLine } from "../sample";
import { onKifu } from "../view";
import { useBookViewer } from "./context";
import { MenuList } from "./MenuList";
import { useMenu } from "./useMenu";
import { startName } from "./values";

/** 見ているものの名前。見本の定跡では、押すと戦型を選べる。 */
export function BookTitle() {
    const { book, view, layout, actions } = useBookViewer();
    const { open, setOpen, trigger, pick, onCloseAutoFocus } = useMenu();
    const { line, from, kifu } = view;
    const isSample = book.id === SAMPLE_ID;
    // 途中で分かれると、手順だけからは何を開いたのか分からなくなるので、開いた戦型を覚えておく。
    const [opened, setOpened] = useState(() => openingOf(line));
    const opening = line.moves.length === 0 ? undefined : (openingOf(line) ?? opened);
    if (from === "book" && opening !== opened) setOpened(opening);

    const className = cn(
        layout.kind === "phone" ? SECTION_TITLE_CLASS : PAGE_TITLE_CLASS,
        "min-w-0 truncate text-nowrap",
    );
    const given = kifu && onKifu(view);
    if (given || !isSample || from !== "book") {
        let name = bookName(book);
        if (given) {
            name = kifu.names
                ? t("bookPage.viewer.versus", {
                      sente: kifu.names[0] || t("common.senteLabel"),
                      gote: kifu.names[1] || t("common.goteLabel"),
                  })
                : t("bookPage.viewer.record");
        } else if (from === "image" || from === "placed" || from === "pasted") {
            name = startName(from);
        }
        return <h1 className={className}>{name}</h1>;
    }

    const openLine = (chosen: typeof line) =>
        actions.open(chosen, "book", { ply: chosen.startPly + chosen.moves.length });
    return (
        <h1 className="min-w-0">
            <Popover open={open} onOpenChange={setOpen}>
                <PopoverTrigger
                    ref={trigger}
                    className={cn(
                        className,
                        "flex h-10 max-w-full cursor-pointer items-center gap-1 rounded-md pe-1 hover:bg-muted/50 focus-visible:focus-ring",
                    )}
                >
                    <span className="truncate">{openingName(opening)}</span>
                    <ChevronIcon className="opacity-100" />
                </PopoverTrigger>
                <PopoverContent
                    align="start"
                    aria-label={t("bookPage.viewer.chooseOpening")}
                    className="w-48 p-1"
                    onCloseAutoFocus={onCloseAutoFocus}
                >
                    <MenuList
                        groups={[
                            [
                                {
                                    label: openingName(),
                                    current: opening === undefined,
                                    onSelect: () => openLine(hirateLine()),
                                },
                                ...SAMPLE_OPENINGS.map((name) => ({
                                    label: openingName(name),
                                    current: name === opening,
                                    onSelect: () => openLine(sampleLine(name)),
                                })),
                            ],
                        ]}
                        pick={pick}
                    />
                </PopoverContent>
            </Popover>
        </h1>
    );
}
