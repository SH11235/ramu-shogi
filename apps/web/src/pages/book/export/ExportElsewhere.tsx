import { formatFileSize } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { useMediaQuery } from "@shogi/ui/components/shogi-match/hooks/useMediaQuery";
import { Button } from "@shogi/ui/primitives/button";
import { SAMPLE_ID } from "../sample";
import { useBookViewer } from "../viewer/context";
import { CommandSteps, SavedNote } from "./CommandSteps";
import { outputNames } from "./command";
import { ExportFrame } from "./ExportFrame";
import { type ExportFailure, failureView } from "./failure";
import { StoredBooksButton } from "./StoredBooksButton";
import { useAddedFile } from "./useAddedFile";

/** 足りない量が分かっていれば、空ける目安に添える。 */
const reasonOf = (failure: ExportFailure) =>
    failure.code === "tooLittleStorage" && failure.needed
        ? t("bookPage.export.failure.storageNeeds", {
              size: formatFileSize(failure.needed.storageBytes),
          })
        : t(failureView(failure).text);

interface ExportElsewhereProps {
    failure: ExportFailure;
    /** もう一度試せばできるかもしれないとき。 */
    onRetry: (() => void) | null;
}

/** このブラウザでは作れないときに、ほかの所で続ける道を出す。 */
export function ExportElsewhere({ failure, onRetry }: ExportElsewhereProps) {
    const { book, state } = useBookViewer();
    const added = useAddedFile(book);
    const handheld = useMediaQuery("(pointer: coarse)");
    const { moves } = state.additions;
    // 指で使う端末ではコマンドを実行できず、見本はコマンドに渡す元のファイルが手元に無い。
    const saves = handheld || book.id === SAMPLE_ID;
    return (
        <div className="flex flex-col gap-3">
            <ExportFrame alert text={reasonOf(failure)}>
                {failure.code === "tooLittleStorage" && <StoredBooksButton />}
                {onRetry && (
                    <Button variant="outline" onClick={onRetry}>
                        {t("bookPage.export.again")}
                    </Button>
                )}
            </ExportFrame>
            {!saves && (
                <div className="border-t border-border pt-2">
                    <ExportFrame text={t("bookPage.export.command.intro")} />
                    <CommandSteps
                        base={book.name}
                        merged={outputNames(book).merged}
                        added={moves > 0 ? added : null}
                    />
                </div>
            )}
            {saves && moves > 0 && (
                <>
                    <ExportFrame text={t("bookPage.export.continueElsewhere")}>
                        <Button className="max-md:flex-1" onClick={added.save}>
                            {t("bookPage.export.saveAdded")}
                        </Button>
                    </ExportFrame>
                    <SavedNote added={added} />
                </>
            )}
        </div>
    );
}
