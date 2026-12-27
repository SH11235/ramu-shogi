import type { BookSource } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { useRef, useState } from "react";
import { pickWithInput } from "../open/pickFile";
import type { Give, PasteEditorState } from "./context";
import { type Given, readGivenFile, readGivenText } from "./read";
import type { GivenRecord } from "./record";

/** 渡されたものの行き先。 */
export interface GiveTarget {
    openRecord(record: GivenRecord): void;
    openImage(image: File): void;
    openBook(source: BookSource): void;
    /** 貼り付け欄の外で断るとき。 */
    refuse(message: string): void;
}

/** 読めなかった字を欄に出す長さ。切れ目の無い長い字は、並べるだけで画面が止まる。 */
const SHOWN_LENGTH = 50_000;
const EMPTY: PasteEditorState = { text: "", failure: null };

/** 渡されたものを読み、行き先へ届ける。読んでいる間に次を渡されたら、前のものは捨てる。 */
export function useReceive({
    openRecord,
    openImage,
    openBook,
    refuse,
}: GiveTarget): Omit<Give, "surface"> {
    const [editor, setEditor] = useState<PasteEditorState | null>(null);
    const latest = useRef(0);

    function accept(given: Given) {
        switch (given.kind) {
            case "empty":
                return;
            case "unreadable":
                return setEditor({
                    text: given.text.slice(0, SHOWN_LENGTH),
                    failure: t("bookPage.give.unreadable"),
                });
            case "unknownFile": {
                const failure = t("bookPage.give.unknownFile");
                if (editor) return setEditor({ ...editor, failure });
                return refuse(failure);
            }
        }
        setEditor(null);
        if (given.kind === "record") return openRecord(given.record);
        if (given.kind === "image") return openImage(given.file);
        const { file, handle } = given;
        openBook({ kind: "file", file, ...(handle && { handle }) });
    }

    async function receive(reading: Given | Promise<Given>) {
        latest.current += 1;
        const mine = latest.current;
        const given = await reading;
        if (mine === latest.current) accept(given);
    }

    async function readFile(...[file, handle]: Parameters<Give["receiveFile"]>): Promise<Given> {
        try {
            return await readGivenFile(file, await handle);
        } catch {
            // フォルダなど、読もうとすると投げるものがある。
            return { kind: "unknownFile" };
        }
    }

    async function paste() {
        latest.current += 1;
        const mine = latest.current;
        // 許可されないときと、読む口が無いときは、手で貼ってもらう。
        const reading = navigator.clipboard?.readText?.().catch(() => "");
        setEditor(EMPTY);
        const text = (await reading) ?? "";
        const fits = text.length <= SHOWN_LENGTH && readGivenText(text).kind === "record";
        if (!fits || mine !== latest.current) return;
        setEditor((now) => (now === EMPTY ? { text, failure: null } : now));
    }

    const receiveText = (text: string) => receive(readGivenText(text));
    // ハンドルを待つ間も、渡した順は落とした時のままにする。
    const receiveFile: Give["receiveFile"] = (file, handle) => receive(readFile(file, handle));

    return {
        editor,
        receiveText,
        receiveFile,
        paste,
        submit: () => receiveText(editor?.text ?? ""),
        edit: (text) => setEditor({ text, failure: null }),
        closeEditor() {
            latest.current += 1;
            setEditor(null);
        },
        async chooseFile() {
            const file = await pickWithInput();
            if (file) await receiveFile(file);
        },
        async chooseImage() {
            const image = await pickWithInput("image/*");
            if (image) await receive({ kind: "image", file: image });
        },
    };
}
