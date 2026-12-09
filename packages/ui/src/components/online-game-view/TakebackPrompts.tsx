import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "../alert-dialog";

/** 待ったを申請した側に、相手の応答を待っている間だけ出す */
export function TakebackPendingBanner({
    canCancel,
    onCancel,
}: {
    canCancel: boolean;
    onCancel: () => void;
}): ReactElement {
    return (
        <div className="flex items-center justify-between rounded-lg border border-wafuu-kincha/40 bg-wafuu-kincha/10 px-3 py-2 text-sm">
            <span className="text-wafuu-kincha">{t("onlineGame.takeback.pendingMessage")}</span>
            <button
                type="button"
                onClick={onCancel}
                disabled={!canCancel}
                className="ml-3 text-xs text-wafuu-sumi-light underline hover:text-wafuu-sumi disabled:opacity-50 disabled:cursor-not-allowed"
            >
                {t("onlineGame.takeback.withdrawButton")}
            </button>
        </div>
    );
}

/** 申請された側の承認ダイアログ。答えるまで閉じない（Esc や外側のクリックでは閉じない） */
export function TakebackApprovalDialog({
    open,
    onRespond,
}: {
    open: boolean;
    onRespond: (accept: boolean) => void;
}): ReactElement {
    return (
        <AlertDialog open={open}>
            <AlertDialogContent
                className="w-[min(300px,calc(100%-32px))]"
                onEscapeKeyDown={(event) => event.preventDefault()}
            >
                <AlertDialogHeader>
                    <AlertDialogTitle>{t("onlineGame.takeback.dialogTitle")}</AlertDialogTitle>
                    <AlertDialogDescription>
                        {t("onlineGame.takeback.dialogMessage")}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel onClick={() => onRespond(false)}>
                        {t("onlineGame.takeback.rejectButton")}
                    </AlertDialogCancel>
                    <AlertDialogAction onClick={() => onRespond(true)}>
                        {t("onlineGame.takeback.acceptButton")}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
