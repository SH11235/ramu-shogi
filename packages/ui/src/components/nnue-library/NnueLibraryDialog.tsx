import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { useRef, useState } from "react";
import { Button } from "../button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../dialog";
import { NnueLibrary } from "./NnueLibrary";
import type { NnueAccountStore, NnueSpeedSupport } from "./types";

interface NnueLibraryDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    manifestUrl?: string;
    fallbackIconUrl?: string;
    account?: NnueAccountStore;
    onRequestFilePath?: () => Promise<string | null>;
    /** 開いた理由（解析用の AI が未ダウンロードなど） */
    openReason?: string;
    onClearOpenReason?: () => void;
    /** 対局中は、使っている AI を消せないようにする */
    isMatchActive?: boolean;
    speed?: NnueSpeedSupport;
}

function reasonMessage(reason: string): string {
    if (reason === "missing-sente") return t("nnue.dialog.missingSenteMessage");
    if (reason === "missing-gote") return t("nnue.dialog.missingGoteMessage");
    if (reason === "missing-analysis") return t("nnue.dialog.missingAnalysisMessage");
    return reason;
}

/**
 * 画面を離れられないとき（対局中・オンライン対局の部屋・Desktop）に、AI の一覧をその場で開く。
 */
export function NnueLibraryDialog({
    open,
    onOpenChange,
    openReason,
    onClearOpenReason,
    isMatchActive = false,
    ...libraryProps
}: NnueLibraryDialogProps): ReactElement {
    // 閉じると中身ごと作り直され、続いている追加や削除を見失って同じ操作をやり直せてしまうので、終わるまで
    // 閉じさせない。ダウンロードは NnueProvider が続けるので、途中でも閉じられる。
    const opener = useRef<HTMLElement | null>(null);
    const [isBusy, setIsBusy] = useState(false);
    const handleOpenChange = (next: boolean) => {
        if (!next && isBusy) return;
        onOpenChange(next);
    };
    return (
        <Dialog open={open} onOpenChange={handleOpenChange}>
            <DialogContent
                onOpenAutoFocus={() => {
                    opener.current =
                        document.activeElement instanceof HTMLElement
                            ? document.activeElement
                            : null;
                }}
                onCloseAutoFocus={(event) => {
                    if (opener.current?.isConnected) {
                        event.preventDefault();
                        opener.current.focus();
                    }
                }}
                className="flex h-[min(560px,calc(100dvh-24px))] max-h-none w-[min(760px,calc(100%-24px))] flex-col gap-2 overflow-hidden p-4 sm:p-5"
            >
                <DialogHeader className="text-left">
                    <DialogTitle>{t("nnue.dialog.title")}</DialogTitle>
                </DialogHeader>
                <NnueLibrary
                    {...libraryProps}
                    lockedReason={isMatchActive ? t("nnue.dialog.lockedMessage") : undefined}
                    onBusyChange={setIsBusy}
                    openNotice={
                        openReason
                            ? { text: reasonMessage(openReason), onDismiss: onClearOpenReason }
                            : undefined
                    }
                    footerAction={
                        <Button
                            variant="secondary"
                            disabled={isBusy}
                            title={isBusy ? t("nnue.dialog.busyCloseHint") : undefined}
                            onClick={() => handleOpenChange(false)}
                        >
                            {t("common.closeButton")}
                        </Button>
                    }
                />
            </DialogContent>
        </Dialog>
    );
}
