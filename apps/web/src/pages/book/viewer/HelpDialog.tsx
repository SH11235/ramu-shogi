import { t } from "@shogi/i18n";
import { CloseIconButton } from "@shogi/ui/components/close-icon-button";
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from "@shogi/ui/primitives/dialog";
import { useCloseOnBack, useReturnFocus } from "./useOverlay";

interface HelpDialogProps {
    open: boolean;
    onClose: () => void;
}

/** キー操作の一覧。 */
export function HelpDialog({ open, onClose }: HelpDialogProps) {
    useCloseOnBack(open, onClose);
    const focus = useReturnFocus();
    const rows: [keys: string[], meaning: string][] = [
        [["←", "→"], t("bookPage.help.step")],
        [["Shift", "←", "→"], t("bookPage.help.leap")],
        [["Home", "End"], t("bookPage.help.ends")],
        [["↑", "↓"], t("bookPage.help.sibling")],
        [["1", "…", "9"], t("bookPage.help.rank")],
        [["Space"], t("bookPage.help.analyze")],
        [["A"], t("bookPage.help.add")],
        [["B"], t("bookPage.viewer.previousLine")],
        [["F"], t("bookPage.viewer.flip")],
        [["Ctrl", "V"], t("bookPage.give.paste")],
        [["Esc"], t("bookPage.help.close")],
    ];
    return (
        <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
            <DialogContent className="max-w-lg p-4 sm:p-6" {...focus}>
                <DialogHeader className="flex-row items-center justify-between space-y-0">
                    <DialogTitle>{t("bookPage.viewer.help")}</DialogTitle>
                    <DialogClose asChild>
                        <CloseIconButton className="size-10" />
                    </DialogClose>
                </DialogHeader>
                <dl className="mt-3 divide-y divide-border border-y border-border text-sm">
                    {rows.map(([keys, meaning]) => (
                        <div key={meaning} className="flex min-h-9 items-center gap-3 py-1">
                            <dt className="flex w-28 shrink-0 flex-wrap items-center gap-1">
                                {keys.map((key) => (
                                    <kbd
                                        key={key}
                                        className="rounded-md border border-border bg-muted px-1.5 font-mono text-xs"
                                    >
                                        {key}
                                    </kbd>
                                ))}
                            </dt>
                            <dd>{meaning}</dd>
                        </div>
                    ))}
                </dl>
            </DialogContent>
        </Dialog>
    );
}
