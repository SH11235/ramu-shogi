import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { BrowserContext } from "@playwright/test";

export const COCO_IMAGE = "/nnue/coco-20261011.jpg";

export async function installLocalLayoutRoutes(
    context: BrowserContext,
    baseURL: string,
    offline: boolean,
) {
    const base = new URL(baseURL);
    if (base.protocol !== "http:" || base.hostname !== "localhost") {
        throw new Error("配置のローカル検査では localhost の開発サーバーだけを使います");
    }

    const manifest = JSON.parse(
        readFileSync(new URL("../nnue/manifest.json", import.meta.url), "utf8"),
    );
    const coco = manifest.presets.find((p: { presetKey: string }) => p.presetKey === "coco");
    if (new URL(coco.iconUrl).pathname !== "/nnue/files/coco-20261011.jpg") {
        throw new Error("COCO の配布画像と同梱画像の対応を確認してください");
    }
    coco.iconUrl = base.origin + COCO_IMAGE;
    const image = fileURLToPath(new URL(`..${COCO_IMAGE}`, import.meta.url));

    await context.routeWebSocket("**/*", async (ws) => {
        const url = new URL(ws.url());
        // Vite の更新通知だけは接続先を模擬する。実サーバーへ転送しない。
        if (
            !offline &&
            url.origin === `ws://${base.host}` &&
            url.pathname === "/" &&
            url.searchParams.has("token")
        )
            return;
        await ws.close();
        throw new Error(`配置検査で WebSocket を遮断: ${url.origin}`);
    });
    await context.route("**/*", async (route) => {
        const url = new URL(route.request().url());
        if (url.origin === base.origin) {
            if (url.pathname === "/nnue/manifest.json") return route.fulfill({ json: manifest });
            if (url.pathname === COCO_IMAGE)
                return route.fulfill({ path: image, contentType: "image/jpeg" });
            // ブラウザーに直接続けさせると転送先を捕捉できない。合成試験では localhost にも送らない。
            if (!offline) {
                const response = await route.fetch({ maxRedirects: 0 });
                // 同一オリジンの転送も、さらに転送されるおそれがあるので許可しない。
                try {
                    if (
                        response.status() < 300 ||
                        response.status() >= 400 ||
                        !response.headers().location
                    ) {
                        await route.fulfill({ response });
                        return;
                    }
                } finally {
                    await response.dispose();
                }
            }
        }
        await route.abort("blockedbyclient");
        throw new Error(`配置検査で通信または転送を遮断: ${url.origin}${url.pathname}`);
    });
}
