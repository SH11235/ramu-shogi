export const MAX_STUDY_KIF_BYTES = 4 * 1024 * 1024;

// 非圧縮ブロックのヘッダー分の余裕を持たせ、Base64 のデコード前にも入力の大きさを制限する。
const MAX_ENCODED_LENGTH = Math.ceil(((MAX_STUDY_KIF_BYTES + 64 * 1024) * 4) / 3);
const COMPRESSED_CHUNK_BYTES = 4096;
const TOO_LARGE = "この棋譜は大きすぎます（展開後の上限は 4 MB です）。";

export async function decodeStudyHash(
    hash: string,
    signal?: AbortSignal,
): Promise<{ name: string | null; kif: string }> {
    const params = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
    if (params.get("v") !== "1") {
        throw new Error("この取り込みリンクの形式に対応していません。");
    }
    const encoded = params.get("kif");
    if (!encoded) throw new Error("取り込みリンクに棋譜がありません。");
    if (encoded.length > MAX_ENCODED_LENGTH) throw new Error(TOO_LARGE);
    if (/[^A-Za-z0-9_-]/.test(encoded) || encoded.length % 4 === 1) {
        throw new Error("取り込みリンクの棋譜データが壊れています。");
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
                if (size > MAX_STUDY_KIF_BYTES) throw new Error(TOO_LARGE);
                chunks.push(decoder.decode(value, { stream: true }));
            }
            chunks.push(decoder.decode());
        } finally {
            void reader.cancel().catch(() => {});
            reader.releaseLock();
        }
    } catch (error) {
        if (size > MAX_STUDY_KIF_BYTES) throw error;
        throw new Error("取り込みリンクの棋譜データを読み取れませんでした。");
    }
    return { name: params.get("name"), kif: chunks.join("") };
}
