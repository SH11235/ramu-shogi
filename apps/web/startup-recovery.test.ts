import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { injectStartupRecovery } from "./startup-recovery";

const HTML = `<head><meta charset="UTF-8" /><script type="module" crossorigin src="/assets/index-a.js"></script>
<link rel="stylesheet" href="/assets/app-a.css"></head><body><div id="root"></div></body>`;

let reload: ReturnType<typeof vi.spyOn>;
let listeners: AbortController;

/** index.html に埋め込んだ文字列のまま動かし、外の変数を使っていないことも確かめる */
function runInlineScript() {
    const [, code] = /<script>([\s\S]*?)<\/script>/.exec(injectStartupRecovery(HTML)) ?? [];
    const add = window.addEventListener.bind(window);
    vi.spyOn(window, "addEventListener").mockImplementation((type, listener, capture) =>
        add(type, listener as EventListener, {
            capture: capture === true,
            signal: listeners.signal,
        }),
    );
    // biome-ignore lint/security/noGlobalEval: 埋め込む文字列そのものを確かめる
    globalThis.eval(code);
}

function failToLoad(tag: "script" | "link", attributes: Record<string, string>) {
    const element = document.createElement(tag);
    // happy-dom に取りに行かせず、error イベントだけを起こす
    for (const [name, value] of Object.entries(attributes)) {
        Object.defineProperty(element, name, { value });
    }
    const holder = document.createElement("div");
    holder.append(element);
    document.body.append(holder);
    element.dispatchEvent(new Event("error"));
}

const ENTRY = { type: "module", src: "/assets/index-a.js" };

beforeEach(() => {
    listeners = new AbortController();
    vi.useFakeTimers();
    sessionStorage.clear();
    document.body.innerHTML = '<div id="root"></div>';
    reload = vi.spyOn(window.location, "reload").mockImplementation(() => undefined);
});

afterEach(() => {
    listeners.abort();
    delete document.documentElement.dataset.staleReload;
    vi.restoreAllMocks();
    vi.useRealTimers();
});

it("起動用の JS より前に入り、文字コードの宣言より後ろに置く", () => {
    const html = injectStartupRecovery(HTML);
    expect(html.indexOf("charset")).toBeLessThan(html.indexOf("<script>"));
    expect(html.indexOf("<script>")).toBeLessThan(html.indexOf('<script type="module"'));
});

it("起動用の JS が無い index.html はビルドを止める", () => {
    expect(() => injectStartupRecovery("<head></head>")).toThrow();
});

it("起動用の JS と CSS の失敗で読み直し、使い切ったら起動の失敗を伝える", () => {
    runInlineScript();
    const nextPage = () => {
        delete document.documentElement.dataset.staleReload;
    };

    failToLoad("script", { type: "", src: "/assets/other.js" });
    failToLoad("script", { type: "module", src: "https://example.com/x.js" });
    failToLoad("link", { rel: "modulepreload", href: "/assets/a.js" });
    expect(reload).not.toHaveBeenCalled();

    failToLoad("link", { rel: "stylesheet", href: "/assets/app-a.css" });
    expect(reload).toHaveBeenCalledTimes(1);

    for (let used = 1; used < 6; used++) {
        nextPage();
        failToLoad("script", ENTRY);
        vi.runAllTimers();
        expect(reload).toHaveBeenCalledTimes(used + 1);
        expect(document.querySelector("[role=alert]")).toBeNull();
    }

    nextPage();
    failToLoad("link", { rel: "stylesheet", href: "/assets/app-a.css" });
    expect(document.querySelector("[role=alert]")).toBeNull();
    failToLoad("script", ENTRY);
    vi.runAllTimers();
    expect(reload).toHaveBeenCalledTimes(6);
    expect(document.querySelector("#root > [role=alert]")?.textContent).toContain("Please reload");
});

it("別のページへ移り始めたら読み直さず、留まったときはまた読み直せる", () => {
    runInlineScript();
    window.dispatchEvent(new Event("beforeunload"));
    failToLoad("script", ENTRY);
    expect(reload).not.toHaveBeenCalled();
    expect(document.querySelector("[role=alert]")).toBeNull();

    vi.advanceTimersByTime(10_000);
    failToLoad("script", ENTRY);
    expect(reload).toHaveBeenCalledTimes(1);

    delete document.documentElement.dataset.staleReload;
    failToLoad("script", ENTRY);
    window.dispatchEvent(new Event("beforeunload"));
    vi.runAllTimers();
    expect(reload).toHaveBeenCalledTimes(1);
});
