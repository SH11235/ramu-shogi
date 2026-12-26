import { t } from "@shogi/i18n";
import { CloseIconButton } from "@shogi/ui/components/close-icon-button";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@shogi/ui/primitives/sheet";
import { type ReactNode, useEffect, useEffectEvent } from "react";
import { useCloseOnBack } from "../viewer/useOverlay";
import { type Give, GiveContext } from "./context";
import { DropLayer } from "./DropLayer";
import { PasteEditor } from "./PasteEditor";
import { type GiveTarget, useReceive } from "./useReceive";

const TAKES_PASTE = 'input, textarea, select, [contenteditable], [role="dialog"]';

interface GiveProviderProps {
    target: GiveTarget;
    /** 貼り付け欄の出し方。`popover` なら `PasteButton` の下に出る。 */
    surface: Give["surface"];
    children: ReactNode;
}

/** 画面のどこでも、落とされたものと Ctrl+V を受ける。 */
export function GiveProvider({ target, surface, children }: GiveProviderProps) {
    const receive = useReceive(target);
    const give = { ...receive, surface };
    const { editor, closeEditor } = receive;
    useCloseOnBack(editor !== null, closeEditor);

    const onPaste = useEffectEvent((event: ClipboardEvent) => {
        const from = event.target;
        if (event.defaultPrevented || !event.clipboardData) return;
        if (from instanceof Element && from.closest(TAKES_PASTE)) return;
        event.preventDefault();
        const text = event.clipboardData.getData("text/plain");
        const [file] = event.clipboardData.files;
        void (file && !text.trim() ? give.receiveFile(file) : give.receiveText(text));
    });
    useEffect(() => {
        const listener = (event: ClipboardEvent) => onPaste(event);
        window.addEventListener("paste", listener);
        return () => window.removeEventListener("paste", listener);
    }, []);

    return (
        <GiveContext value={give}>
            {children}
            <DropLayer />
            <Sheet
                open={surface === "sheet" && editor !== null}
                onOpenChange={(open) => !open && closeEditor()}
            >
                <SheetContent
                    side="bottom"
                    className="flex flex-col gap-2 p-4 pb-[max(env(safe-area-inset-bottom),1rem)]"
                    onOpenAutoFocus={(event) => {
                        if (!(event.currentTarget instanceof HTMLElement)) return;
                        event.preventDefault();
                        event.currentTarget.querySelector("textarea")?.focus();
                    }}
                >
                    <div className="flex items-center justify-between">
                        <SheetTitle>{t("bookPage.give.paste")}</SheetTitle>
                        <SheetClose asChild>
                            <CloseIconButton className="size-10" />
                        </SheetClose>
                    </div>
                    <PasteEditor />
                </SheetContent>
            </Sheet>
        </GiveContext>
    );
}
