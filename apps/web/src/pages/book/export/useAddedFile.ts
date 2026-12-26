import type { OpenBook } from "@shogi/book-client";
import { useState } from "react";
import { outputNames } from "./command";
import { chooseDestination } from "./saveFile";

export interface AddedFile {
    /** 保存するファイルの名前。保存先を選んだら、そこで付けた名前。 */
    name: string;
    result: "saved" | "failed" | null;
    save(): Promise<void>;
}

/** 保存した名前。保存先を選ばなければ null。 */
async function writeAdded(book: OpenBook, name: string): Promise<string | null> {
    const destination = await chooseDestination(name);
    if (!destination) return null;
    try {
        await destination.write(await book.additions.toFile());
    } catch (error) {
        await destination.discard();
        throw error;
    }
    return destination.handle?.name ?? name;
}

/** 足した手をファイルに保存する。 */
export function useAddedFile(book: OpenBook): AddedFile {
    const [name, setName] = useState(outputNames(book).added);
    const [result, setResult] = useState<AddedFile["result"]>(null);

    async function save() {
        setResult(null);
        try {
            const saved = await writeAdded(book, name);
            if (saved === null) return;
            setName(saved);
            setResult("saved");
        } catch {
            setResult("failed");
        }
    }
    return { name, result, save };
}
