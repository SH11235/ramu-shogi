import type { GameResult } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { Button } from "../../button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "../../dialog";
import { resultWinnerLabel } from "../play/PlayResult";

function dialogReasonText(reason: GameResult["reason"]): string {
    const sideLabel = (side: "sente" | "gote") =>
        t(side === "sente" ? "common.senteLabel" : "common.goteLabel");
    switch (reason.kind) {
        case "time_expired":
            return t("match.gameResultDialog.timeoutReason", { name: sideLabel(reason.loser) });
        case "resignation":
            return t("match.gameResultDialog.resignationReason", { name: sideLabel(reason.loser) });
        case "checkmate":
            return t("match.gameResultDialog.mateReason", { name: sideLabel(reason.loser) });
        case "win_declaration":
            return t("match.gameResultDialog.declarationReason", {
                name: sideLabel(reason.winner),
            });
        case "perpetual_check":
            return t("match.gameResultDialog.perpetualCheckReason", {
                name: sideLabel(reason.loser),
            });
        case "repetition":
            return t("match.result.repetitionLabel");
    }
}

interface GameResultDialogProps {
    result: GameResult | null;
    open: boolean;
    onClose: () => void;
}

export function GameResultDialog({
    result,
    open,
    onClose,
}: GameResultDialogProps): ReactElement | null {
    if (!result) {
        return null;
    }

    const winnerLabel = resultWinnerLabel(result.winner);
    const reasonText = dialogReasonText(result.reason);

    return (
        <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DialogContent className="w-[min(400px,calc(100%-32px))] text-center">
                <DialogHeader>
                    <DialogTitle className="text-center text-xl">
                        {t("match.gameResultDialog.title")}
                    </DialogTitle>
                </DialogHeader>

                <div className="flex flex-col items-center gap-4 py-4">
                    <div className="text-2xl font-bold text-wafuu-kin">{winnerLabel}</div>

                    <div className="h-px w-full bg-border" />

                    <DialogDescription className="text-base text-wafuu-sumi">
                        {reasonText}
                    </DialogDescription>

                    <div className="text-sm text-wafuu-sumi-light">
                        {t("match.result.moveCount", { count: result.totalMoves })}
                    </div>
                </div>

                <DialogFooter className="justify-center">
                    <Button onClick={onClose} className="min-w-[120px]">
                        {t("common.closeButton")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
