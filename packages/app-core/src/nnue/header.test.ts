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
    it("見出しの各項目を独立に読む", () => {
        expect(
            inspectNnueHeader(
                header("Threat=216720,Head=DenseConcat,fv_scale=14,ls_bucket=ownking:2"),
            ),
        ).toEqual({ denseConcat: true, embeddedRouting: true, fvScale: 14 });
        expect(inspectNnueHeader(header("Head=SplitSkip,ls_bucket=ownking:2")).denseConcat).toBe(
            false,
        );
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
