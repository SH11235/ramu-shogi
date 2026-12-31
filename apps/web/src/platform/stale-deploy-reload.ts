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
    // wasm-bindgen の読み込み処理が 404 で投げる文言
    "failed to fetch wasm: 404",
    // Vite dynamic import chunk が消えたときの表現 (Chromium / Firefox / Safari)
    "failed to fetch dynamically imported module",
    "error loading dynamically imported module",
    "importing a module script failed",
    // 画面の JS と一緒に読む CSS が消えたときの Vite の表現
    "unable to preload css",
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
 * `canWait` は、画面を出せていないときだけ true にする。false なら、待ってから読み直す回には入らず false を返す
 * (裏の読み込みの失敗で、操作している画面を途中で読み直さない)。
 * `evenOffline` は、取り消した予約を戻すときだけ true にする。圏外でも予約し、通信が戻ってから読み直す。
 *
 * 起動用の JS が 404 だとこのモジュールも動かないので、ビルド時に文字列にして index.html にも埋め込む。
 * そのため外の変数を使わない。二つの写しが二重に数えないよう、予約のタイマーの ID は html 要素に持つ。
 *
 * 別のページへ移り始めた直後 (`recoverStartup` が時刻を記録する) は、読み直すと移動を取り消してしまうので先へ延ばす。
 * 移動が済めば予約はページごと消え、離脱の確認で留まるか「戻る」で復元されれば、その後に読み直す。
 * 待つ間に圏外になったときも、通信が戻るまで先へ延ばす。
 */
export function reloadForStaleDeploy(canWait = false, evenOffline = false): boolean {
    const storageKey = "ramu-shogi:stale-asset-reloads";
    // 前の版の画面なら 1 回目で直る。2 回目からは切り替えが終わるのを待つ
    const delays = [0, 1_000, 2_000, 4_000, 8_000, 16_000];
    // 最後の reload からこれだけ経った失敗は、別のデプロイによるものとして数え直す
    const resetAfterMs = 60_000;
    const leavingMs = 10_000;
    const { dataset } = document.documentElement;
    // 圏外で読み直すと、アプリごと消えてブラウザのエラー画面になる
    if (navigator.onLine === false && !evenOffline) return false;
    if (dataset.staleReload) return true;

    const isLeaving = () => Date.now() - Number(dataset.leftAt ?? 0) < leavingMs;
    const reload = () => {
        if (isLeaving() || navigator.onLine === false) {
            dataset.staleReload = String(window.setTimeout(reload, leavingMs));
            return;
        }
        try {
            // 待つ間にほかのページが数えた分に足すため、読み直す直前に読む
            const [count] = (sessionStorage.getItem(storageKey) ?? "0").split(":");
            sessionStorage.setItem(storageKey, `${Number(count) + 1}:${Date.now()}`);
        } catch {
            // 予約の後で使えなくなっても、待っている画面を残さない。読み直した先では予約できずに止まる
        }
        window.location.reload();
        // 離脱の確認で留まると同じ画面が続くので、次の失敗から回復できるように印を外す
        dataset.staleReload = String(
            window.setTimeout(() => delete dataset.staleReload, leavingMs),
        );
    };

    try {
        const now = Date.now();
        const [count, at] = (sessionStorage.getItem(storageKey) ?? "").split(":").map(Number);
        const used = now - at < resetAfterMs ? count : 0;
        const delay = delays[used];
        if (delay === undefined || ((delay > 0 || isLeaving()) && !canWait)) return false;
        // 予約の時点では数えない。期限の切れた回数をここで消し、書き込めることも確かめる
        sessionStorage.setItem(storageKey, `${used}:${used ? at : now}`);
        if (delay === 0) reload();
        else dataset.staleReload = String(window.setTimeout(reload, delay));
        return true;
    } catch {
        // sessionStorage を読み書きできない環境 (private mode 等) では回数を数えられないため reload しない
        return false;
    }
}

/** 利用者がアプリの中で別の画面へ移り始めた回数 */
let screenChanges = 0;

/**
 * 予約した reload と、サーバーの答えを待っている reload をやめる。利用者がアプリの中で別の画面へ移り始めた
 * ときに使う。予約があれば true。答えを待っていただけなら、元の画面は使えているので false を返す。
 */
export const cancelStaleReload = (): boolean => {
    screenChanges += 1;
    const { dataset } = document.documentElement;
    if (!dataset.staleReload) return false;
    window.clearTimeout(Number(dataset.staleReload));
    delete dataset.staleReload;
    return true;
};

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
export function recoverStartup(
    reload: (canWait: boolean) => boolean,
    showFailure: () => void,
): void {
    // Firefox は別のページへ移り始めると取得中の JS を中断し、404 と同じ失敗にするので、見分けるために記録する
    window.addEventListener("beforeunload", () => {
        document.documentElement.dataset.leftAt = String(Date.now());
    });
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
            // CSS だけが欠けたときは、読み直しを使い切っても本文と操作は残るので失敗の文に替えない
            if (!reload(true) && target instanceof HTMLScriptElement) showFailure();
        },
        true,
    );
}

/** error が stale 署名のときだけ `reloadForStaleDeploy` を呼ぶ。reload を始めるか予約したら true。 */
export const reloadOnStaleAsset = (error: unknown, canWait = false): boolean => {
    if (!isStaleAssetError(error)) return false;
    return reloadForStaleDeploy(canWait);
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

/** サーバーが答えるか。欠けたファイルが 404 なのか通信が切れたのかは、失敗の文言では分からない。 */
const serverAnswers = async (): Promise<boolean> => {
    try {
        await fetch(import.meta.url, {
            method: "HEAD",
            cache: "no-store",
            signal: AbortSignal.timeout(5_000),
        });
        return true;
    } catch {
        return false;
    }
};

/**
 * 裏の読み込みの失敗から読み直す。通信が切れた直後は `navigator.onLine` がまだ true のことがあり、読み直すと
 * 使っている画面が消えてブラウザのエラー画面になるので、サーバーが答えるのを確かめてからにする。
 */
const reloadIfServerAnswers = async (error: unknown): Promise<void> => {
    const startedAt = screenChanges;
    if (!(await serverAnswers())) console.error("通信が切れて読み込めませんでした", error);
    // 移った先を読み直すと、書きかけの入力が消える
    else if (startedAt !== screenChanges)
        console.error("別の画面へ移ったので、読み直しません", error);
    else if (!reloadForStaleDeploy()) console.error("読み直しても読み込めませんでした", error);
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
    // preventDefault すると import が undefined で成功し、呼び出し側が stale と見分けられなくなるので呼ばない。
    window.addEventListener("vite:preloadError", (event) => {
        void reloadIfServerAnswers("payload" in event ? event.payload : event);
    });

    window.addEventListener("unhandledrejection", (event) => {
        if (!isStaleAssetError(event.reason)) return;
        event.preventDefault();
        void reloadIfServerAnswers(event.reason);
    });

    // ErrorEvent 以外 (リソース読込エラー等) では error/message が無く空文字 → 署名不一致で no-op。
    window.addEventListener("error", (event) => {
        const error = event.error ?? event.message;
        if (!isStaleAssetError(error)) return;
        event.preventDefault();
        void reloadIfServerAnswers(error);
    });
};
