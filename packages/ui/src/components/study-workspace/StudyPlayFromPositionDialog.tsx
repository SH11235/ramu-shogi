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

/**
 * 「ここから対局」の前の確認。押すとページを移るので、どの局面から始まるか・移った先で何を選べるか・
 * ノートに戻れることを知らせてから移る。
 */
export function StudyPlayFromPositionDialog({
    open,
    positionTitle,
    turnLabel,
    returnFocusTo,
    onCancel,
    onConfirm,
}: {
    open: boolean;
    /** 「28手目 ☖8三飛(82)」「開始局面」。 */
    positionTitle: string;
    /** 「☗先手番」「☖後手番」。 */
    turnLabel: string;
    /**
     * 閉じたときにフォーカスを戻す先。開いたボタンには Radix の Trigger を付けていない（スマートフォンでは
     * メニューの中の項目で、閉じるころには消えている）ので、呼び出し側が決める。
     */
    returnFocusTo: () => HTMLElement | null;
    onCancel: () => void;
    onConfirm: () => void;
}): ReactElement {
    return (
        <AlertDialog
            open={open}
            onOpenChange={(next) => {
                if (!next) onCancel();
            }}
        >
            <AlertDialogContent
                onCloseAutoFocus={(event) => {
                    const target = returnFocusTo();
                    if (!target) return;
                    event.preventDefault();
                    target.focus();
                }}
            >
                <AlertDialogHeader>
                    <AlertDialogTitle>{t("study.playFromPosition.title")}</AlertDialogTitle>
                    {/* 局面と手番も説明に含め、開いたときに読み上げで伝わるようにする。 */}
                    <AlertDialogDescription asChild>
                        <div className="flex flex-col gap-2">
                            <span className="flex items-baseline gap-2 rounded-md border border-border bg-muted px-3 py-2">
                                <span className="font-semibold text-wafuu-sumi">
                                    {positionTitle}
                                </span>
                                <span className="text-xs">{turnLabel}</span>
                            </span>
                            <span>{t("study.playFromPosition.description")}</span>
                        </div>
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>{t("common.dismissButton")}</AlertDialogCancel>
                    <AlertDialogAction onClick={onConfirm}>
                        {t("study.playFromPosition.confirmButton")}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
