import type { PieceType, Player } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { getPieceImagePath } from "@shogi/ui/components/shogi-match/utils/constants";
import { getPieceName } from "@shogi/ui/notation/moveDisplay";

export function turnLabel(side: Player) {
    return t(side === "sente" ? "bookPage.image.sente" : "bookPage.image.gote");
}
export function SideMark({ side }: { side: Player }) {
    return (
        <span aria-hidden="true" className={side === "sente" ? "text-wafuu-shu" : "text-wafuu-ai"}>
            {side === "sente" ? "☗" : "☖"}
        </span>
    );
}
export function PieceImage({ code, flip = false }: { code: string; flip?: boolean }) {
    if (!code) return <span className="text-xs">{t("bookPage.image.empty")}</span>;
    const type = code.slice(-1).toUpperCase() as PieceType;
    const side = code === code.toUpperCase() ? "sente" : "gote";
    const promoted = code.startsWith("+");
    return (
        <img
            draggable={false}
            className={cn(
                "size-8 object-contain drop-shadow-piece",
                (side === "gote") !== flip && "rotate-180",
            )}
            src={getPieceImagePath(side, type, promoted)}
            alt={t("match.handPieces.ownedPieceLabel", {
                side: t(side === "sente" ? "common.senteLabel" : "common.goteLabel"),
                piece: getPieceName(type, promoted),
            })}
        />
    );
}
