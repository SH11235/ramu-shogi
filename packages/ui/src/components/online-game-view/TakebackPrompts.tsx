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
 * どの手の取り消しかを盤で確かめられるよう、幕は透かし、盤の外（操作のある所）の下端に置く
 */
export function TakebackApprovalDialog({
    open,
    move,
    areaRef,
    onRespond,
}: {
    open: boolean;
    /** 取り消しを求められている手（棋譜と同じ書き方） */
    move: string;
    /** 箱を下端に揃えて重ねる領域（盤の外） */
    areaRef: RefObject<HTMLElement | null>;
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
                className="bottom-0 left-0 top-auto translate-x-0 translate-y-0 gap-2 p-3"
                onEscapeKeyDown={(event) => event.preventDefault()}
            >
                <AlertDialogTitle className="text-sm">
                    {t("onlineGame.takeback.dialogTitle")}
                </AlertDialogTitle>
                <AlertDialogDescription className="text-xs">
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
