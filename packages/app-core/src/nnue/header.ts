import { NNUE_HEADER_SIZE } from "./constants";

export function inspectNnueHeader(bytes: Uint8Array) {
    const unknown = {
        denseConcat: false,
        denseConcatMini: false,
        embeddedRouting: false,
        fvScale: undefined,
    };
    if (bytes.length < 12) return unknown;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    if (![0x7af32f16, 0x7af32f20, 0x7af32f21].includes(view.getUint32(0, true))) return unknown;
    const end = 12 + view.getUint32(8, true);
    if (end > bytes.length || end > NNUE_HEADER_SIZE) return unknown;
    const fields = new TextDecoder().decode(bytes.subarray(12, end)).split(",");
    const rawScale = fields.find((field) => field.startsWith("fv_scale="))?.slice(9);
    const scale = rawScale && /^\+?\d+$/.test(rawScale) ? Number(rawScale) : undefined;
    const denseConcat = fields.includes("Head=DenseConcat");
    // 専用版を選ぶための識別のみ。正式な形式・重みの検証は Rust 側で行う。
    const denseConcatMini =
        denseConcat &&
        fields.some((field) => /^Features=HalfKaHmMerged\(Friend\)\[\d+->768x2\]$/.test(field)) &&
        fields.some((field) => /^Threat=\d+$/.test(field)) &&
        fields.includes("ThreatWidth=256");
    return {
        denseConcat,
        denseConcatMini,
        embeddedRouting: fields.some((field) => field.startsWith("ls_bucket=")),
        fvScale: scale !== undefined && scale >= 1 && scale <= 128 ? scale : undefined,
    };
}
