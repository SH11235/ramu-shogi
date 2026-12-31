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
    AlertDialogTrigger,
} from "../alert-dialog";

interface ResignButtonProps {
    /** つながっていない間は押せない */
    disabled: boolean;
    isMyTurn: boolean;
    canResign: boolean;
    onResign: () => void;
    className?: string;
}

/**
 * 投了は取り消せないので、確かめてから送る（スマホでは隣の「棋譜」「待った」と押し間違えやすい）。
 * 終局したら呼び出し側がボタンごと消すので、確かめている途中でも閉じる（相手の投了・時間切れ）
 */
export function ResignButton({
    disabled,
    isMyTurn,
    canResign,
    onResign,
    className,
}: ResignButtonProps): ReactElement {
    const [isConfirmOpen, setIsConfirmOpen] = useState(false);
    return (
        <AlertDialog open={isConfirmOpen} onOpenChange={setIsConfirmOpen}>
            <AlertDialogTrigger asChild>
                <button type="button" disabled={disabled} className={className}>
                    {t("onlineGame.resign.triggerButton")}
                </button>
            </AlertDialogTrigger>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{t("onlineGame.resign.dialogTitle")}</AlertDialogTitle>
                    <AlertDialogDescription>
                        {/* 切れている間（自分の手番でも押せない）は、上の接続の案内に任せる。 */}
                        {isMyTurn
                            ? t("onlineGame.resign.confirmMessage")
                            : t("onlineGame.resign.wrongTurnMessage")}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>{t("common.dismissButton")}</AlertDialogCancel>
                    <AlertDialogAction onClick={onResign} disabled={!canResign}>
                        {t("onlineGame.resign.confirmButton")}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
