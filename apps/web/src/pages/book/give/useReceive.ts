import type { BookSource } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { useEffect, useRef, useState } from "react";
import { pickWithInput } from "../open/pickFile";
import type { Give, PasteEditorState } from "./context";
import { type Given, readGivenFile, readGivenPosition, readGivenText } from "./read";
import type { GivenPosition, GivenRecord } from "./record";

/** 渡されたものの行き先。 */
export interface GiveTarget {
    openRecord(record: GivenRecord): void;
    openImage(image: File): void;
    openBook(source: BookSource): void;
    /** 貼られた字を写す先。駒を並べている間だけある。 */
    place?: ((position: GivenPosition) => void) | undefined;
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
    place,
    refuse,
}: GiveTarget): Omit<Give, "surface"> {
    const [editor, setEditor] = useState<PasteEditorState | null>(null);
    const [places, setPlaces] = useState(false);
    const latest = useRef(0);
    const isPlacing = place !== undefined;

    // 駒を並べる欄を離れたら、読みかけの写しも、開いた貼り付け欄も捨てる。後から届くと、
    // 見ていない盤が替わるか、別の欄の上に貼り付け欄が出る。
    useEffect(() => {
        if (!isPlacing) return;
        return () => {
            latest.current += 1;
            setEditor(null);
        };
    }, [isPlacing]);
    // 画面を離れた後に読み終わっても、そこで見ている別の定跡を替えない。
    useEffect(
        () => () => {
            latest.current += 1;
        },
        [],
    );

    function openEditor(state: PasteEditorState, forPlacing: boolean) {
        setPlaces(forPlacing);
        setEditor(state);
    }

    /** `pasted` は、並べている盤に写すつもりで渡されたか。 */
    function accept(given: Given, pasted: boolean) {
        switch (given.kind) {
            case "empty":
                return;
            case "unreadable":
                return openEditor(
                    {
                        text: given.text.slice(0, SHOWN_LENGTH),
                        failure: t("bookPage.give.unreadable"),
                    },
                    pasted,
                );
            case "unknownFile": {
                const failure = t("bookPage.give.unknownFile");
                if (editor) return setEditor({ ...editor, failure });
                return refuse(failure);
            }
        }
        setEditor(null);
        if (given.kind === "position") return place?.(given.position);
        if (given.kind === "record") return openRecord(given.record);
        if (given.kind === "image") return openImage(given.file);
        const { file, handle } = given;
        openBook({ kind: "file", file, ...(handle && { handle }) });
    }

    async function receive(reading: Given | Promise<Given>, pasted = false) {
        latest.current += 1;
        const mine = latest.current;
        const given = await reading;
        if (mine === latest.current) accept(given, pasted);
    }

    async function readFile(...[file, handle]: Parameters<Give["receiveFile"]>): Promise<Given> {
        try {
            return await readGivenFile(file, await handle);
        } catch {
            // フォルダなど、読もうとすると投げるものがある。
            return { kind: "unknownFile" };
        }
    }

    /**
     * 選んでいる間に画面を離れたら、選んだものは捨てる。続けて押すと、2 つ目はブラウザがすぐ取り消すので、
     * 押しただけでは番号を進めず、1 つ目で選んだものを受ける。
     */
    async function choose(accept?: string) {
        const asked = latest.current;
        const file = await pickWithInput(accept);
        return asked === latest.current ? file : null;
    }

    async function paste() {
        latest.current += 1;
        const mine = latest.current;
        // 許可されないときと、読む口が無いときは、手で貼ってもらう。
        const reading = navigator.clipboard?.readText?.().catch(() => "");
        openEditor(EMPTY, false);
        const text = (await reading) ?? "";
        const fits = text.length <= SHOWN_LENGTH && readGivenText(text).kind === "record";
        if (!fits || mine !== latest.current) return;
        setEditor((now) => (now === EMPTY ? { text, failure: null } : now));
    }

    // 盤に写すのは「元に戻す」で戻せるので、確かめずに写す。
    async function pastePosition() {
        latest.current += 1;
        const mine = latest.current;
        const text = (await navigator.clipboard?.readText?.().catch(() => "")) ?? "";
        if (mine !== latest.current) return;
        const given = readGivenPosition(text);
        if (given.kind === "position") accept(given, true);
        else openEditor(EMPTY, true);
    }

    const readText = (text: string, forPlacing: boolean) =>
        receive(forPlacing ? readGivenPosition(text) : readGivenText(text), forPlacing);
    const receiveText = (text: string) => readText(text, isPlacing);
    // ハンドルを待つ間も、渡した順は落とした時のままにする。
    const receiveFile: Give["receiveFile"] = (file, handle) => receive(readFile(file, handle));

    return {
        editor,
        places,
        receiveText,
        receiveFile,
        paste,
        pastePosition,
        submit: () => readText(editor?.text ?? "", places),
        edit: (text) => setEditor({ text, failure: null }),
        closeEditor() {
            latest.current += 1;
            setEditor(null);
        },
        async chooseFile() {
            const file = await choose();
            if (file) await receiveFile(file);
        },
        async chooseImage() {
            const image = await choose("image/*");
            if (image) await receive({ kind: "image", file: image });
        },
    };
}
