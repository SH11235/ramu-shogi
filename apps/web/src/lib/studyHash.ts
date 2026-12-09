import { t } from "@shogi/i18n";
export const MAX_STUDY_KIF_BYTES = 4 * 1024 * 1024;

// 非圧縮ブロックのヘッダー分の余裕を持たせ、Base64 のデコード前にも入力の大きさを制限する。
const MAX_ENCODED_LENGTH = Math.ceil(((MAX_STUDY_KIF_BYTES + 64 * 1024) * 4) / 3);
const COMPRESSED_CHUNK_BYTES = 4096;

export async function decodeStudyHash(
    hash: string,
    signal?: AbortSignal,
): Promise<{ name: string | null; kif: string }> {
    const params = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
    if (params.get("v") !== "1") {
        throw new Error(t("app.studyLink.unsupportedError"));
    }
    const encoded = params.get("kif");
    if (!encoded) throw new Error(t("app.studyLink.missingRecordError"));
    if (encoded.length > MAX_ENCODED_LENGTH) throw new Error(t("app.studyLink.tooLargeError"));
    if (/[^A-Za-z0-9_-]/.test(encoded) || encoded.length % 4 === 1) {
        throw new Error(t("app.studyLink.corruptError"));
    }

    const binary = atob(encoded.replaceAll("-", "+").replaceAll("_", "/"));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const decoder = new TextDecoder("utf-8", { fatal: true });
    const chunks: string[] = [];
    let size = 0;
    try {
        let offset = 0;
        // 1 回の入力から展開されるデータ量も抑え、上限の判定前に一度に膨らませない。
        const compressed = new ReadableStream<Uint8Array<ArrayBuffer>>({
            pull(controller) {
                const chunk = bytes.subarray(offset, offset + COMPRESSED_CHUNK_BYTES);
                controller.enqueue(chunk);
                offset += chunk.length;
                if (offset === bytes.length) controller.close();
            },
        });
        const reader = compressed
            .pipeThrough(new DecompressionStream("deflate-raw"), { signal })
            .getReader();
        try {
            for (;;) {
                const { value, done } = await reader.read();
                if (done) break;
                size += value.byteLength;
                if (size > MAX_STUDY_KIF_BYTES) throw new Error(t("app.studyLink.tooLargeError"));
                chunks.push(decoder.decode(value, { stream: true }));
            }
            chunks.push(decoder.decode());
        } finally {
            void reader.cancel().catch(() => {});
            reader.releaseLock();
        }
    } catch (error) {
        if (size > MAX_STUDY_KIF_BYTES) throw error;
        throw new Error(t("app.studyLink.readError"));
    }
    return { name: params.get("name"), kif: chunks.join("") };
}
