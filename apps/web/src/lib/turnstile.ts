const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const SCRIPT_TIMEOUT_MS = 10_000;
// 利用者の操作が要らない判定はふつう数秒で終わる。操作を求められたら Turnstile 自身の
// timeout-callback に任せ、この期限は止める
const NON_INTERACTIVE_DEADLINE_MS = 15_000;
// トークンの期限は 5 分。送る間に切れないよう少し手前で取り直す
const TOKEN_USABLE_MS = 290_000;

interface TurnstileRenderOptions {
    sitekey: string;
    action?: string;
    appearance?: "always" | "execute" | "interaction-only";
    callback?: (token: string) => void;
    "error-callback"?: (code: string) => void;
    "expired-callback"?: () => void;
    "timeout-callback"?: () => void;
    "unsupported-callback"?: () => void;
    "before-interactive-callback"?: () => void;
    "after-interactive-callback"?: () => void;
}

export interface TurnstileApi {
    render(container: HTMLElement, options: TurnstileRenderOptions): string | undefined;
    reset(widgetId: string): void;
    remove(widgetId: string): void;
}

declare global {
    interface Window {
        turnstile?: TurnstileApi;
    }
}

export function turnstileSiteKey(): string | undefined {
    const raw = import.meta.env.VITE_TURNSTILE_SITE_KEY;
    return raw?.trim() || undefined;
}

let scriptPromise: Promise<TurnstileApi> | null = null;

export function loadTurnstile(timeoutMs = SCRIPT_TIMEOUT_MS): Promise<TurnstileApi> {
    if (window.turnstile) return Promise.resolve(window.turnstile);
    if (scriptPromise) return scriptPromise;
    const script = document.createElement("script");
    scriptPromise = new Promise<TurnstileApi>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("turnstile script timed out")), timeoutMs);
        script.src = SCRIPT_URL;
        script.async = true;
        script.onload = () => {
            clearTimeout(timer);
            if (window.turnstile) resolve(window.turnstile);
            else reject(new Error("turnstile unavailable"));
        };
        script.onerror = () => {
            clearTimeout(timer);
            reject(new Error("turnstile script failed to load"));
        };
        document.head.appendChild(script);
    }).catch((error: unknown) => {
        // 失敗した script と promise を残すと、次の送信でも同じ失敗を返し続ける
        script.remove();
        scriptPromise = null;
        throw error;
    });
    return scriptPromise;
}

/**
 * - `pending`: 判定中
 * - `interactive`: 利用者がチェックを入れるのを待っている
 * - `passed`: 判定が済んだ
 * - `failed`: 判定できなかった。通すかどうかはサーバーに任せる
 */
export type TurnstileStatus = "pending" | "interactive" | "passed" | "failed";

export interface TurnstileCheck {
    /** トークンを 1 つ取り出す。判定中なら待ち、取れなければ undefined を返す。 */
    take(): Promise<string | undefined>;
    /** 使ったトークンの代わりを取り直す。 */
    renew(): void;
    dispose(): void;
}

/**
 * ウィジェットを描画して判定を始める。トークンは 1 回しか使えず 5 分で切れるので、
 * 切れたら Turnstile の自動更新に任せ、使った後は `renew` で取り直す。
 */
export function startTurnstileCheck(
    container: HTMLElement,
    sitekey: string,
    onStatusChange: (status: TurnstileStatus) => void,
    load: () => Promise<TurnstileApi> = loadTurnstile,
): TurnstileCheck {
    let api: TurnstileApi | undefined;
    let widgetId: string | undefined;
    let status: TurnstileStatus = "pending";
    let token: { value: string; issuedAt: number } | undefined;
    let waiter: ((token: string | undefined) => void) | undefined;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    let supported = true;
    let disposed = false;

    function setStatus(next: TurnstileStatus): void {
        if (status === next) return;
        status = next;
        onStatusChange(next);
    }

    function settle(value: string | undefined): void {
        clearTimeout(deadline);
        const resolve = waiter;
        waiter = undefined;
        resolve?.(value);
    }

    function startDeadline(): void {
        clearTimeout(deadline);
        if (waiter && status !== "interactive") {
            deadline = setTimeout(fail, NON_INTERACTIVE_DEADLINE_MS);
        }
    }

    function pass(value: string): void {
        if (disposed) return;
        if (waiter) settle(value);
        else token = { value, issuedAt: Date.now() };
        setStatus("passed");
    }

    function fail(): void {
        if (disposed) return;
        token = undefined;
        setStatus("failed");
        settle(undefined);
    }

    async function start(): Promise<void> {
        try {
            api = await load();
            if (disposed) return;
            widgetId = api.render(container, {
                sitekey,
                action: "create-room",
                appearance: "interaction-only",
                callback: pass,
                "error-callback": fail,
                "timeout-callback": fail,
                "unsupported-callback": () => {
                    supported = false;
                    fail();
                },
                "expired-callback": () => {
                    if (disposed) return;
                    token = undefined;
                    setStatus("pending");
                },
                "before-interactive-callback": () => {
                    if (disposed) return;
                    clearTimeout(deadline);
                    setStatus("interactive");
                },
                "after-interactive-callback": () => {
                    if (disposed || status !== "interactive") return;
                    setStatus("pending");
                    startDeadline();
                },
            });
        } catch {
            fail();
        }
    }

    function renew(): void {
        if (disposed || !supported) return;
        // 読み込みか判定の途中なら、その結果をそのまま使う
        if (status === "pending" || status === "interactive") return;
        token = undefined;
        setStatus("pending");
        if (!api || widgetId === undefined) {
            void start();
            return;
        }
        try {
            api.reset(widgetId);
        } catch {
            fail();
        }
    }

    function take(): Promise<string | undefined> {
        // 端末が眠っていた間は expired-callback が遅れるので、発行からの時間でも確かめる
        const usable = token && Date.now() - token.issuedAt < TOKEN_USABLE_MS ? token : undefined;
        token = undefined;
        if (usable) return Promise.resolve(usable.value);
        if (disposed || !supported) return Promise.resolve(undefined);
        return new Promise((resolve) => {
            // reset の中で結果が届いても取りこぼさないよう、待ち受けてから取り直す
            waiter = resolve;
            renew();
            startDeadline();
        });
    }

    function dispose(): void {
        disposed = true;
        token = undefined;
        settle(undefined);
        if (widgetId !== undefined) api?.remove(widgetId);
    }

    void start();
    return { take, renew, dispose };
}
