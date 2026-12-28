import { t } from "@shogi/i18n";
import { CloseIconButton } from "@shogi/ui/components/close-icon-button";
import { SECTION_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import { Button } from "@shogi/ui/primitives/button";
import { type ClipboardEvent, type ReactNode, useEffect, useEffectEvent, useRef } from "react";
import { useGive } from "./context";

interface PasteEditorProps {
    title: ReactNode;
    /** 開いてすぐ、空の欄にキーで貼れるようにする。タッチの画面では、キーボードが出て欄を覆うので省く。 */
    focuses?: boolean;
}

/** 貼り付け欄を開くボタンと、欄の題。 */
export const pasteLabel = (places: boolean) =>
    places ? t("bookPage.place.paste") : t("bookPage.give.paste");

/** 貼り付け欄の中身。［開く］か［並べる］を押すまで、いまの画面を替えない。貼ったらそのボタンへ移り、Enter で進める。 */
export function PasteEditor({ title, focuses = false }: PasteEditorProps) {
    const { editor, places, edit, submit, receiveFile, chooseFile, closeEditor } = useGive();
    const text = editor?.text ?? "";
    const placeholder = places
        ? t("bookPage.place.pastePlaceholder")
        : t("bookPage.give.placeholder");
    const input = useRef<HTMLTextAreaElement>(null);
    const open = useRef<HTMLButtonElement>(null);
    const typed = useRef(false);

    const focus = useEffectEvent(() => {
        if (text) {
            if (!typed.current) open.current?.focus();
        } else if (focuses) {
            input.current?.focus();
        }
    });
    useEffect(() => focus(), [text]);

    function onPaste(event: ClipboardEvent) {
        const [file] = event.clipboardData.files;
        const pasted = event.clipboardData.getData("text/plain");
        if (pasted) {
            // 前に写した棋譜の途中に混ぜない。打ち始めた後は、カーソルの所に入れる。
            if (typed.current && event.target === input.current) return;
            event.preventDefault();
            edit(pasted);
        } else if (file) {
            event.preventDefault();
            void receiveFile(file);
        }
    }

    return (
        <form
            className="flex flex-col gap-2"
            onPaste={onPaste}
            onSubmit={(event) => {
                event.preventDefault();
                void submit();
            }}
        >
            <div className="flex items-center justify-between">
                {title}
                <CloseIconButton className="size-10" onClick={closeEditor} />
            </div>
            <textarea
                ref={input}
                rows={5}
                value={text}
                aria-label={placeholder}
                placeholder={placeholder}
                aria-invalid={editor?.failure != null}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                onChange={(event) => {
                    typed.current = true;
                    edit(event.currentTarget.value);
                }}
                className="w-full resize-none rounded-md border border-input bg-background p-2 text-base text-wafuu-sumi placeholder:text-wafuu-sumi-light outline-none focus-visible:border-wafuu-sumi aria-[invalid=true]:border-destructive"
            />
            {editor?.failure && (
                <p role="alert" className="text-sm text-destructive">
                    {editor.failure}
                </p>
            )}
            <div className="flex items-center justify-between gap-2">
                {!places && (
                    <Button type="button" variant="outline" onClick={() => void chooseFile()}>
                        {t("bookPage.give.chooseFile")}
                    </Button>
                )}
                <Button ref={open} type="submit" className="ms-auto" disabled={!text.trim()}>
                    {places ? t("bookPage.place.pasteSubmit") : t("bookPage.open.open")}
                </Button>
            </div>
        </form>
    );
}

/** ボタンの下に重ねる貼り付け欄の中身。 */
export function PastePopover() {
    const { places } = useGive();
    return (
        <PasteEditor
            focuses
            title={<h2 className={SECTION_TITLE_CLASS}>{pasteLabel(places)}</h2>}
        />
    );
}
