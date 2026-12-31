import type { NnueMeta, PresetWithStatus } from "@shogi/app-core";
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
import type { NnueAccountFile } from "./types";

/** 両方にある AI を消すとき、アカウントの分も消すか（device はこの端末から外すだけ） */
export type DeleteScope = "device" | "both";

export type PendingDelete =
    | { kind: "device"; meta: NnueMeta; accountFile: NnueAccountFile | null }
    | { kind: "account"; file: NnueAccountFile }
    | { kind: "preset"; preset: PresetWithStatus };

export function DeleteModelDialog({
    target,
    deviceLabel,
    onCancel,
    onConfirm,
    onCloseAutoFocus,
}: {
    target: PendingDelete;
    deviceLabel: string;
    onCancel: () => void;
    onConfirm: (scope: DeleteScope) => void;
    /** 閉じた後のフォーカスの行き先を決める */
    onCloseAutoFocus: (event: Event) => void;
}): ReactElement {
    const name =
        target.kind === "preset"
            ? target.preset.config.displayName
            : target.kind === "account"
              ? target.file.originalFilename
              : target.meta.displayName;
    const description =
        target.kind === "account"
            ? t("nnue.library.deleteAccountFileMessage")
            : target.kind === "preset"
              ? t("nnue.library.deletePresetMessage", { deviceLabel })
              : target.accountFile
                ? t("nnue.library.deleteBothMessage", { deviceLabel })
                : t("nnue.library.deleteLocalFileMessage", { deviceLabel });
    const hasAccountCopy = target.kind === "device" && target.accountFile !== null;
    return (
        <AlertDialog open onOpenChange={(open) => !open && onCancel()}>
            <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
                <AlertDialogHeader>
                    <AlertDialogTitle>
                        {t("nnue.library.deleteModelTitle", { name })}
                    </AlertDialogTitle>
                    <AlertDialogDescription>{description}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>{t("common.dismissButton")}</AlertDialogCancel>
                    {hasAccountCopy && (
                        // 「削除」と書くとアカウントそのものを消すと読まれるので、この端末から「外す」と言う。
                        <AlertDialogAction
                            className="border border-input bg-background text-wafuu-sumi shadow-none hover:bg-muted/50"
                            onClick={() => onConfirm("device")}
                        >
                            {t("nnue.library.removeFromDeviceButton", { deviceLabel })}
                        </AlertDialogAction>
                    )}
                    <AlertDialogAction
                        className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                        onClick={() => onConfirm("both")}
                    >
                        {t("common.deleteButton")}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
