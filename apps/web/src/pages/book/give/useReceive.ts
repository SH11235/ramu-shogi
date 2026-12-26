import type { BookSource } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { useRef, useState } from "react";
import { pickWithInput } from "../open/pickFile";
import type { Give, PasteEditorState } from "./context";
import type { Given } from "./read";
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
export function useReceive(
    { openRecord, openImage, openBook, refuse }: GiveTarget,
    surface: Give["surface"],
): Give {
    const [editor, setEditor] = useState<PasteEditorState | null>(null);
    const latest = useRef(0);

    function accept(given: Given) {
        switch (given.kind) {
            case "empty":
                return surface === "none" ? undefined : setEditor(EMPTY);
            case "unreadable": {
                const failure = t("bookPage.give.unreadable");
                return surface === "none"
                    ? refuse(failure)
                    : setEditor({ text: given.text.slice(0, SHOWN_LENGTH), failure });
            }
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

    async function receive(read: (reader: typeof import("./read")) => Given | Promise<Given>) {
        latest.current += 1;
        const mine = latest.current;
        const given = await read(await import("./read"));
        if (mine === latest.current) accept(given);
    }

    const receiveText = (text: string) => receive(({ readGivenText }) => readGivenText(text));
    // フォルダなど、読もうとすると投げるものがある。
    const receiveFile = (file: File, handle?: FileSystemFileHandle) =>
        receive(({ readGivenFile }) =>
            readGivenFile(file, handle).catch((): Given => ({ kind: "unknownFile" })),
        );

    return {
        editor,
        surface,
        receiveText,
        receiveFile,
        async paste() {
            // 許可されないときと、読む口が無いときは、手で貼ってもらう。
            const text = await navigator.clipboard?.readText?.().catch(() => "");
            await receiveText(text ?? "");
        },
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
            if (!image) return;
            setEditor(null);
            openImage(image);
        },
    };
}
