import { formatFileSize } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { CloseIconButton } from "@shogi/ui/components/close-icon-button";
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from "@shogi/ui/primitives/dialog";
import { bookName, positionsText } from "../open/text";
import { SAMPLE_ID } from "../sample";
import { useBookViewer } from "./context";
import { useCloseOnBack, useReturnFocus } from "./useOverlay";

interface AboutDialogProps {
    open: boolean;
    onClose: () => void;
}

/** この定跡について。 */
export function AboutDialog({ open, onClose }: AboutDialogProps) {
    const { book, state } = useBookViewer();
    useCloseOnBack(open, onClose);
    const focus = useReturnFocus();
    return (
        <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
            <DialogContent className="max-w-sm p-4 sm:p-6" {...focus}>
                <DialogHeader className="flex-row items-center justify-between space-y-0">
                    <DialogTitle className="min-w-0 break-all">{bookName(book)}</DialogTitle>
                    <DialogClose asChild>
                        <CloseIconButton />
                    </DialogClose>
                </DialogHeader>
                <div className="mt-2 flex flex-col gap-1 text-sm">
                    <p className="flex gap-3">
                        {state.positions !== null && <span>{positionsText(state.positions)}</span>}
                        <span>{formatFileSize(book.bytes)}</span>
                    </p>
                    {state.propagated === false && <p>{t("bookPage.viewer.notPropagated")}</p>}
                    {book.id === SAMPLE_ID && (
                        <a
                            href={`${import.meta.env.BASE_URL}book/sample-LICENSE.txt`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex min-h-10 items-center self-start underline"
                        >
                            {t("bookPage.viewer.license")}
                        </a>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}
