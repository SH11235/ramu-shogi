/// <reference lib="dom" />
/**
 * デプロイで content-hash 付きアセット (JS / CSS / wasm) が差し替わると、別の版の index.html を掴んだ
 * クライアントは、応えた版に無い hash を要求して 404 になる。起きる場面は 2 つある。
 *   - 前の版の画面を開いたままだった。新しい index.html を取り直せば直る。
 *   - デプロイの切り替え中だった。反映が全拠点に届くまでの数十秒は、リクエストごとに新旧どちらの版が
 *     応えるか決まらないので、取り直した直後にも同じ 404 になる。間を空けて繰り返せば直る。
 * 配信設定 (wrangler.toml の not_found_handling = "none") で欠損 /assets/* は index.html にならず 404 になるため、
 * wasm streaming compile は "HTTP status code is not ok" で失敗する。
 *
 * 真に壊れたデプロイ (全員が同じ 404) では reload が終わらなくなるので、回数を使い切ったら
 * reload せず通常のエラー表示へ委ねる。
 */

const STALE_ERROR_SIGNATURES = [
    // wasm streaming compile が 404 Response を受けたときの V8 メッセージ
    "http status code is not ok",
    // Vite dynamic import chunk が消えたときの表現 (Chromium / Firefox / Safari)
    "failed to fetch dynamically imported module",
    "error loading dynamically imported module",
    "importing a module script failed",
];

const toMessage = (error: unknown): string => {
    if (error instanceof Error) return error.message;
    if (typeof error === "string") return error;
    if (error && typeof error === "object" && "message" in error) {
        return String((error as { message: unknown }).message);
    }
    return String(error);
};

export const isStaleAssetError = (error: unknown): boolean => {
    const message = toMessage(error).toLowerCase();
    return STALE_ERROR_SIGNATURES.some((signature) => message.includes(signature));
};

/**
 * 回数と間隔に上限のある full reload。reload を始めるか予約したら (予約済みのときも) true。
 *
 * 起動用の JS が 404 だとこのモジュールも動かないので、ビルド時に文字列にして index.html にも埋め込む。
 * そのため外の変数を使わない。二つの写しが二重に数えないよう、予約済みの印は html 要素に付ける。
 */
export function reloadForStaleDeploy(): boolean {
    const storageKey = "ramu-shogi:stale-asset-reloads";
    // 前の版の画面なら 1 回目で直る。2 回目からは切り替えが終わるのを待つ
    const delays = [0, 1_000, 2_000, 4_000, 8_000, 16_000];
    // 最後の reload からこれだけ経った失敗は、別のデプロイによるものとして数え直す
    const resetAfterMs = 60_000;
    const { dataset } = document.documentElement;
    if (dataset.staleReload) return true;

    let delay: number | undefined;
    try {
        const now = Date.now();
        const [count, at] = (sessionStorage.getItem(storageKey) ?? "").split(":").map(Number);
        const used = now - at < resetAfterMs ? count : 0;
        delay = delays[used];
        if (delay === undefined) return false;
        sessionStorage.setItem(storageKey, `${used + 1}:${now + delay}`);
    } catch {
        // sessionStorage を読み書きできない環境 (private mode 等) では回数を数えられないため reload しない
        return false;
    }
    dataset.staleReload = "pending";
    if (delay === 0) window.location.reload();
    else setTimeout(() => window.location.reload(), delay);
    return true;
}

/** reload を待っている間は true。失敗の表示の代わりに読み込み中を出すのに使う。 */
export const isStaleReloadPending = (): boolean =>
    document.documentElement.dataset.staleReload !== undefined;

/** 起動できなかったことを伝える。index.html にも埋め込むので外の変数を使わない。 */
export function showStartupFailure(): void {
    // 辞書を読めていないので文は引けない。どの言語の人にも読めるよう日本語と英語を並べる
    const message = document.createElement("p");
    message.setAttribute("role", "alert");
    message.style.padding = "2rem 1rem";
    message.textContent =
        "画面を読み込めませんでした。ページを読み直してください。 / The page failed to load. Please reload.";
    document.getElementById("root")?.replaceChildren(message);
}

/**
 * index.html が直接読む JS と CSS の取得の失敗を拾う。起動用の JS より先に登録する必要があるので、
 * index.html に埋め込んで使う。外の変数を使わない。
 */
export function recoverStartup(reload: () => boolean, showFailure: () => void): void {
    // 取得の失敗の error イベントは bubble しないので capture で受ける
    window.addEventListener(
        "error",
        ({ target }) => {
            let url: string;
            if (target instanceof HTMLScriptElement && target.type === "module") url = target.src;
            else if (target instanceof HTMLLinkElement && target.rel === "stylesheet")
                url = target.href;
            else return;
            if (new URL(url, location.href).origin !== location.origin) return;
            // CSS だけが欠けたときは、読み直しを使い切っても画面は操作できるので残す
            if (!reload() && target instanceof HTMLScriptElement) showFailure();
        },
        true,
    );
}

/** error が stale 署名のときだけ reload する。reload を始めるか予約したら true。 */
export const reloadOnStaleAsset = (error: unknown): boolean => {
    if (!isStaleAssetError(error)) return false;
    return reloadForStaleDeploy();
};

/**
 * `url` が non-ok (404 等) を返すなら true。
 *
 * wasm compile 失敗時のエラー文言はブラウザ依存 (V8 は "HTTP status code is not ok"、
 * Firefox / Safari は別表現) で署名一致が不安定なため、文言に頼らずアセット自体が
 * 消えているかを直接確認する browser 非依存の stale 判定に使う。
 * HEAD なのは存在時 (200) に本体 (wasm 1.5MB) を無駄に取得しないため。欠損 /assets/* は
 * HEAD でも 404 が返る。
 * fetch 自体が失敗 (オフライン / fetch 不在) したときは stale と断定せず false を返す。
 */
export const assetReturnsNotOk = async (url: string | URL): Promise<boolean> => {
    try {
        const response = await fetch(url, { method: "HEAD", cache: "no-store" });
        return !response.ok;
    } catch {
        return false;
    }
};

let handlersInstalled = false;

/**
 * dynamic import / 未捕捉の stale エラーに対する保険ハンドラを window へ登録する。
 * 個別 catch で拾えない経路 (route chunk の preload 失敗など) を回復させる。main.tsx から1回だけ呼ぶ。
 * 二重呼び出し (StrictMode / HMR / 呼び出しミス) でリスナーが重複登録されないよう冪等にする。
 */
export const installStaleDeployReloadHandlers = (): void => {
    if (typeof window === "undefined" || handlersInstalled) return;
    handlersInstalled = true;

    // Vite が dispatch する chunk preload 失敗イベント。発火時点で stale 確定なので署名チェック不要。
    window.addEventListener("vite:preloadError", (event) => {
        if (reloadForStaleDeploy()) event.preventDefault();
    });

    window.addEventListener("unhandledrejection", (event) => {
        if (reloadOnStaleAsset(event.reason)) event.preventDefault();
    });

    // ErrorEvent 以外 (リソース読込エラー等) では error/message が無く空文字 → 署名不一致で no-op。
    window.addEventListener("error", (event) => {
        if (reloadOnStaleAsset(event.error ?? event.message)) event.preventDefault();
    });
};
