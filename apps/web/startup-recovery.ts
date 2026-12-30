import type { Plugin } from "vite";
import {
    recoverStartup,
    reloadForStaleDeploy,
    showStartupFailure,
} from "./src/platform/stale-deploy-reload.ts";

/** index.html の起動用の JS より前に、その取得の失敗を拾うスクリプトを入れる */
export function injectStartupRecovery(html: string): string {
    const entry = html.indexOf('<script type="module"');
    if (entry < 0) throw new Error("index.html に起動用の JS が見つからない");
    const script = `<script>(${recoverStartup})(${reloadForStaleDeploy}, ${showStartupFailure})</script>`;
    return `${html.slice(0, entry)}${script}\n    ${html.slice(entry)}`;
}

/** 起動用の JS が 404 のときは JS の中の回復処理も動かないので、index.html から読み直す */
export function startupRecoveryPlugin(): Plugin {
    return {
        name: "startup-recovery",
        apply: "build",
        transformIndexHtml: { order: "post", handler: injectStartupRecovery },
    };
}
