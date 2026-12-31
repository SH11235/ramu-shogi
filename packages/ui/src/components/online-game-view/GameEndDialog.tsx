import { t } from "@shogi/i18n";
import type { GameResult } from "@shogi/match-client";
import type { ReactElement } from "react";
import { useId, useRef } from "react";
import { useClipboardCopy } from "../../hooks/useClipboardCopy";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogTitle } from "../dialog";
import { formatGameEndReason, formatGameResultTitle } from "./gameResultText";

interface GameEndDialogProps {
    open: boolean;
    result: GameResult;
    kifu: string;
    playerNames: { b: string; w: string };
    onDownloadKifu: () => void;
    analysisLog: Array<{ seat: "b" | "w"; ply: number }>;
    onStartReview?: () => void;
    onExit?: () => void;
    onDismiss: () => void;
}

export function GameEndDialog({
    open,
    onDismiss,
    ...contentProps
}: GameEndDialogProps): ReactElement {
    const contentRef = useRef<HTMLDivElement>(null);
    return (
        <Dialog
            open={open}
            onOpenChange={(next) => {
                if (!next) onDismiss();
            }}
        >
            <DialogContent
                ref={contentRef}
                hasDescription
                // 先頭のボタンへ移すと、終局の直後に押した Enter やスペースで「棋譜を開く」が押されてしまう
                onOpenAutoFocus={(e) => {
                    e.preventDefault();
                    contentRef.current?.focus();
                }}
                // 閉じたら操作の行の「結果を表示」がフォーカスを受け取るので、元の要素へ戻さない
                onCloseAutoFocus={(e) => e.preventDefault()}
                // 終局の瞬間に指そうとして盤を押しても、結果を見ないまま閉じないようにする
                onInteractOutside={(e) => e.preventDefault()}
                className="max-h-[calc(100dvh-32px)] w-[min(22rem,calc(100%-32px))] gap-3 p-4 focus-visible:outline-none landscape-phone:w-[min(40rem,calc(100%-32px))]"
            >
                <GameEndDialogBody {...contentProps} onDismiss={onDismiss} />
            </DialogContent>
        </Dialog>
    );
}

function GameEndDialogBody({
    result,
    kifu,
    playerNames,
    onDownloadKifu,
    analysisLog,
    onStartReview,
    onExit,
    onDismiss,
}: Omit<GameEndDialogProps, "open">): ReactElement {
    const reviewDescriptionId = useId();
    const { result: copyResult, copy } = useClipboardCopy();

    const usage = [
        { seat: "b", mark: "▲", name: playerNames.b, tone: "text-wafuu-shu" },
        { seat: "w", mark: "△", name: playerNames.w, tone: "text-wafuu-ai" },
    ] as const;
    const secondaryButton =
        "h-10 min-w-0 truncate rounded-lg bg-secondary px-2 text-sm font-semibold text-secondary-foreground hover:bg-secondary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

    return (
        <>
            {/* 横に倒したスマートフォンでは、結果と操作を左右に分け、操作を全部見せる */}
            <DialogBody className="flex flex-col gap-3 landscape-phone:grid landscape-phone:grid-cols-2 landscape-phone:items-center landscape-phone:gap-6">
                <div className="flex min-w-0 flex-col gap-3">
                    <DialogTitle className="text-center [overflow-wrap:anywhere]">
                        {formatGameResultTitle(result, playerNames)}
                    </DialogTitle>
                    <DialogDescription className="text-center">
                        {formatGameEndReason(result)}
                    </DialogDescription>

                    {/* 解析ログ開示 */}
                    {analysisLog.length > 0 && (
                        <div className="flex flex-col gap-1 rounded-md border border-border bg-muted/30 p-3 text-xs text-wafuu-sumi-light">
                            <p className="font-semibold text-wafuu-sumi">
                                {t("onlineGame.gameEnd.analysisUsageTitle")}
                            </p>
                            {usage.map(({ seat, mark, name, tone }) => (
                                <div key={seat} className="flex justify-between gap-2">
                                    <span title={name} className={`min-w-0 truncate ${tone}`}>
                                        {mark} {name}
                                    </span>
                                    <span className="shrink-0 whitespace-nowrap">
                                        {t("onlineGame.gameEnd.analysisUsesLabel", {
                                            count: analysisLog.filter(
                                                (entry) => entry.seat === seat,
                                            ).length,
                                        })}
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                <div className="flex min-w-0 flex-col gap-3 empty:hidden">
                    {onStartReview && (
                        <div className="flex flex-col gap-1">
                            <button
                                type="button"
                                onClick={onStartReview}
                                aria-describedby={reviewDescriptionId}
                                className="h-10 w-full rounded-lg bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                                {t("onlineGame.gameEnd.openKifuButton")}
                            </button>
                            <p id={reviewDescriptionId} className="text-xs text-wafuu-sumi-light">
                                {t("onlineGame.gameEnd.openKifuHint")}
                            </p>
                        </div>
                    )}
                    {kifu && (
                        <div className="grid grid-cols-2 gap-2">
                            <button
                                type="button"
                                onClick={() => void copy(kifu)}
                                aria-label={
                                    copyResult === "idle"
                                        ? t("onlineGame.gameEnd.copyKifuButton")
                                        : undefined
                                }
                                className={secondaryButton}
                            >
                                <span role="status">
                                    {copyResult === "copied"
                                        ? t("onlineGame.gameEnd.copiedMessage")
                                        : copyResult === "failed"
                                          ? t("onlineGame.result.copyFailedLabel")
                                          : t("common.copyButton")}
                                </span>
                            </button>
                            <button
                                type="button"
                                onClick={onDownloadKifu}
                                aria-label={t("onlineGame.gameEnd.downloadKifuButton")}
                                className={secondaryButton}
                            >
                                {t("nnue.library.downloadButton")}
                            </button>
                        </div>
                    )}
                </div>
            </DialogBody>

            <div className="grid shrink-0 auto-cols-fr grid-flow-col gap-2 border-t border-border pt-3">
                <button
                    type="button"
                    onClick={onDismiss}
                    className="h-10 min-w-0 truncate rounded-lg border border-border bg-card px-2 text-sm font-semibold text-wafuu-sumi hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    {t("onlineGame.gameEnd.viewBoardButton")}
                </button>
                {onExit && (
                    <button type="button" onClick={onExit} className={secondaryButton}>
                        {t("onlineGame.navigation.homeButton")}
                    </button>
                )}
            </div>
        </>
    );
}
