import { formatFileSize } from "@shogi/app-core";
import { formatDateTime, t } from "@shogi/i18n";
import { CloseIconButton } from "@shogi/ui/components/close-icon-button";
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from "@shogi/ui/primitives/dialog";
import { bookName, positionsText } from "../open/text";
import { SAMPLE_ID, SAMPLE_LICENSE_URL, SAMPLE_SOURCE } from "../sample";
import { TEXT_LINK_CLASS } from "../textLink";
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
                    <DialogTitle className="min-w-0 break-all">
                        {book.id === SAMPLE_ID ? bookName(book) : book.name}
                    </DialogTitle>
                    <DialogClose asChild>
                        <CloseIconButton className="size-10" />
                    </DialogClose>
                </DialogHeader>
                <div className="mt-2 flex flex-col gap-1 text-sm">
                    <p className="flex gap-3">
                        {book.id !== SAMPLE_ID && state.positions !== null && (
                            <span>{positionsText(state.positions)}</span>
                        )}
                        <span>{formatFileSize(book.bytes)}</span>
                    </p>
                    {state.propagated === false && <p>{t("bookPage.viewer.notPropagated")}</p>}
                    {book.id === SAMPLE_ID && <SampleSource positions={state.positions} />}
                </div>
            </DialogContent>
        </Dialog>
    );
}

/** 付属の定跡の、元の定跡と利用条件。 */
function SampleSource({ positions }: { positions: number | null }) {
    const { name, url, published, license } = SAMPLE_SOURCE;
    const link = (href: string, text: string) => (
        <a href={href} target="_blank" rel="noreferrer" className={TEXT_LINK_CLASS}>
            {text}
        </a>
    );
    const rows = [
        [t("bookPage.viewer.sampleMade"), link(url, name)],
        [
            t("bookPage.viewer.samplePublished"),
            `${t("bookPage.viewer.samplePublisher")} ${formatDateTime(published, { year: "numeric", month: "long" })}`,
        ],
        [t("bookPage.viewer.sampleTerms"), link(SAMPLE_LICENSE_URL, license)],
    ] as const;
    return (
        <>
            {positions !== null && (
                <p>{t("bookPage.viewer.sampleSource", { n: positionsText(positions) })}</p>
            )}
            <dl className="mt-2 grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-3">
                {rows.map(([label, text]) => (
                    <div key={label} className="contents">
                        <dt className="text-wafuu-sumi-light">{label}</dt>
                        <dd>{text}</dd>
                    </div>
                ))}
            </dl>
        </>
    );
}
