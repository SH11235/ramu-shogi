import type { PieceType, Player } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { Button } from "../../button";
import { Popover, PopoverContent, PopoverTrigger } from "../../popover";
import { PIECE_LABELS } from "../utils/constants";

interface HandPieceAdjusterProps {
    owner: Player;
    piece: PieceType;
    count: number;
    /** 駒箱に残っている枚数。0 なら増やせない */
    remaining: number;
    label: string;
    side: "top" | "left" | "right";
    onIncrement: () => void;
    onDecrement: () => void;
    /** 押すと開く駒のボタン */
    children: ReactElement;
}

/** 局面の編集で、駒台の駒を押すと枚数の増減を重ねて出す。続けて押せるよう、増減しても閉じない。 */
export function HandPieceAdjuster({
    owner,
    piece,
    count,
    remaining,
    label,
    side,
    onIncrement,
    onDecrement,
    children,
}: HandPieceAdjusterProps): ReactElement {
    const names = {
        side: t(owner === "sente" ? "common.senteLabel" : "common.goteLabel"),
        piece: PIECE_LABELS[piece],
    };
    const buttonClass = "h-11 w-11 shrink-0 px-0 text-xl leading-none";
    return (
        <Popover>
            <PopoverTrigger asChild>{children}</PopoverTrigger>
            <PopoverContent
                side={side}
                collisionPadding={8}
                aria-label={label}
                className="flex w-auto flex-col items-center gap-1 p-2"
            >
                <div className="flex items-center gap-1">
                    <Button
                        type="button"
                        variant="outline"
                        className={buttonClass}
                        aria-label={t("match.handPieces.decreaseSidePieceButton", names)}
                        disabled={count === 0}
                        onClick={onDecrement}
                    >
                        <span aria-hidden="true">−</span>
                    </Button>
                    <output className="min-w-10 text-center font-mono text-lg font-semibold tabular-nums">
                        {count}
                    </output>
                    <Button
                        type="button"
                        variant="outline"
                        className={buttonClass}
                        aria-label={t("match.handPieces.increaseSidePieceButton", names)}
                        disabled={remaining === 0}
                        onClick={onIncrement}
                    >
                        <span aria-hidden="true">＋</span>
                    </Button>
                </div>
                <p className="text-xs text-wafuu-sumi-light">
                    {t("match.pieceBox.remainingLabel")}{" "}
                    <span className="font-mono tabular-nums">{remaining}</span>
                </p>
            </PopoverContent>
        </Popover>
    );
}
