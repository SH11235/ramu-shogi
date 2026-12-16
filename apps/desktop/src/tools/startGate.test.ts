import { describe, expect, it } from "vitest";
import { acquireStart } from "./startGate";
import { createTestRuntime } from "./testSupport";

describe("acquireStart", () => {
    it("前の起動の応答を待っている間は、同じ窓口に 2 つ目を取らせない", () => {
        const { client } = createTestRuntime({ descriptions: {} }).runtime;
        const release = acquireStart(client);
        expect(release).not.toBeNull();
        expect(acquireStart(client)).toBeNull();
        release?.();
        const again = acquireStart(client);
        expect(again).not.toBeNull();
        // 古い解放をもう一度呼んでも、今の持ち主の分を外さない。
        release?.();
        expect(acquireStart(client)).toBeNull();
    });
});
