import type { ReactNode } from "react";
import { bookName, viewName } from "../open/text";
import { BookTitle } from "./BookTitle";
import { useBookViewer } from "./context";
import { FindMenu } from "./FindMenu";
import { ReturnButton } from "./ReturnButton";
import { useWayBack } from "./useWayBack";

interface TitleRowProps {
    /** 足した手と、進んでいる書き出し。 */
    added: ReactNode;
    menu: ReactNode;
}

/** 帯の下の行。幅 768px 以上だけ。 */
export function TitleRow({ added, menu }: TitleRowProps) {
    const way = useWayBack();
    const { book, view, entering } = useBookViewer();
    const name = bookName(book);
    return (
        <div className="flex h-13 items-center gap-2 whitespace-nowrap">
            <BookTitle />
            {/* 棋譜や戦型の名前だけでは、どの定跡で調べているのか分からない。 */}
            {(entering || viewName(view, book) !== name) && (
                <span className="min-w-0 shrink-99 truncate px-1 text-sm text-wafuu-sumi-light">
                    {name}
                </span>
            )}
            {way && <ReturnButton {...way} />}
            {added}
            <span className="flex-1" />
            <FindMenu />
            {menu}
        </div>
    );
}
