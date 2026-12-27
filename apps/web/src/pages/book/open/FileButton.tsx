import type { BookProgress } from "@shogi/book-client";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import { type Failure, FailureLine, Waiting } from "./Waiting";

interface FileButtonProps {
    waiting: { progress: BookProgress | null } | null;
    /** 選び直すボタンが付くので、出ている間はこれだけにする。 */
    failure: Failure | null;
    onChoose: () => void;
}

/** 横に並ぶ幅では、棋譜や局面の入口と、線で区切る。 */
const PLACE_CLASS =
    "md:landscape:flex-1 md:landscape:border-l md:landscape:border-border md:landscape:ps-3 md:landscape:ms-1";

/** 手元の定跡ファイルを開く入口。 */
export function FileButton({ waiting, failure, onChoose }: FileButtonProps) {
    if (failure) {
        return (
            <div className={cn(PLACE_CLASS, "col-span-full")}>
                <FailureLine {...failure} />
            </div>
        );
    }
    return (
        <div className={PLACE_CLASS}>
            <Button
                variant="outline"
                className="relative w-full overflow-hidden px-3"
                data-usage-action="book.open"
                onClick={onChoose}
            >
                {t("bookPage.open.chooseFile")}
                {waiting && <Waiting progress={waiting.progress} />}
            </Button>
        </div>
    );
}
