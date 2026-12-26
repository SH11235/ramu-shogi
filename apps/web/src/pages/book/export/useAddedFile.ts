import type { OpenBook } from "@shogi/book-client";
import { useState } from "react";
import { outputNames } from "./command";
import { type SaveFailure, saveFailureOf } from "./saveFailure";
import { chooseDestination } from "./saveFile";

interface Saved {
    /** 保存先を選んだら、そこで付けた名前。 */
    name: string;
    /** `downloaded` は、ブラウザのダウンロードで渡した。保存できたかは分からない。 */
    result: "saved" | "downloaded" | SaveFailure;
    /** `downloaded` のとき、保存できたと利用者が確かめたら呼ぶ。 */
    confirm?(): Promise<void>;
}

/** 足した手をファイルに保存する。保存先を選ばなければ null。 */
export async function saveAdded(
    book: OpenBook,
    name = outputNames(book).added,
): Promise<Saved | null> {
    try {
        const destination = await chooseDestination(name);
        if (!destination) return null;
        const { handle } = destination;
        let file: File;
        try {
            file = await book.additions.toFile();
            await destination.write(file);
        } catch (error) {
            await destination.discard();
            throw error;
        }
        const confirm = () => book.additions.keptFile(file);
        if (!handle) return { name, result: "downloaded", confirm };
        await confirm();
        return { name: handle.name, result: "saved" };
    } catch (error) {
        return { name, result: await saveFailureOf(error, null) };
    }
}

export interface AddedFile {
    /** 保存するファイルの名前。 */
    name: string;
    result: Saved["result"] | null;
    save(): Promise<void>;
    confirm(): Promise<void>;
}

/** 足した手のファイルの名前と、保存の結果を持つ。 */
export function useAddedFile(book: OpenBook): AddedFile {
    const [name, setName] = useState(outputNames(book).added);
    const [saved, setSaved] = useState<Saved | null>(null);
    async function save() {
        setSaved(null);
        const next = await saveAdded(book, name);
        if (next) setName(next.name);
        setSaved(next);
    }
    async function confirm() {
        await saved?.confirm?.();
        setSaved({ name, result: "saved" });
    }
    return { name, result: saved?.result ?? null, save, confirm };
}
