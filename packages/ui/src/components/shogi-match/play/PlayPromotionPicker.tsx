/**
 * 対局中の成り選択。盤を隠さないよう、盤の下の対局者の帯（低い画面のスマホでは手番の行）の、時計の左に出す。
 * どの画面でも盤のすぐ下の決まった場所にあり、出し入れしても盤と操作は動かない。
 */

import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { type KeyboardEvent, type ReactElement, useEffect, useRef } from "react";
import { CloseIcon } from "../../line-icons";
import { PromotionButtons } from "../../promotion-choice";
import { useMatchState } from "../contexts/MatchStateContext";
import { useShogiMatchConfig } from "../ShogiMatchContext";

/** 成り選択を出している間だけ true */
export function useIsChoosingPromotion(): boolean {
    const { play } = useShogiMatchConfig();
    const { promotionSelection } = useMatchState();
    return play?.phase === "playing" && promotionSelection !== null;
}

export function PlayPromotionPicker({ className }: { className?: string }): ReactElement | null {
    const {
        promotionSelection,
        flipBoard,
        boardSectionRef,
        handlePromotionChoice,
        handleSquareSelect,
    } = useMatchState();
    const promoteRef = useRef<HTMLButtonElement>(null);
    // 盤の外に出るので、キーで指している人がたどらずに選べるよう、出たときにフォーカスを移す。
    useEffect(() => promoteRef.current?.focus({ preventScroll: true }), []);
    if (!promotionSelection) return null;
    const { from, to, piece } = promotionSelection;

    function focusSquare(square: string) {
        boardSectionRef.current
            ?.querySelector<HTMLButtonElement>(`[data-square="${square}"]`)
            ?.focus({ preventScroll: true });
    }
    function cancel() {
        focusSquare(from);
        // 選択中に元のマスを選ぶと、着手せずに選択を解除する。
        void handleSquareSelect(from, false);
    }
    function cancelOnEscape(event: KeyboardEvent<HTMLButtonElement>) {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        cancel();
    }

    return (
        <fieldset
            aria-label={t("match.board.promotionDialogLabel")}
            className={cn("flex min-w-0 max-w-80 flex-1 items-center gap-1.5", className)}
        >
            <PromotionButtons
                inline
                piece={piece}
                flipBoard={flipBoard}
                promoteRef={promoteRef}
                onChoose={(promote) => {
                    focusSquare(to);
                    handlePromotionChoice(promote);
                }}
                onKeyDown={cancelOnEscape}
            />
            <button
                type="button"
                onClick={cancel}
                onKeyDown={cancelOnEscape}
                aria-label={t("common.cancelButton")}
                className="flex h-12 w-11 shrink-0 items-center justify-center rounded-md text-wafuu-sumi-light hover:bg-wafuu-washi-warm hover:text-wafuu-sumi focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                <CloseIcon className="h-5 w-5" />
            </button>
        </fieldset>
    );
}
