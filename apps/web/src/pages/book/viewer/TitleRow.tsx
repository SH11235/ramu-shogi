import type { ReactNode } from "react";
import { BookTitle } from "./BookTitle";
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
    return (
        <div className="flex h-13 items-center gap-2 whitespace-nowrap">
            <BookTitle />
            {way && <ReturnButton {...way} />}
            {added}
            <span className="flex-1" />
            <FindMenu />
            {menu}
        </div>
    );
}
