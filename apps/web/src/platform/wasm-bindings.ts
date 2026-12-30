import { assetReturnsNotOk, isStaleAssetError, reloadForStaleDeploy } from "./stale-deploy-reload";

// 初めて盤面を操作するか、評価関数を検査するときにだけ本体を読み込む。
let ready: Promise<typeof import("@shogi/engine-wasm")> | undefined;

export function loadWasmBindings() {
    ready ??= initialize();
    return ready;
}

async function initialize() {
    let url: URL | undefined;
    try {
        const wasm = await import("@shogi/engine-wasm");
        url = wasm.defaultWasmModuleUrl;
        await wasm.ensureWasmModule();
        return wasm;
    } catch (error) {
        // 別の版の JS や Wasm を要求していれば再読込する。Firefox / Safari
        // では Wasm のコンパイル失敗の文言が異なるため、アセット自体の有無も確かめる。
        if (isStaleAssetError(error) || (url && (await assetReturnsNotOk(url)))) {
            // 盤を使えない画面なので待ってでも読み直し、その間は失敗と伝えない。
            // 別の画面へ移ると予約は消えるので、次に盤を使うときは読み込みからやり直す
            if (reloadForStaleDeploy(true)) {
                ready = undefined;
                return new Promise<never>(() => {});
            }
        }
        throw error;
    }
}
