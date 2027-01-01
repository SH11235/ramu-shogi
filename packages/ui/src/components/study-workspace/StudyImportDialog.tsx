import { t } from "@shogi/i18n";
import { type ReactElement, type ReactNode, type RefObject, useId } from "react";
import { Button } from "../button";
import {
    Dialog,
    DialogBody,
    DialogClose,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from "../dialog";
import { BottomSheet } from "../shogi-match/components/BottomSheet";
import { useIsMobile } from "../shogi-match/hooks/useMediaQuery";
import {
    StudyImportField,
    StudyImportFileButton,
    StudyImportMessage,
    type StudyImportOptions,
    StudyImportSubmitButton,
    useStudyKifuImport,
} from "./StudyImportForm";

/**
 * ノートを作るダイアログの下端の段。決める前の入力 1 行の下に、押せない理由・失敗の理由（2 行まで）と
 * 「キャンセル」・決定を並べる。狭い幅では理由を決定の真上に置く。高さの足りない横向きのスマホでは、全部を 1 行に並べる。
 */
export function StudyDialogActions({
    lead,
    message,
    submit,
}: {
    lead: ReactNode;
    message: ReactNode;
    submit: ReactNode;
}): ReactElement {
    return (
        <div className="grid shrink-0 grid-cols-1 gap-2 border-t border-border pt-3 [@media(max-height:640px)]:pt-2 landscape-phone:grid-cols-[minmax(min-content,1fr)_minmax(0,10rem)_auto] landscape-phone:items-center">
            <div className="flex h-10 min-w-0 items-center gap-2">{lead}</div>
            <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:gap-3 landscape-phone:contents">
                <div className="min-w-0 flex-1 text-right">{message}</div>
                <div className="flex justify-end gap-2">
                    <DialogClose asChild>
                        <Button type="button" variant="outline">
                            {t("common.dismissButton")}
                        </Button>
                    </DialogClose>
                    {submit}
                </div>
            </div>
        </div>
    );
}

/**
 * ダイアログの中の取り込みのフォーム。貼る欄だけが伸び縮みし、ほかの操作は下端に固定する。
 * `DialogHeader` と並べて、縦に並ぶ箱の中に置く。
 */
export function StudyImportDialogForm({
    control,
    submitLabel,
    children,
}: {
    control: ReturnType<typeof useStudyKifuImport>;
    submitLabel?: string;
    /** 「ファイルを選ぶ」の右に並べるもの（ほかの作り方への入口、保存先の説明）。 */
    children?: ReactNode;
}): ReactElement {
    return (
        <form
            className="flex min-h-0 flex-1 flex-col gap-3 [@media(max-height:640px)]:gap-2"
            onSubmit={control.submit}
        >
            <DialogBody className="flex flex-col">
                <StudyImportField
                    control={control}
                    className="min-h-24 flex-1"
                    textClassName="min-h-24 shrink grow basis-56 resize-none"
                />
            </DialogBody>
            <StudyDialogActions
                lead={
                    <>
                        <StudyImportFileButton
                            control={control}
                            className="shrink-0 max-sm:px-3 landscape-phone:px-3"
                        />
                        {children}
                    </>
                }
                message={<StudyImportMessage control={control} className="grid content-center" />}
                submit={<StudyImportSubmitButton control={control} label={submitLabel} />}
            />
        </form>
    );
}

/**
 * 研究ノートの一覧に重ねて開く、棋譜の取り込み。狭い画面と横向きのスマホでは下から出すシートにする。
 *
 * 貼った文・理由・取り込み中かどうかは呼び出し側が持つ（閉じている間に一覧が変わっても残す）。
 */
export function StudyImportDialog({
    open,
    onOpenChange,
    title,
    returnFocusRef,
    children,
    ...options
}: StudyImportOptions & {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title: string;
    /** 閉じたときにフォーカスを戻す、開くボタン。 */
    returnFocusRef: RefObject<HTMLElement | null>;
    /** ほかの作り方への入口、または保存先の説明。 */
    children?: ReactNode;
}): ReactElement {
    const control = useStudyKifuImport(options);
    const isMobile = useIsMobile();
    const formId = useId();
    const returnFocus = (event: Event): void => {
        event.preventDefault();
        returnFocusRef.current?.focus();
    };

    if (isMobile) {
        return (
            <BottomSheet
                open={open}
                onOpenChange={onOpenChange}
                title={title}
                height="full"
                onCloseAutoFocus={returnFocus}
                footer={<StudyImportSubmitButton control={control} form={formId} />}
                footerNote={<StudyImportMessage control={control} />}
            >
                <form
                    id={formId}
                    className="flex h-full flex-col gap-3 landscape-phone:flex-row"
                    onSubmit={control.submit}
                >
                    <StudyImportField
                        control={control}
                        className="flex-1"
                        textClassName="min-h-24 flex-1 resize-none"
                    />
                    <div className="flex shrink-0 flex-col gap-2 landscape-phone:w-1/2">
                        <StudyImportFileButton control={control} />
                        {children}
                    </div>
                </form>
            </BottomSheet>
        );
    }
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent
                className="max-h-[calc(100dvh-24px)] w-[min(720px,calc(100%-24px))]"
                onCloseAutoFocus={returnFocus}
            >
                <DialogHeader>
                    <DialogTitle>{title}</DialogTitle>
                </DialogHeader>
                <StudyImportDialogForm control={control}>{children}</StudyImportDialogForm>
            </DialogContent>
        </Dialog>
    );
}
