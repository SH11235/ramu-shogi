import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { PAGE_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import { PrevIcon } from "@shogi/ui/components/kifu-navigation-icons";
import { Button } from "@shogi/ui/primitives/button";
import type { ReactNode } from "react";
import { PasteButton } from "../give/PasteButton";
import { bookName, positionsText } from "../open/text";
import { useBookViewer } from "./context";
import type { BookEntry } from "./entries";
import { ReturnButtons } from "./ReturnButtons";
import { useCameFrom } from "./useCameFrom";

interface TitleRowProps {
    entries: readonly BookEntry[];
    /** 進んでいる書き出し。 */
    badge: ReactNode;
    /** 候補手と手順の見せ方の切り替え。 */
    views: ReactNode;
    menu: ReactNode;
}

/** 帯の下の行。幅 768px 以上だけ。 */
export function TitleRow({ entries, badge, views, menu }: TitleRowProps) {
    const { book, state, view, layout, actions } = useBookViewer();
    const wide = layout.kind === "wide";
    const { moves } = state.additions;
    const cameFrom = useCameFrom();
    // 幅が足りなければ、いま見てきた対局の名前より、定跡の名前と帰り道を残す。
    const names = wide || !cameFrom ? view.kifu?.names : null;
    return (
        <div className="flex h-13 items-center gap-2 whitespace-nowrap">
            {cameFrom && (
                <Button
                    variant="ghost"
                    className="shrink-0 gap-1 ps-1 pe-2"
                    onClick={cameFrom.onClick}
                >
                    <PrevIcon className="size-4" />
                    {cameFrom.label}
                </Button>
            )}
            <h1 className={cn(PAGE_TITLE_CLASS, "min-w-0 truncate text-nowrap")}>
                {bookName(book)}
            </h1>
            {names ? (
                <span className="min-w-0 truncate text-xs text-wafuu-sumi-light">
                    ☗{names[0]} ☖{names[1]}
                </span>
            ) : (
                wide &&
                state.positions !== null && (
                    <span className="text-xs text-wafuu-sumi-light">
                        {positionsText(state.positions)}
                    </span>
                )
            )}
            <ReturnButtons />
            {moves > 0 && (
                <Button
                    variant="outline"
                    className="px-3"
                    onClick={() => actions.setPanel("added")}
                >
                    {t("bookPage.viewer.addedCount", { n: moves })}
                </Button>
            )}
            {badge}
            <span className="flex-1" />
            {views}
            {entries.map(({ id, label, usageAction, onSelect }) =>
                id === "paste" ? (
                    <PasteButton key={id} />
                ) : (
                    <Button
                        key={id}
                        variant="outline"
                        className="px-3"
                        data-usage-action={usageAction}
                        onClick={onSelect}
                    >
                        {label}
                    </Button>
                ),
            )}
            {menu}
        </div>
    );
}
