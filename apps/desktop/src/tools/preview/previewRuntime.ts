import type { ToolsHost, ToolsRuntime } from "../client";
import { createFakeToolsClient } from "../fakeClient";
import { PREVIEW_DESCRIPTIONS, PREVIEW_NOW, PREVIEW_SCENES } from "./scenes";

/** 偽物の client を 1 秒ごとに進める、開発用の窓口。 */
export function createPreviewRuntime(host: ToolsHost): ToolsRuntime {
    const startedAt = Date.now();
    const fake = createFakeToolsClient({
        now: PREVIEW_NOW,
        descriptions: PREVIEW_DESCRIPTIONS,
        ...PREVIEW_SCENES["home-unseen"].fake,
    });
    setInterval(() => fake.advance(1), 1000);
    return {
        client: fake.client,
        host,
        now: () => new Date(PREVIEW_NOW.getTime() + (Date.now() - startedAt)),
    };
}
