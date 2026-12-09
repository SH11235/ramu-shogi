/**
 * 研究ノートの表題を変えるダイアログ。スマートフォンでは表題を画面に出さない（パンくずに出る）ので、
 * 「メニュー」か、ページの見出しの表題から開く。
 */
import { STUDY_LIMITS } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { useRef, useState } from "react";
import { Button } from "../button";
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "../dialog";

interface StudyTitleDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title: string;
    /** 変えた表題を保存する（空や変わっていないときは呼ばない）。 */
    onCommit: (title: string) => void;
    fallbackFocusId?: string;
}

export function StudyTitleDialog({
    open,
    onOpenChange,
    title,
    onCommit,
    fallbackFocusId,
}: StudyTitleDialogProps): ReactElement {
    const opener = useRef<HTMLElement | null>(null);
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent
                className="w-[min(400px,calc(100%-24px))]"
                hasDescription
                onOpenAutoFocus={() => {
                    const active = document.activeElement;
                    opener.current =
                        active instanceof HTMLElement && active !== document.body ? active : null;
                }}
                onCloseAutoFocus={(event) => {
                    const target = opener.current?.isConnected
                        ? opener.current
                        : fallbackFocusId
                          ? document.getElementById(fallbackFocusId)
                          : null;
                    if (target) {
                        event.preventDefault();
                        target.focus();
                    }
                }}
            >
                {/* 開くたびに、いまの表題から書き始める。 */}
                {open && (
                    <TitleForm
                        title={title}
                        onSubmit={(next) => {
                            if (next !== title) onCommit(next);
                            onOpenChange(false);
                        }}
                    />
                )}
            </DialogContent>
        </Dialog>
    );
}

function TitleForm({
    title,
    onSubmit,
}: {
    title: string;
    onSubmit: (title: string) => void;
}): ReactElement {
    const [draft, setDraft] = useState(title);
    const next = Array.from(draft.trim()).slice(0, STUDY_LIMITS.titleLength).join("");
    return (
        <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
                event.preventDefault();
                if (next !== "") onSubmit(next);
            }}
        >
            <DialogHeader>
                <DialogTitle>{t("study.titleDialog.title")}</DialogTitle>
                <DialogDescription>{t("study.titleDialog.description")}</DialogDescription>
            </DialogHeader>
            <input
                type="text"
                aria-label={t("study.titleDialog.titleInputLabel")}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                className="h-10 rounded-md border border-border bg-background px-3 text-base text-wafuu-sumi focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <DialogFooter className="flex-row justify-end gap-2">
                <DialogClose asChild>
                    <Button type="button" variant="outline">
                        {t("common.dismissButton")}
                    </Button>
                </DialogClose>
                <Button type="submit" disabled={next === ""}>
                    {t("study.titleDialog.updateButton")}
                </Button>
            </DialogFooter>
        </form>
    );
}
