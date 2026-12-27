import { describe, expect, it } from "vitest";
import { inspectNnueHeader } from "./header";

function header(arch: string) {
    const bytes = new Uint8Array(32 + arch.length).subarray(4);
    const view = new DataView(bytes.buffer, bytes.byteOffset);
    view.setUint32(0, 0x7af32f21, true);
    view.setUint32(8, arch.length, true);
    bytes.set(new TextEncoder().encode(arch), 12);
    return bytes;
}

describe("NNUE の見出し", () => {
    it.each([
        ["1", 1],
        ["100", 100],
        ["101", 101],
        ["128", 128],
        ["129", undefined],
        ["0", undefined],
        [" 14", undefined],
        ["1e1", undefined],
        ["+14", 14],
        ["14.0", undefined],
        ["invalid,fv_scale=16", undefined],
        ["129,fv_scale=14", undefined],
        ["0,fv_scale=28", undefined],
        ["28,fv_scale=14", 28],
    ])("fv_scale=%s を解析する", (value, expected) => {
        expect(inspectNnueHeader(header(`fv_scale=${value}`)).fvScale).toBe(expected);
    });

    it("最大長まで末尾の形式を読み取る", () => {
        const arch = ",Head=DenseConcat,ls_bucket=ownking:2".padStart(4096, "x");
        expect(inspectNnueHeader(header(arch))).toMatchObject({
            denseConcat: true,
            embeddedRouting: true,
        });
        expect(inspectNnueHeader(header(`x${arch}`)).denseConcat).toBe(false);
    });

    it("見出しの各項目を独立に読む", () => {
        expect(
            inspectNnueHeader(
                header("Threat=216720,Head=DenseConcat,fv_scale=14,ls_bucket=ownking:2"),
            ),
        ).toEqual({
            denseConcat: true,
            denseConcatMini: false,
            embeddedRouting: true,
            fvScale: 14,
        });
        expect(inspectNnueHeader(header("Head=SplitSkip,ls_bucket=ownking:2")).denseConcat).toBe(
            false,
        );
    });
    it.each([
        ["768", "256", "DenseConcat", true],
        ["1536", "512", "DenseConcat", false],
        ["768", "512", "DenseConcat", false],
        ["1536", "256", "DenseConcat", false],
        ["768", "256", "SplitSkip", false],
    ])("FT %s / Threat %s / %s の mini 専用版を識別する", (ft, threat, head, expected) => {
        const arch = `Features=HalfKaHmMerged(Friend)[290025->${ft}x2],Head=${head},Threat=216720,ThreatWidth=${threat},fv_scale=14,ls_bucket=ownking:2`;
        expect(inspectNnueHeader(header(arch)).denseConcatMini).toBe(expected);
    });

    it("Threat 特徴の記述がない場合は mini 専用版を選ばない", () => {
        const arch =
            "Features=HalfKaHmMerged(Friend)[73305->768x2],Head=DenseConcat,ThreatWidth=256";
        expect(inspectNnueHeader(header(arch)).denseConcatMini).toBe(false);
    });

    it("不完全な見出しや本文の文字列で専用版を選ばない", () => {
        const bytes = header("Head=DenseConcat");
        expect(inspectNnueHeader(bytes.subarray(0, 10)).denseConcat).toBe(false);
        expect(inspectNnueHeader(bytes.subarray(0, 24)).denseConcat).toBe(false);
        bytes[8] = 0;
        expect(inspectNnueHeader(bytes).denseConcat).toBe(false);
        expect(inspectNnueHeader(header("Head=DenseConcatX")).denseConcat).toBe(false);
    });
});
