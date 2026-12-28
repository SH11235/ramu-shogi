import type { BookProgress } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import type { ReactNode } from "react";
import { useGive } from "../give/context";
import { PasteButton } from "../give/PasteButton";
import { type Failure, FailureLine, Waiting } from "./Waiting";

interface GiveRowProps {
    /** 渡されたものを、見本の定跡で開いている間だけ。 */
    waiting: { progress: BookProgress | null } | null;
    failure: Failure | null;
    onPlace: () => void;
    /** 並びの終わりに置く、定跡ファイルの入口。 */
    children: ReactNode;
}

/** 2 つ並べても、英語の名前が狭いスマホに入る余白。 */
const BUTTON_CLASS = "px-1 md:px-3 md:landscape:flex-1";

/** 自分の棋譜・画像・盤の局面から始める入口。 */
export function GiveRow({ waiting, failure, onPlace, children }: GiveRowProps) {
    const { chooseImage } = useGive();
    return (
        <div className="flex flex-col gap-2 md:landscape:flex-row md:landscape:flex-wrap md:landscape:items-center md:landscape:gap-x-4">
            <p className="text-sm font-medium text-wafuu-sumi max-md:sr-only md:landscape:min-w-32">
                {t("bookPage.open.own")}
            </p>
            <div className="relative grid grid-cols-2 gap-2 md:portrait:grid-cols-1 md:landscape:flex md:landscape:flex-1">
                <PasteButton align="start" className={BUTTON_CLASS} />
                <Button
                    variant="outline"
                    className={BUTTON_CLASS}
                    data-usage-action="book.give_image"
                    onClick={() => void chooseImage()}
                >
                    {t("bookPage.give.image")}
                </Button>
                <Button variant="outline" className={BUTTON_CLASS} onClick={onPlace}>
                    {t("bookPage.give.place")}
                </Button>
                {children}
                {waiting && <Waiting progress={waiting.progress} />}
            </div>
            {failure && <FailureLine {...failure} />}
        </div>
    );
}
