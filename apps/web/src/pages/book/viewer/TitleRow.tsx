import { t } from "@shogi/i18n";
import { PrevIcon } from "@shogi/ui/components/kifu-navigation-icons";
import { Button } from "@shogi/ui/primitives/button";
import type { ReactNode } from "react";
import { BookTitle } from "./BookTitle";
import { useBookViewer } from "./context";
import { FindMenu } from "./FindMenu";
import { ReturnButtons } from "./ReturnButtons";
import { useCameFrom } from "./useCameFrom";

interface TitleRowProps {
    /** 進んでいる書き出し。 */
    badge: ReactNode;
    menu: ReactNode;
}

/** 帯の下の行。幅 768px 以上だけ。 */
export function TitleRow({ badge, menu }: TitleRowProps) {
    const { state, actions } = useBookViewer();
    const { moves } = state.additions;
    const cameFrom = useCameFrom();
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
            <BookTitle />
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
            <FindMenu />
            {menu}
        </div>
    );
}
