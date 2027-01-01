import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement, Ref } from "react";
import { useEffect, useRef } from "react";
import { ResignButton } from "./ResignButton";

const ACTION_BUTTON =
    "inline-flex h-10 min-w-0 items-center justify-center whitespace-nowrap rounded-md border border-border bg-background px-1 font-medium text-wafuu-sumi hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

interface OnlineGameActionsProps {
    /** row は等分の 1 行、grid は盤の横の列に置く 2 列の格子 */
    layout: "row" | "grid";
    /** 対局者の対局中の操作。観戦者と終局後は省く */
    play?: {
        resign: {
            disabled: boolean;
            isMyTurn: boolean;
            canResign: boolean;
            onResign: () => void;
        };
        /** 待ったのある部屋だけ */
        takeback?: { disabled: boolean; onRequest: () => void };
        /** パス権のある部屋だけ */
        pass?: { disabled: boolean; onPass: () => void };
    };
    /** 観戦者の対局中だけ */
    onStopWatching?: () => void;
    /** 終局後。結果のダイアログを閉じたら、このボタンがフォーカスを受け取る */
    result?: { dialogClosed: boolean; onReopen: () => void };
    /** 棋譜と解析を右の列に出している間は省く */
    onOpenKifu?: () => void;
    kifuButtonRef?: Ref<HTMLButtonElement>;
    analysis?: {
        /** 回数を決めた部屋の対局中だけ、残りの回数 */
        remaining: number | null;
        buttonRef?: Ref<HTMLButtonElement>;
        onOpen: () => void;
    };
    className?: string;
}

/**
 * 盤の下（または横）の操作。並びは部屋の設定で決まり、対局中は個数も位置も変えない。押せない間は
 * 消さずに無効にする。
 */
export function OnlineGameActions({
    layout,
    play,
    onStopWatching,
    result,
    onOpenKifu,
    kifuButtonRef,
    analysis,
    className,
}: OnlineGameActionsProps): ReactElement {
    const button = cn(ACTION_BUTTON, layout === "row" ? "flex-1 text-xs" : "text-sm");
    // 観戦中と終局後は、棋譜・解析より先に使う操作を 1 段目の幅いっぱいに置く
    const leadButton = cn(button, layout === "grid" && "col-span-2");
    return (
        <div
            data-game-actions=""
            className={cn(
                layout === "row" ? "flex gap-1" : "grid auto-rows-max grid-cols-2 content-start",
                className,
            )}
        >
            {play && (
                <>
                    <ResignButton
                        {...play.resign}
                        className={cn(button, "text-destructive hover:text-destructive")}
                    />
                    {play.takeback && (
                        <button
                            type="button"
                            onClick={play.takeback.onRequest}
                            disabled={play.takeback.disabled}
                            className={button}
                        >
                            {t("onlineGame.match.takebackButton")}
                        </button>
                    )}
                    {play.pass && (
                        <button
                            type="button"
                            onClick={play.pass.onPass}
                            disabled={play.pass.disabled}
                            className={button}
                        >
                            {t("onlineGame.match.passButton")}
                        </button>
                    )}
                </>
            )}
            {onStopWatching && (
                <button type="button" onClick={onStopWatching} className={leadButton}>
                    {t("onlineGame.actions.stopWatchingButton")}
                </button>
            )}
            {result && <ShowResultButton {...result} className={leadButton} />}
            {onOpenKifu && (
                <button ref={kifuButtonRef} type="button" onClick={onOpenKifu} className={button}>
                    {t("onlineGame.match.kifuTab")}
                </button>
            )}
            {analysis && (
                <button
                    ref={analysis.buttonRef}
                    type="button"
                    onClick={analysis.onOpen}
                    aria-label={
                        analysis.remaining === null
                            ? t("onlineGame.match.analysisTab")
                            : `${t("onlineGame.match.analysisTab")} ${t("onlineGame.analysis.remainingUsesLabel", { count: analysis.remaining })}`
                    }
                    className={cn(button, "text-wafuu-ai")}
                >
                    {t("onlineGame.actions.analysisShortButton")}
                    {analysis.remaining !== null && (
                        <span className="ml-1 tabular-nums">{analysis.remaining}</span>
                    )}
                </button>
            )}
        </div>
    );
}

function ShowResultButton({
    dialogClosed,
    onReopen,
    className,
}: {
    dialogClosed: boolean;
    onReopen: () => void;
    className: string;
}): ReactElement {
    const buttonRef = useRef<HTMLButtonElement>(null);
    // 押したボタンはダイアログごと消えるので、開き直すボタンへフォーカスを移す。スクロールさせると
    // 見ようとした盤が画面の外へ押し出される
    useEffect(() => {
        if (dialogClosed) buttonRef.current?.focus({ preventScroll: true });
    }, [dialogClosed]);
    return (
        <button ref={buttonRef} type="button" onClick={onReopen} className={className}>
            {t("onlineGame.result.showResultButton")}
        </button>
    );
}
