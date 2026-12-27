import type { BookProgress } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import { useGive } from "../give/context";
import { PasteButton } from "../give/PasteButton";
import { type Failure, FailureLine, Waiting } from "./Waiting";

interface GiveRowProps {
    /** 渡されたものを、見本の定跡で開いている間だけ。 */
    waiting: { progress: BookProgress | null } | null;
    failure: Failure | null;
    onPlace: () => void;
}

/** 自分の棋譜・画像・盤の局面から始める入口。 */
export function GiveRow({ waiting, failure, onPlace }: GiveRowProps) {
    const { chooseImage } = useGive();
    return (
        <div className="flex flex-col gap-2 md:landscape:flex-row md:landscape:flex-wrap md:landscape:items-center md:landscape:gap-x-4">
            <p className="text-sm font-medium text-wafuu-sumi max-md:sr-only">
                {t("bookPage.open.own")}
            </p>
            <div className="relative grid grid-cols-3 gap-2 md:portrait:grid-cols-1">
                <PasteButton align="start" />
                <Button
                    variant="outline"
                    className="px-3"
                    data-usage-action="book.give_image"
                    onClick={() => void chooseImage()}
                >
                    {t("bookPage.give.image")}
                </Button>
                <Button variant="outline" className="px-3" onClick={onPlace}>
                    {t("bookPage.give.place")}
                </Button>
                {waiting && <Waiting progress={waiting.progress} />}
            </div>
            {failure && <FailureLine {...failure} />}
        </div>
    );
}
