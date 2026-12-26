import type { RecentBook } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogFooter,
    AlertDialogTitle,
} from "@shogi/ui/primitives/alert-dialog";

interface ForgetDialogProps {
    book: RecentBook | null;
    onForget: (book: RecentBook) => void;
    onCancel: () => void;
    /** 閉じた後にフォーカスを置く所。 */
    returnFocus: () => HTMLElement | null;
}

/** 足した手も消えるときだけ確かめる。 */
export function ForgetDialog({ book, onForget, onCancel, returnFocus }: ForgetDialogProps) {
    return (
        <AlertDialog open={book !== null} onOpenChange={(open) => !open && onCancel()}>
            <AlertDialogContent
                aria-describedby={undefined}
                onCloseAutoFocus={(event) => {
                    event.preventDefault();
                    returnFocus()?.focus();
                }}
            >
                <AlertDialogTitle>
                    {book && t("bookPage.open.forgetWithAdded", { n: book.addedMoves })}
                </AlertDialogTitle>
                <AlertDialogFooter>
                    <AlertDialogCancel>{t("bookPage.open.cancel")}</AlertDialogCancel>
                    <AlertDialogAction onClick={() => book && onForget(book)}>
                        {t("bookPage.open.forget")}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
