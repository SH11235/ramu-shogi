const changes = new EventTarget();
const volatile = new Map<string, string | null>();
const browserIdKey = "study-hash-import:browser-id";
let volatileBrowserId: string | undefined;

export function readHashImportBrowserId(): string | null {
    try {
        return localStorage.getItem(browserIdKey) ?? volatileBrowserId ?? null;
    } catch {
        return volatileBrowserId ?? null;
    }
}

export async function getHashImportBrowserId(): Promise<string> {
    const getOrCreate = () => {
        const existing = readHashImportBrowserId();
        if (existing) return existing;

        // 匿名ノートを別々のブラウザーから同期しても、ノート ID が重ならないようにする。
        const id = crypto.randomUUID();
        try {
            localStorage.setItem(browserIdKey, id);
        } catch {
            volatileBrowserId = id;
        }
        return id;
    };
    return navigator.locks ? navigator.locks.request(browserIdKey, getOrCreate) : getOrCreate();
}

export async function studyHashImportKey(hash: string): Promise<string> {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(hash));
    const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0"));
    return `study-hash-import:${hex.join("")}`;
}

export function readStudyHashImportState(key: string): string | null {
    try {
        if (volatile.has(key)) return volatile.get(key) ?? null;
        const saved = sessionStorage.getItem(key);
        return saved === "saving" ? null : saved;
    } catch {
        return null;
    }
}

export function writeStudyHashImportState(key: string, value: string | null): void {
    if (value === "saving") {
        volatile.set(key, value);
    } else {
        persistSavedState(key, value);
    }
    changes.dispatchEvent(new Event("change"));
}

function persistSavedState(key: string, value: string | null): void {
    try {
        if (value === null) sessionStorage.removeItem(key);
        else sessionStorage.setItem(key, value);
        volatile.delete(key);
    } catch {
        volatile.set(key, value);
    }
}

export function subscribeStudyHashImportState(listener: () => void): () => void {
    changes.addEventListener("change", listener);
    return () => changes.removeEventListener("change", listener);
}
