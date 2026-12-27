import type { BookProgress } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import { type Failure, FailureLine, Waiting } from "./Waiting";

interface FileButtonProps {
    waiting: { progress: BookProgress | null } | null;
    /** 選び直すボタンが付くので、出ている間はこれだけにする。 */
    failure: Failure | null;
    onChoose: () => void;
}

/** 手元の定跡ファイルを開く入口。 */
export function FileButton({ waiting, failure, onChoose }: FileButtonProps) {
    if (failure) {
        return (
            <div className="col-span-full md:landscape:ml-auto">
                <FailureLine {...failure} />
            </div>
        );
    }
    return (
        <Button
            variant="outline"
            className="relative overflow-hidden px-3 md:landscape:ml-auto"
            data-usage-action="book.open"
            onClick={onChoose}
        >
            {t("bookPage.open.chooseFile")}
            {waiting && <Waiting progress={waiting.progress} />}
        </Button>
    );
}
