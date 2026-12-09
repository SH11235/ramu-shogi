import { t } from "@shogi/i18n";
import type { GameResult } from "@shogi/match-client";
import type { ReactElement } from "react";
import { useId, useRef } from "react";
import { useClipboardCopy } from "../../hooks/useClipboardCopy";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../dialog";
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
                // 閉じたら盤の下の「結果を表示」がフォーカスを受け取るので、元の要素へ戻さない
                onCloseAutoFocus={(e) => e.preventDefault()}
                // 終局の瞬間に指そうとして盤を押しても、結果を見ないまま閉じないようにする
                onInteractOutside={(e) => e.preventDefault()}
                className="w-fit min-w-[280px] max-w-[min(24rem,calc(100%-32px))] max-h-[calc(100%-32px)] overflow-y-auto focus-visible:outline-none"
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

    const bAnalysisCount = analysisLog.filter((e) => e.seat === "b").length;
    const wAnalysisCount = analysisLog.filter((e) => e.seat === "w").length;

    return (
        <>
            <DialogTitle className="mb-3 text-center">
                {formatGameResultTitle(result, playerNames)}
            </DialogTitle>
            <DialogDescription className="mb-5 text-center">
                {formatGameEndReason(result)}
            </DialogDescription>

            {/* 解析ログ開示 */}
            {analysisLog.length > 0 && (
                <div className="mb-4 rounded-md border border-border bg-muted/30 p-3">
                    <p className="mb-2 text-xs font-semibold text-wafuu-sumi">
                        {t("onlineGame.gameEnd.analysisUsageTitle")}
                    </p>
                    <div className="flex flex-col gap-1 text-xs text-wafuu-sumi-light">
                        <div className="flex justify-between">
                            <span className="text-wafuu-shu">▲ {playerNames.b}</span>
                            <span>
                                {t("onlineGame.gameEnd.analysisUsesLabel", {
                                    count: bAnalysisCount,
                                })}
                            </span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-wafuu-ai">△ {playerNames.w}</span>
                            <span>
                                {t("onlineGame.gameEnd.analysisUsesLabel", {
                                    count: wAnalysisCount,
                                })}
                            </span>
                        </div>
                    </div>
                </div>
            )}

            <div className="flex flex-col gap-2">
                {onStartReview && (
                    <>
                        <button
                            type="button"
                            onClick={onStartReview}
                            aria-describedby={reviewDescriptionId}
                            className="w-full rounded-lg bg-primary py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
                        >
                            {t("onlineGame.gameEnd.openKifuButton")}
                        </button>
                        <p id={reviewDescriptionId} className="text-xs text-wafuu-sumi-light">
                            {t("onlineGame.gameEnd.openKifuHint")}
                        </p>
                    </>
                )}
                {kifu && (
                    <>
                        <button
                            type="button"
                            onClick={() => void copy(kifu)}
                            className="w-full rounded-lg bg-secondary py-2 text-sm font-semibold text-secondary-foreground hover:bg-secondary/80"
                        >
                            {copyResult === "copied"
                                ? t("onlineGame.gameEnd.copiedMessage")
                                : t("onlineGame.gameEnd.copyKifuButton")}
                        </button>
                        <button
                            type="button"
                            onClick={onDownloadKifu}
                            className="w-full rounded-lg bg-secondary py-2 text-sm font-semibold text-secondary-foreground hover:bg-secondary/80"
                        >
                            {t("onlineGame.gameEnd.downloadKifuButton")}
                        </button>
                        <p
                            role={copyResult === "failed" ? "alert" : undefined}
                            aria-hidden={copyResult !== "failed"}
                            className={`text-xs text-destructive ${copyResult === "failed" ? "" : "invisible"}`}
                        >
                            {t("onlineGame.gameEnd.copyKifuError")}
                        </p>
                    </>
                )}
                {onExit && (
                    <button
                        type="button"
                        onClick={onExit}
                        className="w-full rounded-lg bg-secondary py-2 text-sm font-semibold text-secondary-foreground hover:bg-secondary/80"
                    >
                        {t("onlineGame.navigation.homeButton")}
                    </button>
                )}
                <button
                    type="button"
                    onClick={onDismiss}
                    className="w-full rounded-lg border border-border bg-card py-2 text-sm font-semibold text-wafuu-sumi hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    {t("onlineGame.gameEnd.viewBoardButton")}
                </button>
            </div>
        </>
    );
}
