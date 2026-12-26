import type { OpenBook } from "@shogi/book-client";
import { useState } from "react";
import { outputNames } from "./command";
import { type SaveFailure, saveFailureOf } from "./saveFailure";
import { chooseDestination } from "./saveFile";

interface Saved {
    /** 保存先を選んだら、そこで付けた名前。 */
    name: string;
    result: "saved" | SaveFailure;
}

/** 足した手をファイルに保存する。保存先を選ばなければ null。 */
export async function saveAdded(
    book: OpenBook,
    name = outputNames(book).added,
): Promise<Saved | null> {
    try {
        const destination = await chooseDestination(name);
        if (!destination) return null;
        try {
            const file = await book.additions.toFile();
            await destination.write(file);
            await book.additions.keptFile(file);
        } catch (error) {
            await destination.discard();
            throw error;
        }
        return { name: destination.handle?.name ?? name, result: "saved" };
    } catch (error) {
        return { name, result: await saveFailureOf(error, null) };
    }
}

export interface AddedFile {
    /** 保存するファイルの名前。 */
    name: string;
    result: Saved["result"] | null;
    save(): Promise<void>;
}

/** 足した手のファイルの名前と、保存の結果を持つ。 */
export function useAddedFile(book: OpenBook): AddedFile {
    const [{ name, result }, setSaved] = useState<Pick<AddedFile, "name" | "result">>({
        name: outputNames(book).added,
        result: null,
    });
    async function save() {
        setSaved({ name, result: null });
        const saved = await saveAdded(book, name);
        if (saved) setSaved(saved);
    }
    return { name, result, save };
}
