const changes = new EventTarget();
const volatile = new Map<string, string | null>();

export async function studyHashImportKey(hash: string): Promise<string> {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(hash));
    const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0"));
    return `study-hash-import:${hex.join("")}`;
}

export function readStudyHashImportState(key: string): string | null {
    try {
        return volatile.has(key) ? (volatile.get(key) ?? null) : sessionStorage.getItem(key);
    } catch {
        return null;
    }
}

export function writeStudyHashImportState(key: string, value: string | null): void {
    try {
        if (value === null) sessionStorage.removeItem(key);
        else sessionStorage.setItem(key, value);
        volatile.delete(key);
    } catch {
        volatile.set(key, value);
    }
    changes.dispatchEvent(new Event("change"));
}

export function subscribeStudyHashImportState(listener: () => void): () => void {
    changes.addEventListener("change", listener);
    return () => changes.removeEventListener("change", listener);
}
