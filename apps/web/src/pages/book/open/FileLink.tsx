import type { BookProgress } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { type Failure, FailureLine, Waiting } from "./Waiting";

interface FileLinkProps {
    waiting: { progress: BookProgress | null } | null;
    /** 選び直すボタンが付くので、出ている間はこれだけにする。 */
    failure: Failure | null;
    onChoose: () => void;
}

/** 手元の定跡ファイルを開く入口。 */
export function FileLink({ waiting, failure, onChoose }: FileLinkProps) {
    if (failure) return <FailureLine {...failure} />;
    return (
        <button
            type="button"
            data-usage-action="book.open"
            className="relative flex min-h-10 items-center self-start rounded-md text-sm text-wafuu-sumi underline underline-offset-4 transition-colors hover:text-wafuu-shu focus-visible:focus-ring md:landscape:self-auto"
            onClick={onChoose}
        >
            {t("bookPage.open.chooseFile")}
            {waiting && <Waiting progress={waiting.progress} />}
        </button>
    );
}
