import { NnueError, type NnueFormat } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import type { ValidateNnueHeader } from "../providers/NnueContext";

/**
 * ファイルの先頭と大きさから、このエンジンで読める評価関数かを確かめて形式を返す。読めなければ
 * NNUE_INCOMPATIBLE か NNUE_INVALID_FORMAT で、確かめる部品が使えなければその NnueError で reject する。
 */
export async function checkNnueHeader(
    validate: ValidateNnueHeader,
    header: Uint8Array,
    fileSize: number,
): Promise<NnueFormat | undefined> {
    try {
        const result = await validate(header, fileSize);
        if (!result.isCompatible) {
            throw new NnueError("NNUE_INCOMPATIBLE", t("nnue.storage.unsupportedFormatError"));
        }
        return result.format;
    } catch (e) {
        throw e instanceof NnueError
            ? e
            : new NnueError("NNUE_INVALID_FORMAT", t("nnue.storage.invalidFormatError"), e);
    }
}
