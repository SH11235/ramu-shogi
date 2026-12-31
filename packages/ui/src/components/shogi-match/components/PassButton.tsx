/**
 * パスボタンコンポーネント
 *
 * パス手を実行するためのボタン。
 * - パス可能かどうかの状態に応じて有効/無効を切り替え
 * - 無効時はツールチップで理由を表示
 * - 確認ダイアログ（オプション）
 */

import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { useState } from "react";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "../../alert-dialog";
import { Button } from "../../button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../../tooltip";

/** パス不可の理由 */
export type PassDisabledReason =
    | "in-check" // 王手されている
    | "no-rights" // パス権がない
    | "not-your-turn" // 自分の手番ではない
    | "disabled" // パス権機能が無効
    | "match-not-running" // 対局中でない
    | "checking"; // 合法手判定中

interface PassButtonProps {
    /** パス可能かどうか */
    canPass: boolean;
    /** パス不可の理由（ツールチップ表示用） */
    disabledReason?: PassDisabledReason;
    /** パスボタン押下時のコールバック */
    onPass: () => void;
    /** 確認ダイアログを表示するかどうか */
    showConfirmDialog?: boolean;
    /** 残りパス権数（確認ダイアログで表示） */
    remainingPassRights?: number;
    /** ボタンの文字に残りの回数を添えるか（残りを別に書く場所が無いスマホの対局画面） */
    showRemaining?: boolean;
    /** コンパクト表示（モバイル用） */
    compact?: boolean;
    /** 追加のクラス名 */
    className?: string;
}

/**
 * パス不可の理由をユーザー向けメッセージに変換
 */
function getDisabledReasonMessage(reason?: PassDisabledReason): string {
    switch (reason) {
        case "in-check":
            return t("match.pass.inCheckMessage");
        case "no-rights":
            return t("match.pass.noRightsMessage");
        case "not-your-turn":
            return t("match.pass.notYourTurnMessage");
        case "disabled":
            return t("match.pass.disabledMessage");
        case "match-not-running":
            return t("match.pass.notPlayingMessage");
        case "checking":
            return t("match.pass.checkingLegalMovesMessage");
        default:
            return t("match.pass.unavailableMessage");
    }
}

/**
 * パスボタンコンポーネント
 */
export function PassButton({
    canPass,
    disabledReason,
    onPass,
    showConfirmDialog = false,
    remainingPassRights,
    showRemaining = false,
    compact = false,
    className,
}: PassButtonProps): ReactElement {
    const [isDialogOpen, setIsDialogOpen] = useState(false);

    const handleClick = () => {
        if (!canPass) return;
        if (showConfirmDialog) {
            setIsDialogOpen(true);
        } else {
            onPass();
        }
    };

    const handleConfirm = () => {
        setIsDialogOpen(false);
        onPass();
    };

    const button = (
        <Button
            variant={canPass ? "outline" : "ghost"}
            size={compact ? "sm" : "default"}
            disabled={!canPass}
            onClick={handleClick}
            className={cn("min-w-[4rem]", className)}
            aria-label={
                canPass ? t("match.pass.confirmButton") : getDisabledReasonMessage(disabledReason)
            }
        >
            {showRemaining && remainingPassRights !== undefined
                ? t("match.playerBar.passRightsShortLabel", { remaining: remainingPassRights })
                : t("match.pass.button")}
        </Button>
    );

    // パス不可の場合はツールチップで理由を表示
    const buttonWithTooltip = !canPass ? (
        <TooltipProvider>
            <Tooltip>
                <TooltipTrigger asChild>
                    <span className="inline-block">{button}</span>
                </TooltipTrigger>
                <TooltipContent>
                    <p>{getDisabledReasonMessage(disabledReason)}</p>
                </TooltipContent>
            </Tooltip>
        </TooltipProvider>
    ) : (
        button
    );

    return (
        <>
            {buttonWithTooltip}
            <AlertDialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t("match.pass.confirmTitle")}</AlertDialogTitle>
                        <AlertDialogDescription>
                            {remainingPassRights !== undefined && (
                                <span className="block mb-2">
                                    {t("match.pass.remainingRightsLabel", {
                                        count: remainingPassRights,
                                    })}
                                </span>
                            )}
                            {t("match.pass.confirmDescription")}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter className="sm:justify-center gap-2">
                        <AlertDialogCancel>{t("common.dismissButton")}</AlertDialogCancel>
                        <AlertDialogAction onClick={handleConfirm}>
                            {t("match.pass.confirmButton")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
