import { createInitialPositionState } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { CloseIconButton } from "@shogi/ui/components/close-icon-button";
import { useMediaQuery } from "@shogi/ui/components/shogi-match/hooks/useMediaQuery";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { formatBookMove } from "@shogi/ui/notation/moveDisplay";
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from "@shogi/ui/primitives/dialog";
import type { ReactNode } from "react";
import { useBookViewer } from "./context";
import { useCloseOnBack, useReturnFocus } from "./useOverlay";

interface HelpDialogProps {
    open: boolean;
    onClose: () => void;
}

function Rows({ rows, wide }: { rows: [mark: ReactNode, meaning: string][]; wide?: boolean }) {
    return (
        <dl className="divide-y divide-border border-y border-border text-sm">
            {rows.map(([mark, meaning]) => (
                <div key={meaning} className="flex min-h-9 items-center gap-3 py-1">
                    <dt
                        className={cn(
                            "flex shrink-0 flex-wrap items-center gap-1",
                            wide ? "w-44" : "w-28",
                        )}
                    >
                        {mark}
                    </dt>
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
    const notation = useMoveDisplayNotation();
    const { layout } = useBookViewer();
    const touch = useMediaQuery("(pointer: coarse)");
    const gestures: [string, string][] = touch
        ? [
              [t("bookPage.help.slide"), t("bookPage.help.slideTo")],
              [t("bookPage.help.drop"), t("bookPage.help.dropTo")],
              [t("bookPage.help.pressAgain"), t("bookPage.help.pressAgainTo")],
          ]
        : [];
    const sample = (usi: string, className: string) => (
        <span
            className={cn(
                "flex h-6 min-w-10 items-center justify-center border-2 px-1 text-xs",
                className,
            )}
        >
            {formatBookMove(createInitialPositionState(), usi, notation)}
        </span>
    );
    return (
        <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
            <DialogContent className="max-w-lg p-4 sm:p-6" {...focus}>
                <DialogHeader className="flex-row items-center justify-between space-y-0">
                    <DialogTitle>{t("bookPage.viewer.help")}</DialogTitle>
                    <DialogClose asChild>
                        <CloseIconButton className="size-10" />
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
                            ["—", t("bookPage.moves.noValue")],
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
                                sample("7g7f", "border-wafuu-sumi bg-wafuu-kin font-bold"),
                                t("bookPage.help.current"),
                            ],
                            [
                                sample("2g2f", "border-wafuu-sumi font-bold"),
                                t("bookPage.help.passed"),
                            ],
                            [
                                sample("5g5f", "border-dashed border-wafuu-sumi"),
                                t("bookPage.help.previous"),
                            ],
                            [
                                sample("1g1f", "border-transparent text-wafuu-sumi-light"),
                                t("bookPage.help.faded"),
                            ],
                            [
                                <span key="mark" className="h-1 w-10 bg-wafuu-sumi" />,
                                t("bookPage.help.inBook"),
                            ],
                        ]}
                    />
                    <Rows
                        wide
                        rows={[
                            ...gestures,
                            [t("bookPage.help.placed"), t("bookPage.help.placedTo")],
                        ]}
                    />
                    {/* キーボードをつないだタブレットには、キーも要る。 */}
                    {!(touch && layout.kind === "phone") && (
                        <Rows
                            rows={[
                                [<Keys key="k" keys={["←", "→"]} />, t("bookPage.help.step")],
                                [<Keys key="k" keys={["↑", "↓"]} />, t("bookPage.help.sibling")],
                                [
                                    <Keys key="k" keys={["Shift", "←", "→"]} />,
                                    t("bookPage.help.leap"),
                                ],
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
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}
