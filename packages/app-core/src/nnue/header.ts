import { NNUE_HEADER_SIZE } from "./constants";

export function inspectNnueHeader(bytes: Uint8Array) {
    const unknown = { denseConcat: false, embeddedRouting: false, fvScale: undefined };
    if (bytes.length < 12) return unknown;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    if (![0x7af32f16, 0x7af32f20, 0x7af32f21].includes(view.getUint32(0, true))) return unknown;
    const end = 12 + view.getUint32(8, true);
    if (end > bytes.length || end > NNUE_HEADER_SIZE) return unknown;
    const fields = new TextDecoder().decode(bytes.subarray(12, end)).split(",");
    const fvScale = fields
        .map((field) => (/^fv_scale=\+?\d+$/.test(field) ? Number(field.slice(9)) : undefined))
        .find((scale) => scale !== undefined && scale >= 1 && scale <= 128);
    return {
        denseConcat: fields.includes("Head=DenseConcat"),
        embeddedRouting: fields.some((field) => field.startsWith("ls_bucket=")),
        fvScale,
    };
}
