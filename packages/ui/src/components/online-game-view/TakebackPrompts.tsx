import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement, RefObject } from "react";
import { useLayoutEffect, useState } from "react";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogTitle,
} from "../alert-dialog";

interface ScreenArea {
    left: number;
    bottom: number;
    width: number;
}

/**
 * 申請された側の承認ダイアログ。答えるまで閉じない（Esc や外側のクリックでは閉じない）。
 * どの手の取り消しかを盤で確かめられ、減っていく自分の時計も見えるよう、幕は透かし、箱は知らせの枠と
 * 操作の上に重ねる
 */
export function TakebackApprovalDialog({
    open,
    move,
    areaRef,
    compact,
    onRespond,
}: {
    open: boolean;
    /** 取り消しを求められている手（棋譜と同じ書き方） */
    move: string;
    /** 箱を下端に揃えて重ねる領域（知らせの枠と操作） */
    areaRef: RefObject<HTMLElement | null>;
    /** 領域が低く、題を出すと対局者の行に重なる（縦向きのスマホ） */
    compact: boolean;
    onRespond: (accept: boolean) => void;
}): ReactElement {
    const [area, setArea] = useState<ScreenArea | null>(null);
    useLayoutEffect(() => {
        if (!open) return;
        const measure = (): void => {
            const rect = areaRef.current?.getBoundingClientRect();
            if (!rect) return;
            setArea({
                left: rect.left,
                bottom: Math.max(0, window.innerHeight - rect.bottom),
                width: rect.width,
            });
        };
        measure();
        window.addEventListener("resize", measure);
        return () => window.removeEventListener("resize", measure);
    }, [open, areaRef]);

    return (
        <AlertDialog open={open}>
            <AlertDialogContent
                overlayProps={{ className: "bg-transparent backdrop-blur-none" }}
                style={area ?? undefined}
                className={cn(
                    "bottom-0 left-0 top-auto translate-x-0 translate-y-0",
                    compact ? "gap-1.5 p-2" : "gap-2 p-3",
                )}
                onEscapeKeyDown={(event) => event.preventDefault()}
            >
                <AlertDialogTitle className={compact ? "sr-only" : "text-sm"}>
                    {t("onlineGame.takeback.dialogTitle")}
                </AlertDialogTitle>
                <AlertDialogDescription className="text-xs leading-4 [word-break:auto-phrase]">
                    {t("onlineGame.takeback.requestedMoveDescription", { move })}
                </AlertDialogDescription>
                <div className="grid grid-cols-2 gap-2 [&>*]:min-w-0 [&>*]:px-2">
                    <AlertDialogCancel onClick={() => onRespond(false)}>
                        {t("onlineGame.takeback.rejectButton")}
                    </AlertDialogCancel>
                    <AlertDialogAction onClick={() => onRespond(true)}>
                        {t("onlineGame.takeback.acceptButton")}
                    </AlertDialogAction>
                </div>
            </AlertDialogContent>
        </AlertDialog>
    );
}
