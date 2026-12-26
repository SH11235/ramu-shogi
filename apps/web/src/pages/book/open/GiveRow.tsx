import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import { useGive } from "../give/context";
import { PasteButton } from "../give/PasteButton";

/** 定跡を選ぶ前に、棋譜・局面・画像を渡す入口。 */
export function GiveRow() {
    const { chooseImage } = useGive();
    return (
        <div className="flex flex-wrap gap-2">
            <PasteButton align="start" />
            <Button
                variant="outline"
                className="px-3"
                data-usage-action="book.give_image"
                onClick={() => void chooseImage()}
            >
                {t("bookPage.give.image")}
            </Button>
        </div>
    );
}
