/**
 * 終局のダイアログ（対局画面）。盤に判子（PlayEndStamp）を押したあとに開き、結果と次の操作を出す。
 * PC は画面の中央、スマホは下からのシートにする（ボタンを親指の位置に置く）。
 */

import * as DialogPrimitive from "@radix-ui/react-dialog";
import type { GameResult } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement, RefObject } from "react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../../button";
import { CloseIcon } from "../../close-icon-button";
import { Dialog, DialogBody, DialogContent } from "../../dialog";
import { useMatchState } from "../contexts/MatchStateContext";
import { useShogiMatchConfig } from "../ShogiMatchContext";
import { isSelfResignation } from "./PlayEndStamp";
import { PlayGameReadingSummary } from "./PlayEngineReading";
import { KifuCopyButtons } from "./PlayKifuCopy";
import { PlayMatchConditions } from "./PlayMatchConditions";
import { useReasonText, useResultHeadline } from "./PlayResult";
import { PlayTurningPoint } from "./PlayTurningPoint";
import { PLAY_OUTLINE_BUTTON, PLAY_PRIMARY_BUTTON, PLAY_TEXT_BUTTON } from "./playStyles";

// 判子を見せてから開く。判子は終局の 150ms 後に押され、押す動きに 300ms かかる
const REVEAL_DELAY_MS = 700;

const prefersReducedMotion = (): boolean =>
    typeof window !== "undefined" &&
    (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);

/**
 * ダイアログを開いてよいか。終局から REVEAL_DELAY_MS 待つが、その間に画面を押したら待たせない。
 * 自分の投了（自分で終えたので知らせは要らない）と、閉じた結果を開き直すとき、動きを減らす設定ではすぐ開く。
 */
function useRevealed(result: GameResult | null, open: boolean, immediate: boolean): boolean {
    const [revealedFor, setRevealedFor] = useState<GameResult | null>(null);
    const waiting = result !== null && open && !immediate && revealedFor !== result;
    useEffect(() => {
        if (!waiting || !result) return;
        const reveal = () => setRevealedFor(result);
        const timer = setTimeout(reveal, REVEAL_DELAY_MS);
        document.addEventListener("pointerdown", reveal, true);
        document.addEventListener("keydown", reveal, true);
        return () => {
            clearTimeout(timer);
            document.removeEventListener("pointerdown", reveal, true);
            document.removeEventListener("keydown", reveal, true);
        };
    }, [waiting, result]);
    return result !== null && open && (immediate || revealedFor === result);
}

interface PlayResultDialogProps {
    /** center: PC の画面の中央。sheet: スマホの下からのシート */
    variant: "center" | "sheet";
}

export function PlayResultDialog({ variant }: PlayResultDialogProps): ReactElement | null {
    const { play } = useShogiMatchConfig();
    const { sides } = useMatchState();
    const primaryRef = useRef<HTMLButtonElement>(null);
    const result = play?.gameResult ?? null;
    const immediate =
        result !== null &&
        (play?.resultReopened === true ||
            isSelfResignation(result, sides) ||
            prefersReducedMotion());
    const revealed = useRevealed(result, play?.resultDialogOpen ?? false, immediate);
    if (!play || !result) return null;

    const onOpenChange = (open: boolean) => {
        if (!open) play.closeResultDialog();
    };
    // 開いたら主ボタンに合わせる（Enter で続けて指せるように）。
    const focusPrimary = (event: Event) => {
        event.preventDefault();
        primaryRef.current?.focus();
    };
    // 開いたボタンが無いダイアログなので、閉じたら結果の見出しに戻す（キーボードで位置を失わないように）。
    const focusHeading = (event: Event) => {
        event.preventDefault();
        document.querySelector<HTMLElement>("[data-play-heading]")?.focus();
    };
    const body = <ResultDialogBody result={result} primaryRef={primaryRef} />;

    if (variant === "center") {
        // 後ろの盤（判子と最終局面）が透けて見えるよう、暗くするのは薄めにする。
        return (
            <Dialog open={revealed} onOpenChange={onOpenChange}>
                <DialogContent
                    onOpenAutoFocus={focusPrimary}
                    onCloseAutoFocus={focusHeading}
                    overlayClassName="bg-overlay-light backdrop-blur-none"
                    className="max-h-[calc(100dvh-32px)] w-[min(400px,calc(100%-32px))] gap-3 border-border bg-background p-5 motion-reduce:animate-none [@media(max-height:680px)]:gap-2 [@media(max-height:680px)]:py-4"
                >
                    {body}
                </DialogContent>
            </Dialog>
        );
    }
    return (
        <DialogPrimitive.Root open={revealed} onOpenChange={onOpenChange}>
            <DialogPrimitive.Portal>
                {/* 盤の上半分（詰みの形）が見えるよう、暗くするのは薄めにする。 */}
                <DialogPrimitive.Overlay className="fixed inset-0 z-overlay bg-overlay-light data-[state=open]:animate-in data-[state=open]:fade-in data-[state=closed]:animate-out data-[state=closed]:fade-out motion-reduce:animate-none" />
                <DialogPrimitive.Content
                    aria-describedby={undefined}
                    onOpenAutoFocus={focusPrimary}
                    onCloseAutoFocus={focusHeading}
                    className="fixed inset-x-0 bottom-0 z-modal flex max-h-[calc(100dvh-16px)] flex-col gap-3 rounded-t-2xl border-t border-border bg-background px-4 pb-[max(env(safe-area-inset-bottom),16px)] pt-2 text-wafuu-sumi shadow-modal outline-none duration-300 data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom data-[state=closed]:animate-out data-[state=closed]:slide-out-to-bottom motion-reduce:animate-none [@media(max-height:680px)]:gap-2"
                >
                    <div
                        aria-hidden
                        className="h-1 w-9 shrink-0 self-center rounded-full bg-border"
                    />
                    {body}
                </DialogPrimitive.Content>
            </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
    );
}

function ResultDialogBody({
    result,
    primaryRef,
}: {
    result: GameResult;
    primaryRef: RefObject<HTMLButtonElement | null>;
}): ReactElement | null {
    const { play } = useShogiMatchConfig();
    const headline = useResultHeadline(result);
    const reasonText = useReasonText(result);
    if (!play) return null;
    // 先に閉じる（研究ノートへ移るときは、閉じる処理を含む対局のリセットを通らない）。
    const closeThen = (action: () => void) => () => {
        play.closeResultDialog();
        action();
    };
    const openStudy = play.openStudy;

    return (
        <>
            <div className="flex shrink-0 items-start justify-between gap-3">
                <div className="flex min-w-0 flex-col gap-0.5">
                    <DialogPrimitive.Title className="font-display text-3xl font-semibold leading-tight text-wafuu-sumi">
                        {headline.text}
                    </DialogPrimitive.Title>
                    <p className="text-sm font-medium text-wafuu-sumi">
                        {play.hintCount > 0
                            ? t("match.result.summaryWithHints", {
                                  reason: reasonText,
                                  count: result.totalMoves,
                                  hints: play.hintCount,
                              })
                            : t("match.result.summary", {
                                  reason: reasonText,
                                  count: result.totalMoves,
                              })}
                    </p>
                </div>
                <DialogPrimitive.Close asChild>
                    <button
                        type="button"
                        className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-sm px-1 text-sm text-wafuu-sumi-light hover:text-wafuu-sumi focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        {t("match.result.showBoardButton")}
                        <CloseIcon className="size-3.5" />
                    </button>
                </DialogPrimitive.Close>
            </div>
            {/* 送るのは条件と読みのまとめだけにし、分かれ目と次の操作はいつも見せる。横に倒したスマホでは左右に分ける。 */}
            <div className="flex min-h-0 flex-1 flex-col gap-3 landscape-phone:flex-row landscape-phone:gap-5 [@media(max-height:680px)]:gap-2">
                <DialogBody className="flex flex-col gap-3 [@media(max-height:680px)]:gap-2">
                    <PlayMatchConditions />
                    <PlayGameReadingSummary />
                </DialogBody>
                <div className="flex shrink-0 flex-col gap-3 landscape-phone:w-72 [@media(max-height:680px)]:gap-2">
                    <PlayTurningPoint />
                    <Button
                        ref={primaryRef}
                        data-usage-action="play.rematch"
                        type="button"
                        size="lg"
                        className={cn(
                            "h-12 w-full text-base font-semibold [@media(max-height:680px)]:h-11",
                            PLAY_PRIMARY_BUTTON,
                        )}
                        onClick={closeThen(play.rematch)}
                    >
                        {t("match.result.playAgainButton")}
                    </Button>
                    {/* PC の右欄と操作の並び・名前を揃える。 */}
                    <div
                        className={cn(
                            "grid gap-2",
                            openStudy ? "grid-cols-[3fr_2fr]" : "grid-cols-1",
                        )}
                    >
                        {openStudy && (
                            <Button
                                data-usage-action="play.open_study"
                                type="button"
                                variant="outline"
                                className={cn(
                                    PLAY_OUTLINE_BUTTON,
                                    "h-auto min-h-11 whitespace-normal px-2 font-semibold",
                                )}
                                onClick={closeThen(openStudy)}
                            >
                                {t("match.result.openInStudyButton")}
                            </Button>
                        )}
                        <Button
                            data-usage-action="play.change_settings"
                            type="button"
                            variant="ghost"
                            className={cn(
                                PLAY_TEXT_BUTTON,
                                "h-auto min-h-11 whitespace-normal px-2",
                            )}
                            onClick={closeThen(play.newGame)}
                        >
                            {t("match.result.editSettingsButton")}
                        </Button>
                    </div>
                    <KifuCopyButtons centered />
                </div>
            </div>
        </>
    );
}
