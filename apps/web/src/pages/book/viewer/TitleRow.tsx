import { t } from "@shogi/i18n";
import { PAGE_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import { Button } from "@shogi/ui/primitives/button";
import type { ReactNode } from "react";
import { PasteButton } from "../give/PasteButton";
import { bookName, positionsText } from "../open/text";
import { useBookViewer } from "./context";
import type { BookEntry } from "./entries";
import { ReturnButtons } from "./ReturnButtons";

interface TitleRowProps {
    entries: readonly BookEntry[];
    /** 進んでいる書き出し。 */
    badge: ReactNode;
    menu: ReactNode;
}

/** 帯の下の行。幅 768px 以上だけ。 */
export function TitleRow({ entries, badge, menu }: TitleRowProps) {
    const { book, state, view, layout, actions } = useBookViewer();
    const names = view.kifu?.names;
    const wide = layout.kind === "wide";
    const { moves } = state.additions;
    return (
        <div className="flex h-[52px] items-center gap-2 whitespace-nowrap">
            <h1 className={`min-w-0 truncate ${PAGE_TITLE_CLASS}`}>{bookName(book)}</h1>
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
