import { t } from "@shogi/i18n";
import { CloseIconButton } from "@shogi/ui/components/close-icon-button";
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from "@shogi/ui/primitives/dialog";
import type { ReactNode } from "react";
import { useCloseOnBack, useReturnFocus } from "./useOverlay";

interface HelpDialogProps {
    open: boolean;
    onClose: () => void;
}

function Rows({ rows }: { rows: [mark: ReactNode, meaning: string][] }) {
    return (
        <dl className="divide-y divide-border border-y border-border text-sm">
            {rows.map(([mark, meaning]) => (
                <div key={meaning} className="flex min-h-9 items-center gap-3 py-1">
                    <dt className="flex w-28 shrink-0 flex-wrap items-center gap-1">{mark}</dt>
                    <dd>{meaning}</dd>
                </div>
            ))}
        </dl>
    );
}

const Keys = ({ keys }: { keys: string[] }) =>
    keys.map((key) => (
        <kbd
            key={key}
            className="rounded-md border border-border bg-muted px-1.5 font-mono text-xs"
        >
            {key}
        </kbd>
    ));

/** 印と操作。画面の中で言葉にしていない印は、ここにだけ説明がある。 */
export function HelpDialog({ open, onClose }: HelpDialogProps) {
    useCloseOnBack(open, onClose);
    const focus = useReturnFocus();
    const cell = "flex h-6 min-w-10 items-center justify-center border-2 px-1 text-xs";
    return (
        <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
            <DialogContent className="max-w-lg p-4 sm:p-6" {...focus}>
                <DialogHeader className="flex-row items-center justify-between space-y-0">
                    <DialogTitle>{t("bookPage.viewer.help")}</DialogTitle>
                    <DialogClose asChild>
                        <CloseIconButton />
                    </DialogClose>
                </DialogHeader>
                <div className="mt-3 flex flex-col gap-4">
                    <Rows
                        rows={[
                            [
                                <span key="mark" className="h-6 w-[3px] bg-wafuu-sumi" />,
                                t("bookPage.help.next"),
                            ],
                            [
                                <span key="mark" className="flex items-center gap-1">
                                    <span className="font-mono text-xs">12</span>
                                    <span className="h-1 w-3 bg-wafuu-sumi-light/60" />
                                </span>,
                                t("bookPage.help.loss"),
                            ],
                            [t("bookPage.moves.plies", { n: 4 }), t("bookPage.help.plies")],
                            [
                                t("bookPage.moves.merge", { n: 24 }),
                                t("bookPage.help.merge", { n: 24 }),
                            ],
                            [
                                <span key="mark" className="size-1.5 rounded-full bg-wafuu-sumi" />,
                                t("bookPage.help.added"),
                            ],
                            [
                                <span
                                    key="mark"
                                    className={`${cell} border-wafuu-sumi bg-wafuu-kin font-bold`}
                                >
                                    4二玉
                                </span>,
                                t("bookPage.help.current"),
                            ],
                            [
                                <span
                                    key="mark"
                                    className={`${cell} border-dashed border-wafuu-sumi`}
                                >
                                    7四歩
                                </span>,
                                t("bookPage.help.previous"),
                            ],
                            [
                                <span key="mark" className="h-1 w-10 bg-wafuu-sumi" />,
                                t("bookPage.help.inBook"),
                            ],
                        ]}
                    />
                    <Rows
                        rows={[
                            [<Keys key="k" keys={["←", "→"]} />, t("bookPage.help.step")],
                            [<Keys key="k" keys={["Shift", "←", "→"]} />, t("bookPage.help.leap")],
                            [<Keys key="k" keys={["Home", "End"]} />, t("bookPage.help.ends")],
                            [<Keys key="k" keys={["1", "…", "9"]} />, t("bookPage.help.rank")],
                            [<Keys key="k" keys={["Space"]} />, t("bookPage.help.analyze")],
                            [<Keys key="k" keys={["A"]} />, t("bookPage.help.add")],
                            [<Keys key="k" keys={["B"]} />, t("bookPage.viewer.previousLine")],
                            [<Keys key="k" keys={["F"]} />, t("bookPage.viewer.flip")],
                            [<Keys key="k" keys={["Ctrl", "V"]} />, t("bookPage.give.paste")],
                            [<Keys key="k" keys={["Esc"]} />, t("bookPage.help.close")],
                        ]}
                    />
                </div>
            </DialogContent>
        </Dialog>
    );
}
