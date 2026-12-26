import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import { type ClipboardEvent, useEffect, useEffectEvent, useRef } from "react";
import { useGive } from "./context";

/** 手で直している途中の棋譜を、1 字ごとに読まない。 */
const EDIT_DELAY = 800;

/** 貼り付け欄の中身。貼った時点で読む。 */
export function PasteEditor() {
    const { editor, edit, receiveText, receiveFile, chooseFile } = useGive();
    const text = editor?.text ?? "";
    /** まだ読んでいない、手で直した字。貼った字は待たずに読む。 */
    const pending = useRef<"typed" | "pasted" | null>(null);

    const read = useEffectEvent(() => {
        pending.current = null;
        if (text.trim()) void receiveText(text);
    });
    useEffect(() => {
        if (!text || pending.current === null) return;
        const timer = setTimeout(read, pending.current === "pasted" ? 0 : EDIT_DELAY);
        return () => clearTimeout(timer);
    }, [text]);

    function onPaste(event: ClipboardEvent) {
        pending.current = "pasted";
        const [file] = event.clipboardData.files;
        if (!file || event.clipboardData.getData("text/plain")) return;
        event.preventDefault();
        void receiveFile(file);
    }

    return (
        <div className="flex flex-col gap-2">
            <textarea
                rows={3}
                value={text}
                aria-label={t("bookPage.give.placeholder")}
                placeholder={t("bookPage.give.placeholder")}
                aria-invalid={editor?.failure != null}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                onPaste={onPaste}
                onChange={(event) => {
                    pending.current ??= "typed";
                    edit(event.currentTarget.value);
                }}
                className="w-full resize-none rounded-md border border-input bg-background p-2 text-base text-wafuu-sumi placeholder:text-wafuu-sumi-light focus-visible:outline-none focus-visible:focus-ring"
            />
            {editor?.failure && (
                <p role="alert" className="text-sm text-destructive">
                    {editor.failure}
                </p>
            )}
            <Button variant="outline" className="self-start" onClick={() => void chooseFile()}>
                {t("bookPage.give.chooseFile")}
            </Button>
        </div>
    );
}
