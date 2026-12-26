import type { BookRow } from "./storage";

/** 全体の中身から印を作る大きさの上限。 */
const WHOLE_BYTES = 64 << 20;
const PART_BYTES = 64 << 10;
const PARTS = 5;

/** 先頭・途中 3 か所・末尾。 */
function partsOf(file: File) {
    const last = file.size - PART_BYTES;
    return Array.from({ length: PARTS }, (_, i) => {
        const start = Math.floor((last * i) / (PARTS - 1));
        return file.slice(start, start + PART_BYTES);
    });
}

/** 大きさと中身から作る印。大きなファイルは全体を読まないので、違う中身で同じになることがある。 */
export async function fingerprintOf(file: File): Promise<string> {
    // 暗号の口は、https でないページには無い。
    if (!crypto.subtle) return `${file.size}-${file.lastModified}-${file.name}`;
    const read = file.size > WHOLE_BYTES ? new Blob(partsOf(file)) : file;
    const digest = await crypto.subtle.digest("SHA-256", await read.arrayBuffer());
    const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0"));
    return `${file.size}-${hex.join("")}`;
}

/** 同じなら、中身も同じ。印だけでは決まらない大きなファイルは、更新時刻も合わせる。 */
export const revisionOf = ({
    bytes,
    fingerprint,
    modifiedAt,
}: Pick<BookRow, "bytes" | "fingerprint" | "modifiedAt">) =>
    bytes > WHOLE_BYTES ? `${fingerprint}-${modifiedAt}` : fingerprint;
