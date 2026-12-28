import { formatFileSize } from "@shogi/app-core";
import type { RecentBook, SeenPlace } from "@shogi/book-client";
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
import { bookName, otherPlaces } from "./text";

export interface Removal {
    book: RecentBook;
    /** `stored` はブラウザに残したファイルだけ、`row` は定跡の記録ごと。 */
    of: "stored" | "row";
    /** 消すのを選んだ札に出ていた所。定跡の名前だけの札なら null。 */
    shown: SeenPlace | null;
}

/** ブラウザに残したファイル。見本は取り直せるので、消えて困るものに数えない。 */
const losesFile = ({ id, stored }: RecentBook) => stored && id !== SAMPLE_ID;

/** 一緒に一覧から消える、ほかの棋譜や局面の数。 */
const lostPlaces = ({ book, of, shown }: Removal) =>
    of === "row" ? otherPlaces(book, shown).length : 0;

/** 確かめずに消すと困るものが消えるか。 */
export const isLasting = (removal: Removal) =>
    losesFile(removal.book) ||
    (removal.of === "row" && removal.book.addedMoves > 0) ||
    lostPlaces(removal) > 0;

function lossText({ book, of }: Removal): string | null {
    const size = formatFileSize(book.bytes);
    const n = book.addedMoves;
    if (of === "stored" && n > 0) return t("bookPage.open.remove.keepsAdded", { size, n });
    if (!losesFile(book)) return n > 0 ? t("bookPage.open.remove.added", { n }) : null;
    return n > 0
        ? t("bookPage.open.remove.fileAndAdded", { size, n })
        : t("bookPage.open.remove.file", { size });
}

/** 消えるもの。種類ごとに行を分ける。 */
function losses(removal: Removal): string[] {
    const n = lostPlaces(removal);
    const places = n > 0 ? t("bookPage.open.remove.places", { n }) : null;
    return [lossText(removal), places].filter((loss) => loss !== null);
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
                            <AlertDialogDescription className="flex flex-col gap-1">
                                {losses(removal).map((loss) => (
                                    <span key={loss}>{loss}</span>
                                ))}
                            </AlertDialogDescription>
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
