import type { OpenBook } from "@shogi/book-client";
import { useState } from "react";
import { outputNames } from "./command";
import { type SaveFailure, saveFailureOf } from "./saveFailure";
import { chooseDestination } from "./saveFile";

/** `downloaded` は、ブラウザのダウンロードで渡した。保存できたかは分からない。 */
type SaveResult = "saved" | "downloaded" | SaveFailure;

interface Saved {
    /** 保存先を選んだら、そこで付けた名前。 */
    name: string;
    result: SaveResult;
    /** `downloaded` のとき、保存できたと利用者が確かめたら呼ぶ。 */
    confirm?(): Promise<void>;
}

/** 足した手をファイルに保存する。保存先を選ばなければ null。 */
export async function saveAdded(book: OpenBook): Promise<Saved | null> {
    const name = outputNames(book).added;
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
    /** コマンドに渡す、足した手のファイルの名前。 */
    name: string;
    /** `sameName` は、元の定跡か新しい定跡と同じ名前で保存したので、同じフォルダに置けない。 */
    result: SaveResult | "sameName" | null;
    save(): Promise<void>;
    confirm(): Promise<void>;
}

/** 足した手のファイルの名前と、保存の結果を持つ。 */
export function useAddedFile(book: OpenBook): AddedFile {
    const { added, merged } = outputNames(book);
    const [saved, setSaved] = useState<Saved | null>(null);
    const name = saved?.name ?? added;
    async function save() {
        const next = await saveAdded(book);
        if (next) setSaved(next);
    }
    async function confirm() {
        await saved?.confirm?.();
        setSaved({ name, result: "saved" });
    }
    // 大文字と小文字を区別しない端末がある。
    const isTaken = [book.name, merged].some((other) => other.toLowerCase() === name.toLowerCase());
    if (isTaken) return { name: added, result: "sameName", save, confirm };
    return { name, result: saved?.result ?? null, save, confirm };
}
