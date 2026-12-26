const PART_BYTES = 64 << 10;
const PARTS = 5;

/** 大きさと、先頭・途中 3 か所・末尾の中身から作る印。全体を読まずに同じファイルかを見分ける。 */
export async function fingerprintOf(file: File): Promise<string> {
    // 暗号の口は、https でないページには無い。
    if (!crypto.subtle) return `${file.size}-${file.lastModified}-${file.name}`;
    const last = Math.max(0, file.size - PART_BYTES);
    const parts = Array.from({ length: PARTS }, (_, i) => {
        const start = Math.floor((last * i) / (PARTS - 1));
        return file.slice(start, start + PART_BYTES);
    });
    const digest = await crypto.subtle.digest("SHA-256", await new Blob(parts).arrayBuffer());
    const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0"));
    return `${file.size}-${hex.join("")}`;
}
