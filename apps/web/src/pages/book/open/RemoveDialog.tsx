import { formatFileSize } from "@shogi/app-core";
import type { RecentBook } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@shogi/ui/primitives/alert-dialog";
import { SAMPLE_ID } from "../sample";
import { bookName } from "./text";

export interface Removal {
    book: RecentBook;
    /** `stored` はブラウザに残したファイルだけ、`row` は一覧の行ごと。 */
    of: "stored" | "row";
}

/** ブラウザに残したファイル。見本は取り直せるので、消えて困るものに数えない。 */
const losesFile = ({ id, stored }: RecentBook) => stored && id !== SAMPLE_ID;

/** 取り戻せないものが消えるか。 */
export const isLasting = ({ book, of }: Removal) =>
    losesFile(book) || (of === "row" && book.addedMoves > 0);

function lossText({ book, of }: Removal): string {
    const size = formatFileSize(book.bytes);
    const n = book.addedMoves;
    if (of === "stored") {
        return n > 0
            ? t("bookPage.open.remove.keepsAdded", { size, n })
            : t("bookPage.open.remove.file", { size });
    }
    if (!losesFile(book)) return t("bookPage.open.remove.added", { n });
    return n > 0
        ? t("bookPage.open.remove.fileAndAdded", { size, n })
        : t("bookPage.open.remove.file", { size });
}

interface RemoveDialogProps {
    removal: Removal | null;
    onRemove: (removal: Removal) => void;
    onCancel: () => void;
    /** 閉じた後にフォーカスを置く所。 */
    returnFocus: () => HTMLElement | null;
}

/** 何が消えるかを書いて確かめる。 */
export function RemoveDialog({ removal, onRemove, onCancel, returnFocus }: RemoveDialogProps) {
    return (
        <AlertDialog open={removal !== null} onOpenChange={(open) => !open && onCancel()}>
            <AlertDialogContent
                onCloseAutoFocus={(event) => {
                    event.preventDefault();
                    returnFocus()?.focus();
                }}
            >
                {removal && (
                    <>
                        <AlertDialogHeader>
                            <AlertDialogTitle className="break-all">
                                {bookName(removal.book)}
                            </AlertDialogTitle>
                            <AlertDialogDescription>{lossText(removal)}</AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>{t("bookPage.open.cancel")}</AlertDialogCancel>
                            <AlertDialogAction onClick={() => onRemove(removal)}>
                                {t(
                                    removal.of === "stored"
                                        ? "bookPage.open.removeStored"
                                        : "bookPage.open.forget",
                                )}
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </>
                )}
            </AlertDialogContent>
        </AlertDialog>
    );
}
