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
 * 読み筋を変化として足す前の確認。読んでいる間は候補手の行が入れ替わり、消えることもあるので、
 * 行の中ではなく画面に置く。
 */
export function StudyAddVariationDialog({
    moves,
    onCloseAutoFocus,
    onCancel,
    onConfirm,
}: {
    /** 足す手順の表記。 */
    moves: string;
    onCloseAutoFocus: (event: Event) => void;
    onCancel: () => void;
    onConfirm: () => void;
}): ReactElement {
    return (
        <AlertDialog defaultOpen onOpenChange={(open) => !open && onCancel()}>
            <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
                <AlertDialogHeader>
                    <AlertDialogTitle>{t("study.addVariation.title")}</AlertDialogTitle>
                    <AlertDialogDescription asChild>
                        <div className="flex flex-col gap-2">
                            {/* 送る箱に余白を持たせると、隠れた行が余白に透けて見える。 */}
                            <span className="rounded-md border border-border bg-muted px-3 py-2 font-medium text-wafuu-sumi">
                                <span className="block max-h-[7.5rem] overflow-y-auto overscroll-contain">
                                    {moves}
                                </span>
                            </span>
                            <span>{t("study.addVariation.description")}</span>
                        </div>
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>{t("common.dismissButton")}</AlertDialogCancel>
                    <AlertDialogAction
                        data-usage-action="study.pv_add_variation"
                        onClick={onConfirm}
                    >
                        {t("study.addVariation.confirmButton")}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
