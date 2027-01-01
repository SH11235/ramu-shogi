import type { JsonValue, UserSettingsDocumentKey } from "@shogi/api-contract";
import {
    LOCAL_STORAGE_SYNC_EVENT,
    useLocalStorage,
} from "@shogi/ui/components/shogi-match/hooks/useLocalStorage";
import { useNormalizedSettings } from "@shogi/ui/components/shogi-match/hooks/useNormalizedSettings";
import {
    isSamePassRightsSettings,
    normalizePassRightsSettings,
} from "@shogi/ui/components/shogi-match/utils/passRightsSettings";
import {
    isSameTimeSettings,
    normalizeTimeSettings,
} from "@shogi/ui/components/shogi-match/utils/timeSettings";
import { act, cleanup, renderHook } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useUserSettingsSync } from "./useUserSettingsSync";

const mockUseAuthSession = vi.fn();
const mockRefreshAuth = vi.fn();
const mockFetch = vi.fn();

vi.mock("./useAuthSession", () => ({
    useAuthSession: () => mockUseAuthSession(),
    dispatchAuthSessionSyncEvent: () => mockRefreshAuth(),
}));

const DISPLAY_KEY = "shogi-display-settings";
const LAST_USER_KEY = "shogi-user-settings-last-user-id";
const TIME_KEY = "shogi-match-time-settings";
const defaultTimeSettings = {
    sente: { mainMs: 300_000, byoyomiMs: 30_000, incrementMs: 0, enabled: true },
    gote: { mainMs: 300_000, byoyomiMs: 30_000, incrementMs: 0, enabled: true },
};
const mappings = [
    ["match.time-settings", "shogi-match-time-settings"],
    ["match.display-settings", DISPLAY_KEY],
    ["match.analysis-settings", "shogi-analysis-settings"],
    ["match.pass-rights-settings", "shogi-pass-rights-settings"],
] as const;

interface PendingRequest {
    url: string;
    options: RequestInit;
    resolve: (response: Response) => void;
    reject: (error: Error) => void;
}

let requests: PendingRequest[];
let auth: {
    session: { authenticated: boolean; user: { id: string } | null };
    isLoadingSession: boolean;
    sessionError: string | null;
};

function remote(
    value: JsonValue,
    version = 1,
    documentKey: UserSettingsDocumentKey = "match.display-settings",
) {
    return { documentKey, value, version, updatedAt: "2026-10-22T00:00:00Z" };
}

function request(index: number): PendingRequest {
    const pending = requests[index];
    if (!pending) throw new Error(`Request ${index} was not sent`);
    return pending;
}

async function reply(index: number, payload: unknown, status = 200): Promise<void> {
    await act(async () => {
        request(index).resolve(Response.json(payload, { status }));
    });
}

function changeLocal(value: JsonValue, storageKey = DISPLAY_KEY): void {
    act(() => {
        localStorage.setItem(storageKey, JSON.stringify(value));
        window.dispatchEvent(
            new CustomEvent(LOCAL_STORAGE_SYNC_EVENT, { detail: { key: storageKey } }),
        );
    });
}

function readLocal(storageKey = DISPLAY_KEY): unknown {
    const value = localStorage.getItem(storageKey);
    return value === null ? null : JSON.parse(value);
}

function receiveLocal(value: JsonValue): void {
    act(() => {
        localStorage.setItem(DISPLAY_KEY, JSON.stringify(value));
        window.dispatchEvent(
            new CustomEvent(LOCAL_STORAGE_SYNC_EVENT, {
                detail: { key: DISPLAY_KEY, source: "automatic" },
            }),
        );
    });
}

function expectPut(
    index: number,
    value: JsonValue,
    expectedVersion: number | null,
    userId = "user-1",
): void {
    expect(request(index).options).toMatchObject({
        method: "PUT",
        credentials: "same-origin",
        headers: { "X-Expected-User-Id": userId, "Content-Type": "application/json" },
    });
    expect(JSON.parse(request(index).options.body as string)).toEqual({ value, expectedVersion });
}

describe("useUserSettingsSync", () => {
    beforeEach(() => {
        requests = [];
        auth = {
            session: { authenticated: true, user: { id: "user-1" } },
            isLoadingSession: false,
            sessionError: null,
        };
        mockUseAuthSession.mockImplementation(() => auth);
        mockRefreshAuth.mockReset();
        mockFetch.mockReset();
        mockFetch.mockImplementation(
            (url: string, options: RequestInit) =>
                new Promise<Response>((resolve, reject) => {
                    requests.push({ url, options, resolve, reject });
                }),
        );
        vi.stubGlobal("fetch", mockFetch);
        localStorage.clear();
    });

    afterEach(() => {
        cleanup();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it("サーバー設定の適用と同じ値の通知で PUT しない", async () => {
        const value = { theme: "dark" };
        localStorage.setItem(DISPLAY_KEY, JSON.stringify({ theme: "light" }));
        renderHook(() => useUserSettingsSync());
        expect(request(0).options.headers).toEqual({ "X-Expected-User-Id": "user-1" });
        await reply(0, { documents: [remote(value, 4)] });
        expect(readLocal()).toEqual(value);
        expect(localStorage.getItem(LAST_USER_KEY)).toBe("user-1");
        changeLocal(value);
        expect(requests).toHaveLength(1);
    });

    it("保存済みの版を PUT に含め、応答後は同じ値を再送しない", async () => {
        renderHook(() => useUserSettingsSync());
        await reply(0, { documents: [remote({ theme: "system" }, 4)] });
        changeLocal({ theme: "light" });
        expectPut(1, { theme: "light" }, 4);
        await reply(1, { document: remote({ theme: "light" }, 5) });
        changeLocal({ theme: "light" });
        expect(requests).toHaveLength(2);
        changeLocal({ theme: "dark" });
        expectPut(2, { theme: "dark" }, 5);
    });

    it.each(mappings)(
        "%s の初回作成には expectedVersion: null を使う",
        async (documentKey, storageKey) => {
            const value = { enabled: true };
            localStorage.setItem(storageKey, JSON.stringify(value));
            renderHook(() => useUserSettingsSync());
            await reply(0, { documents: [] });
            expect(request(1).url).toBe(`/api/user/settings/${documentKey}`);
            expectPut(1, value, null);
            expect(localStorage.getItem(LAST_USER_KEY)).toBeNull();
            await reply(1, { document: remote(value, 1, documentKey) });
            expect(localStorage.getItem(LAST_USER_KEY)).toBe("user-1");
        },
    );

    it("同じ利用者のローカル設定を作成でき、別利用者の引き継ぎ値は自動送信しない", async () => {
        localStorage.setItem(LAST_USER_KEY, "user-1");
        localStorage.setItem(DISPLAY_KEY, JSON.stringify({ theme: "dark" }));
        const { rerender } = renderHook(() => useUserSettingsSync());
        await reply(0, { documents: [] });
        expectPut(1, { theme: "dark" }, null);
        await reply(1, { document: remote({ theme: "dark" }) });
        auth = { ...auth, session: { authenticated: true, user: { id: "user-2" } } };
        rerender();
        await reply(2, { documents: [] });
        expect(requests).toHaveLength(3);
        expect(readLocal()).toEqual({ theme: "dark" });
        expect(localStorage.getItem(LAST_USER_KEY)).toBe("user-2");
        changeLocal({ theme: "light" });
        expectPut(3, { theme: "light" }, null, "user-2");
    });

    it("初期 GET 中の変更を残し、取得した版で最新版を送る", async () => {
        localStorage.setItem(DISPLAY_KEY, JSON.stringify({ theme: "system" }));
        renderHook(() => useUserSettingsSync());
        changeLocal({ theme: "dark" });
        expect(requests).toHaveLength(1);
        await reply(0, { documents: [remote({ theme: "light" }, 7)] });
        expect(readLocal()).toEqual({ theme: "dark" });
        expectPut(1, { theme: "dark" }, 7);
    });

    it.each([false, true])(
        "初回 PUT 失敗後も別利用者と再読込へ設定を引き継がない（StrictMode: %s）",
        async (reactStrictMode) => {
            const value = { theme: "dark" };
            localStorage.setItem(DISPLAY_KEY, JSON.stringify(value));
            const first = renderHook(() => useUserSettingsSync(), { reactStrictMode });
            await reply(requests.length - 1, { documents: [] });
            await reply(requests.length - 1, { error: "UNAVAILABLE" }, 503);
            first.unmount();
            auth = { ...auth, session: { authenticated: false, user: null } };
            const anonymous = renderHook(() => useUserSettingsSync(), { reactStrictMode });
            expect(readLocal()).toEqual(value);
            anonymous.unmount();
            auth = { ...auth, session: { authenticated: true, user: { id: "user-2" } } };
            for (let reload = 0; reload < 2; reload++) {
                const next = renderHook(() => useUserSettingsSync(), { reactStrictMode });
                const getIndex = requests.length - 1;
                await reply(getIndex, { documents: [] });
                expect(requests).toHaveLength(getIndex + 1);
                expect(readLocal()).toEqual(value);
                next.unmount();
            }
            auth = { ...auth, session: { authenticated: true, user: { id: "user-1" } } };
            renderHook(() => useUserSettingsSync(), { reactStrictMode });
            await reply(requests.length - 1, { documents: [] });
            expectPut(requests.length - 1, value, null);
        },
    );

    it("初期 GET 失敗と4文書の部分保存でも所属を個別に保持する", async () => {
        for (const [, storageKey] of mappings) {
            localStorage.setItem(storageKey, JSON.stringify({ owner: "A" }));
        }
        const first = renderHook(() => useUserSettingsSync());
        await reply(0, { error: "UNAVAILABLE" }, 503);
        first.unmount();
        auth = { ...auth, session: { authenticated: true, user: { id: "user-2" } } };
        const second = renderHook(() => useUserSettingsSync());
        await reply(1, { documents: [remote({ owner: "B" })] });
        expect(requests).toHaveLength(2);
        second.unmount();
        const third = renderHook(() => useUserSettingsSync());
        await reply(2, { documents: [] });
        expect(requests).toHaveLength(4);
        expect(request(3).url).toBe("/api/user/settings/match.display-settings");
        expectPut(3, { owner: "B" }, null, "user-2");
        third.unmount();
    });

    it("所属の保存に失敗したら同期を止め、再試行でも未確認の編集を送信しない", async () => {
        const sync = renderHook(() => useUserSettingsSync());
        await reply(0, { documents: [remote({ theme: "light" })] });
        const storage = localStorage;
        vi.stubGlobal("localStorage", {
            getItem: storage.getItem.bind(storage),
            setItem: (key: string, value: string) => {
                if (key.startsWith("shogi-user-settings-owner:")) throw new Error("Quota exceeded");
                storage.setItem(key, value);
            },
        });
        changeLocal({ theme: "dark" });
        expect(requests).toHaveLength(1);
        expect(sync.result.current.syncError).toContain("設定を同期できませんでした");
        vi.stubGlobal("localStorage", storage);
        auth = { ...auth, isLoadingSession: true };
        sync.rerender();
        auth = { ...auth, isLoadingSession: false };
        sync.rerender();
        await reply(1, { documents: [remote({ theme: "light" })] });
        expect(requests).toHaveLength(2);
        expect(readLocal()).toEqual({ theme: "dark" });
        expect(sync.result.current.syncError).toContain("設定を同期できませんでした");
    });

    it("初回の所属記録が保存できなければ通信せずローカル値を保持する", () => {
        localStorage.setItem(DISPLAY_KEY, JSON.stringify({ theme: "dark" }));
        const storage = localStorage;
        vi.stubGlobal("localStorage", {
            getItem: storage.getItem.bind(storage),
            setItem: () => {
                throw new Error("Quota exceeded");
            },
        });
        const sync = renderHook(() => useUserSettingsSync());
        expect(requests).toHaveLength(0);
        expect(readLocal()).toEqual({ theme: "dark" });
        expect(sync.result.current.syncError).toContain("設定を同期できませんでした");
    });

    it("所属記録と値が一致しない設定を再読込後に自動送信しない", async () => {
        localStorage.setItem(DISPLAY_KEY, JSON.stringify({ theme: "light" }));
        const first = renderHook(() => useUserSettingsSync());
        await reply(0, { documents: [] });
        first.unmount();
        localStorage.setItem(DISPLAY_KEY, JSON.stringify({ theme: "dark" }));
        renderHook(() => useUserSettingsSync());
        await reply(2, { documents: [] });
        expect(requests).toHaveLength(3);
        changeLocal({ theme: "system" });
        expectPut(3, { theme: "system" }, null);
    });

    it.each([false, true])(
        "所属の部分保存から復旧しても別利用者へ未記録の文書を渡さない（StrictMode: %s）",
        async (reactStrictMode) => {
            for (const [, key] of mappings)
                localStorage.setItem(key, JSON.stringify({ owner: "A" }));
            const storage = localStorage;
            vi.stubGlobal("localStorage", {
                getItem: storage.getItem.bind(storage),
                setItem: (key: string, value: string) => {
                    if (key === `shogi-user-settings-owner:${DISPLAY_KEY}`)
                        throw new Error("Quota exceeded");
                    storage.setItem(key, value);
                },
            });
            const first = renderHook(() => useUserSettingsSync(), { reactStrictMode });
            expect(first.result.current.syncError).toContain("設定を同期できませんでした");
            expect(requests).toHaveLength(0);
            first.unmount();
            vi.stubGlobal("localStorage", storage);
            auth = { ...auth, session: { authenticated: true, user: { id: "user-2" } } };
            renderHook(() => useUserSettingsSync(), { reactStrictMode });
            const getIndex = requests.length - 1;
            await reply(getIndex, { documents: [] });
            expect(requests).toHaveLength(getIndex + 1);
            for (const [, key] of mappings) expect(readLocal(key)).toEqual({ owner: "A" });
        },
    );

    it("壊れた所属情報の値は送信せず、サーバー値の取得で復旧する", async () => {
        localStorage.setItem(DISPLAY_KEY, JSON.stringify({ theme: "dark" }));
        localStorage.setItem(`shogi-user-settings-owner:${DISPLAY_KEY}`, "invalid json");
        const first = renderHook(() => useUserSettingsSync());
        await reply(0, { documents: [] });
        expect(requests).toHaveLength(1);
        first.unmount();
        renderHook(() => useUserSettingsSync());
        await reply(1, { documents: [remote({ theme: "light" }, 4)] });
        expect(readLocal()).toEqual({ theme: "light" });
        changeLocal({ theme: "dark" });
        expectPut(2, { theme: "dark" }, 4);
    });

    it("所属保存の障害中に別利用者が編集した未記録の値を初期所有者へ送らない", async () => {
        localStorage.setItem(DISPLAY_KEY, JSON.stringify({ owner: "A" }));
        const storage = localStorage;
        vi.stubGlobal("localStorage", {
            getItem: storage.getItem.bind(storage),
            setItem: (key: string, value: string) => {
                if (key === `shogi-user-settings-owner:${DISPLAY_KEY}`)
                    throw new Error("Quota exceeded");
                storage.setItem(key, value);
            },
        });
        const first = renderHook(() => useUserSettingsSync());
        first.unmount();
        auth = { ...auth, session: { authenticated: true, user: { id: "user-2" } } };
        const second = renderHook(() => useUserSettingsSync());
        changeLocal({ owner: "B" });
        second.unmount();
        expect(requests).toHaveLength(0);
        vi.stubGlobal("localStorage", storage);
        auth = { ...auth, session: { authenticated: true, user: { id: "user-1" } } };
        renderHook(() => useUserSettingsSync());
        await reply(0, { documents: [] });
        expect(requests).toHaveLength(1);
        expect(readLocal()).toEqual({ owner: "B" });
    });

    it("初期 GET 中の編集通知がない保存よりサーバー設定を優先する", async () => {
        renderHook(() => useUserSettingsSync());
        localStorage.setItem(DISPLAY_KEY, JSON.stringify({ theme: "dark" }));
        await reply(0, { documents: [remote({ theme: "light" }, 7)] });
        expect(readLocal()).toEqual({ theme: "light" });
        expect(requests).toHaveLength(1);
    });

    it.each([false, true])(
        "画面の初期値保存でサーバー設定を上書きしない（StrictMode: %s）",
        async (reactStrictMode) => {
            renderHook(() => useUserSettingsSync(), { reactStrictMode });
            const { result } = renderHook(() => useLocalStorage(DISPLAY_KEY, { sound: true }), {
                reactStrictMode,
            });
            const activeRequest = requests.length - 1;
            await reply(activeRequest, { documents: [remote({ sound: false }, 4)] });
            expect(result.current[0]).toEqual({ sound: false });
            expect(readLocal()).toEqual({ sound: false });
            expect(requests).toHaveLength(activeRequest + 1);
        },
    );

    it.each([false, true])(
        "画面での明示的な初期 GET 中の編集を保存する（StrictMode: %s）",
        async (reactStrictMode) => {
            renderHook(() => useUserSettingsSync(), { reactStrictMode });
            const { result } = renderHook(() => useLocalStorage(DISPLAY_KEY, { sound: true }), {
                reactStrictMode,
            });
            act(() => result.current[1]({ sound: false }));
            const activeRequest = requests.length - 1;
            await reply(activeRequest, { documents: [remote({ sound: true }, 4)] });
            expectPut(activeRequest + 1, { sound: false }, 4);
            expect(result.current[0]).toEqual({ sound: false });
        },
    );

    it.each([false, true])(
        "旧形式の正規化より初期 GET の時間設定を優先する（StrictMode: %s）",
        async (reactStrictMode) => {
            localStorage.setItem(
                TIME_KEY,
                JSON.stringify({
                    sente: { mainMs: 300, byoyomiMs: 30, enabled: true },
                    gote: { mainMs: 300, byoyomiMs: 30, enabled: true },
                }),
            );
            renderHook(() => useUserSettingsSync(), { reactStrictMode });
            const { result } = renderHook(
                () =>
                    useNormalizedSettings(
                        TIME_KEY,
                        defaultTimeSettings,
                        normalizeTimeSettings,
                        isSameTimeSettings,
                    ),
                { reactStrictMode },
            );
            const remoteTime = {
                sente: { mainMs: 600_000, byoyomiMs: 60_000, incrementMs: 0, enabled: true },
                gote: { mainMs: 600_000, byoyomiMs: 60_000, incrementMs: 0, enabled: true },
            };
            expect(readLocal(TIME_KEY)).toEqual(defaultTimeSettings);
            const activeRequest = requests.length - 1;
            await reply(activeRequest, {
                documents: [remote(remoteTime, 7, "match.time-settings")],
            });
            expect(readLocal(TIME_KEY)).toEqual(remoteTime);
            expect(result.current[0]).toEqual(remoteTime);
            expect(requests).toHaveLength(activeRequest + 1);
        },
    );

    it.each([false, true])(
        "旧形式の正規化後も初期 GET 中の利用者編集を保存する（StrictMode: %s）",
        async (reactStrictMode) => {
            localStorage.setItem(
                TIME_KEY,
                JSON.stringify({
                    sente: { mainMs: 300, byoyomiMs: 30, enabled: true },
                    gote: { mainMs: 300, byoyomiMs: 30, enabled: true },
                }),
            );
            renderHook(() => useUserSettingsSync(), { reactStrictMode });
            const { result } = renderHook(
                () =>
                    useNormalizedSettings(
                        TIME_KEY,
                        defaultTimeSettings,
                        normalizeTimeSettings,
                        isSameTimeSettings,
                    ),
                { reactStrictMode },
            );
            const editedTime = {
                ...defaultTimeSettings,
                sente: { mainMs: 900_000, byoyomiMs: 30_000, incrementMs: 0, enabled: true },
            };
            act(() => result.current[1](editedTime));
            const activeRequest = requests.length - 1;
            await reply(activeRequest, {
                documents: [remote(defaultTimeSettings, 7, "match.time-settings")],
            });
            expectPut(activeRequest + 1, editedTime, 7);
            expect(readLocal(TIME_KEY)).toEqual(editedTime);
            expect(result.current[0]).toEqual(editedTime);
        },
    );

    it.each([false, true])(
        "正規化effectと同時の利用者編集を古い値で戻さない（StrictMode: %s）",
        async (reactStrictMode) => {
            localStorage.setItem(
                TIME_KEY,
                JSON.stringify({
                    sente: { mainMs: 300, byoyomiMs: 30, enabled: true },
                    gote: { mainMs: 300, byoyomiMs: 30, enabled: true },
                }),
            );
            const editedTime = {
                ...defaultTimeSettings,
                sente: { mainMs: 900_000, byoyomiMs: 30_000, incrementMs: 0, enabled: true },
            };
            renderHook(() => useUserSettingsSync(), { reactStrictMode });
            const { result } = renderHook(
                () => {
                    const [settings, setSettings] = useNormalizedSettings(
                        TIME_KEY,
                        defaultTimeSettings,
                        normalizeTimeSettings,
                        isSameTimeSettings,
                    );
                    useLayoutEffect(() => setSettings(editedTime), [setSettings]);
                    return settings;
                },
                { reactStrictMode },
            );
            const activeRequest = requests.length - 1;
            await reply(activeRequest, {
                documents: [remote(defaultTimeSettings, 7, "match.time-settings")],
            });
            expectPut(activeRequest + 1, editedTime, 7);
            expect(readLocal(TIME_KEY)).toEqual(editedTime);
            expect(result.current).toEqual(editedTime);
        },
    );

    it.each([false, true])(
        "初期 GET 中に自動補正前の値へ戻す利用者編集を保存する（StrictMode: %s）",
        async (reactStrictMode) => {
            const savedTime = {
                sente: { mainMs: 600_000, byoyomiMs: 60_000, incrementMs: 0, enabled: true },
                gote: { mainMs: 600_000, byoyomiMs: 60_000, incrementMs: 0, enabled: true },
            };
            localStorage.setItem(TIME_KEY, JSON.stringify(savedTime));
            const sync = renderHook(() => useUserSettingsSync(), { reactStrictMode });
            const { result } = renderHook(
                () =>
                    useNormalizedSettings(
                        TIME_KEY,
                        defaultTimeSettings,
                        normalizeTimeSettings,
                        isSameTimeSettings,
                    ),
                { reactStrictMode },
            );
            const activeRequest = requests.length - 1;
            const alignedTime = {
                ...defaultTimeSettings,
                sente: { ...defaultTimeSettings.sente, enabled: false },
            };
            act(() => result.current[1](alignedTime, "automatic"));
            expect(readLocal(TIME_KEY)).toEqual(alignedTime);
            expect(requests).toHaveLength(activeRequest + 1);
            act(() => result.current[1](savedTime));
            expect(readLocal(TIME_KEY)).toEqual(savedTime);
            await reply(activeRequest, {
                documents: [remote(defaultTimeSettings, 7, "match.time-settings")],
            });
            expect(readLocal(TIME_KEY)).toEqual(savedTime);
            expect(result.current[0]).toEqual(savedTime);
            expectPut(activeRequest + 1, savedTime, 7);
            await reply(activeRequest + 1, {
                document: remote(savedTime, 8, "match.time-settings"),
            });
            expect(sync.result.current.syncError).toBeNull();
            expect(requests).toHaveLength(activeRequest + 2);
        },
    );

    it.each([
        { reactStrictMode: false, order: "user-first" },
        { reactStrictMode: true, order: "user-first" },
        { reactStrictMode: false, order: "automatic-first" },
        { reactStrictMode: true, order: "automatic-first" },
    ])(
        "初期 GET 中の同じbatchの編集と自動補正を保存する（$order、StrictMode: $reactStrictMode）",
        async ({ reactStrictMode, order }) => {
            const defaults = { sound: true, volume: 1 };
            const edited = { sound: false, volume: 0.5 };
            renderHook(() => useUserSettingsSync(), { reactStrictMode });
            const { result } = renderHook(() => useLocalStorage(DISPLAY_KEY, defaults), {
                reactStrictMode,
            });
            const setter = result.current[1];
            const edit = () => setter((previous) => ({ ...previous, sound: false }));
            const normalize = () =>
                setter((previous) => ({ ...previous, volume: 0.5 }), "automatic");
            act(() => {
                if (order === "user-first") {
                    edit();
                    normalize();
                } else {
                    normalize();
                    edit();
                }
            });
            const activeRequest = requests.length - 1;
            await reply(activeRequest, { documents: [remote(defaults, 7)] });
            expect(readLocal()).toEqual(edited);
            expect(result.current[0]).toEqual(edited);
            expectPut(activeRequest + 1, edited, 7);
            await reply(activeRequest + 1, { document: remote(edited, 8) });
            expect(requests).toHaveLength(activeRequest + 2);
        },
    );

    it.each([false, true])(
        "PUT 中の自動補正を未保存の編集として再送しない（StrictMode: %s）",
        async (reactStrictMode) => {
            const defaults = { sound: true, volume: 1 };
            const edited = { sound: false, volume: 1 };
            const normalized = { sound: false, volume: 0.5 };
            renderHook(() => useUserSettingsSync(), { reactStrictMode });
            const first = renderHook(() => useLocalStorage(DISPLAY_KEY, defaults), {
                reactStrictMode,
            });
            const second = renderHook(() => useLocalStorage(DISPLAY_KEY, defaults), {
                reactStrictMode,
            });
            const activeRequest = requests.length - 1;
            await reply(activeRequest, { documents: [remote(defaults, 7)] });
            act(() => first.result.current[1](edited));
            expectPut(activeRequest + 1, edited, 7);
            act(() => first.result.current[1](normalized, "automatic"));
            expect(second.result.current[0]).toEqual(normalized);
            await reply(activeRequest + 1, { document: remote(edited, 8) });
            expect(requests).toHaveLength(activeRequest + 2);
            expect(readLocal()).toEqual(normalized);
            const nextEdit = { sound: true, volume: 0.5 };
            act(() => first.result.current[1](nextEdit));
            expectPut(activeRequest + 2, nextEdit, 8);
        },
    );

    it("取得後の自動補正は画面へ反映し、次の利用者編集で同期する", async () => {
        renderHook(() => useUserSettingsSync());
        const first = renderHook(() => useLocalStorage(TIME_KEY, defaultTimeSettings));
        const second = renderHook(() => useLocalStorage(TIME_KEY, defaultTimeSettings));
        await reply(0, {
            documents: [remote(defaultTimeSettings, 7, "match.time-settings")],
        });
        const alignedTime = {
            ...defaultTimeSettings,
            sente: { ...defaultTimeSettings.sente, enabled: false },
        };
        act(() => first.result.current[1](alignedTime, "automatic"));
        expect(second.result.current[0]).toEqual(alignedTime);
        expect(requests).toHaveLength(1);
        const editedTime = {
            ...alignedTime,
            gote: { ...defaultTimeSettings.gote, mainMs: 900_000 },
        };
        act(() => first.result.current[1](editedTime));
        expectPut(1, editedTime, 7);
    });

    it.each(["failed-refetch", "stale-response"])(
        "拒否された PUT と同じ他端末の更新を自分の保存とみなさない（%s）",
        async (scenario) => {
            const { result, rerender } = renderHook(() => useUserSettingsSync());
            await reply(0, { documents: [remote({ sound: true }, 4)] });
            changeLocal({ sound: false });
            changeLocal({ sound: true });
            if (scenario === "failed-refetch") {
                await reply(1, { error: "SETTINGS_VERSION_CONFLICT" }, 409);
                await reply(2, { error: "INTERNAL_ERROR" }, 500);
            }
            auth = { ...auth, session: { authenticated: true, user: { id: "user-1" } } };
            rerender();
            if (scenario === "stale-response") {
                await reply(1, { error: "SETTINGS_VERSION_CONFLICT" }, 409);
            }
            const activeRequest = requests.length - 1;
            await reply(activeRequest, { documents: [remote({ sound: false }, 5)] });
            expect(requests).toHaveLength(activeRequest + 1);
            expect(readLocal()).toEqual({ sound: true });
            expect(result.current.syncError).toContain("更新が競合");
        },
    );

    it("パス権の設定は、知らない項目を持つ端末と行き来しても、書き戻しも食い違いの知らせも起こさない", async () => {
        const KEY = "shogi-pass-rights-settings";
        const documentKey = "match.pass-rights-settings";
        const defaults = { enabled: false, senteInitialCount: 2, goteInitialCount: 2 };
        const withUnknown = { ...defaults, confirmDialogThresholdMs: 10_000 };
        localStorage.setItem(KEY, JSON.stringify(defaults));
        const sync = renderHook(() => useUserSettingsSync());
        const settings = renderHook(() =>
            useNormalizedSettings(
                KEY,
                defaults,
                normalizePassRightsSettings,
                isSamePassRightsSettings,
            ),
        );
        await reply(0, { documents: [remote(withUnknown, 7, documentKey)] });
        expect(requests).toHaveLength(1);
        expect(settings.result.current[0]).toMatchObject(defaults);

        act(() => settings.result.current[1]((current) => ({ ...current, enabled: true })));
        const edited = { ...withUnknown, enabled: true };
        expectPut(1, edited, 7);
        await reply(1, { document: remote(edited, 8, documentKey) });
        expect(sync.result.current.syncError).toBeNull();

        auth = { ...auth, session: { authenticated: true, user: { id: "user-1" } } };
        sync.rerender();
        await reply(2, { documents: [remote({ ...defaults, enabled: true }, 9, documentKey)] });
        expect(requests).toHaveLength(3);
        expect(sync.result.current.syncError).toBeNull();
        act(() => settings.result.current[1]((current) => ({ ...current, goteInitialCount: 3 })));
        expectPut(3, { ...defaults, enabled: true, goteInitialCount: 3 }, 9);
        await reply(3, {
            document: remote({ ...defaults, enabled: true, goteInitialCount: 3 }, 10, documentKey),
        });
        expect(requests).toHaveLength(4);
        expect(sync.result.current.syncError).toBeNull();
    });

    it("別利用者へ切り替えた後の古い GET は設定も保存先も変えない", async () => {
        const { rerender } = renderHook(() => useUserSettingsSync());
        auth = { ...auth, session: { authenticated: true, user: { id: "user-2" } } };
        rerender();
        expect(request(0).options.signal?.aborted).toBe(true);
        await reply(1, { documents: [remote({ theme: "dark" }, 20)] });
        await reply(0, { documents: [remote({ theme: "light" }, 3)] });
        expect(readLocal()).toEqual({ theme: "dark" });
        expect(localStorage.getItem(LAST_USER_KEY)).toBe("user-2");
        changeLocal({ theme: "system" });
        expectPut(2, { theme: "system" }, 20, "user-2");
    });

    it("GET の本文解析が利用者切替より遅れても破棄する", async () => {
        let resolveBody: (payload: unknown) => void = () => {};
        const body = new Promise((resolve) => {
            resolveBody = resolve;
        });
        const { rerender } = renderHook(() => useUserSettingsSync());
        await act(async () => {
            const response = Response.json({});
            vi.spyOn(response, "json").mockReturnValue(body);
            request(0).resolve(response);
        });
        auth = { ...auth, session: { authenticated: true, user: { id: "user-2" } } };
        rerender();
        await reply(1, { documents: [remote({ theme: "dark" })] });
        await act(async () => {
            resolveBody({ documents: [remote({ theme: "light" })] });
        });
        expect(readLocal()).toEqual({ theme: "dark" });
        expect(requests).toHaveLength(2);
    });

    it("切替前の PUT 応答は新しい利用者の版を巻き戻さず、待機中の編集も送らない", async () => {
        const { rerender } = renderHook(() => useUserSettingsSync());
        await reply(0, { documents: [remote({ theme: "light" }, 3)] });
        changeLocal({ theme: "dark" });
        changeLocal({ theme: "system" });
        auth = { ...auth, session: { authenticated: true, user: { id: "user-2" } } };
        rerender();
        await reply(2, { documents: [remote({ theme: "light" }, 20)] });
        await reply(1, { document: remote({ theme: "dark" }, 4) });
        expect(readLocal()).toEqual({ theme: "light" });
        expect(requests).toHaveLength(3);
        changeLocal({ theme: "dark" });
        expectPut(3, { theme: "dark" }, 20, "user-2");
    });

    it("ログアウトは4つの設定と利用者マーカーを保持し、遅延応答を破棄する", async () => {
        for (const [, storageKey] of mappings)
            localStorage.setItem(storageKey, JSON.stringify({ local: storageKey }));
        localStorage.setItem(LAST_USER_KEY, "user-1");
        const { rerender } = renderHook(() => useUserSettingsSync());
        auth = { ...auth, session: { authenticated: false, user: null } };
        rerender();
        await reply(0, { documents: [remote({ theme: "remote" })] });
        for (const [, storageKey] of mappings)
            expect(readLocal(storageKey)).toEqual({ local: storageKey });
        expect(localStorage.getItem(LAST_USER_KEY)).toBe("user-1");
        changeLocal({ theme: "dark" });
        expect(requests).toHaveLength(1);
    });

    it("同一利用者のセッション再確認で初期 GET を再開し、停止中の編集も保存する", async () => {
        const { rerender } = renderHook(() => useUserSettingsSync());
        auth = { ...auth, isLoadingSession: true };
        rerender();
        changeLocal({ theme: "dark" });
        expect(request(0).options.signal?.aborted).toBe(true);
        auth = {
            ...auth,
            isLoadingSession: false,
            session: { authenticated: true, user: { id: "user-1" } },
        };
        rerender();
        await reply(1, { documents: [remote({ theme: "light" }, 5)] });
        expectPut(2, { theme: "dark" }, 5);
        await reply(0, { documents: [remote({ theme: "stale" }, 2)] });
        await reply(2, { document: remote({ theme: "dark" }, 6) });
        changeLocal({ theme: "system" });
        expectPut(3, { theme: "system" }, 6);
    });

    it("セッション取得失敗中は同期を再開しない", async () => {
        const { rerender } = renderHook(() => useUserSettingsSync());
        auth = { ...auth, sessionError: "offline" };
        rerender();
        await reply(0, { documents: [remote({ theme: "light" })] });
        changeLocal({ theme: "dark" });
        expect(requests).toHaveLength(1);
        auth = { ...auth, sessionError: null };
        rerender();
        await reply(1, { documents: [remote({ theme: "light" }, 4)] });
        expectPut(2, { theme: "dark" }, 4);
    });

    it("同じキーの PUT を直列化し、送信中の複数編集を最新値へまとめる", async () => {
        renderHook(() => useUserSettingsSync());
        await reply(0, { documents: [remote({ theme: "system" }, 4)] });
        changeLocal({ theme: "light" });
        changeLocal({ theme: "dark" });
        changeLocal({ theme: "custom" });
        expect(requests).toHaveLength(2);
        await reply(1, { document: remote({ theme: "light" }, 5) });
        expect(requests).toHaveLength(3);
        expectPut(2, { theme: "custom" }, 5);
        await reply(2, { document: remote({ theme: "custom" }, 6) });
        expect(readLocal()).toEqual({ theme: "custom" });
        expect(requests).toHaveLength(3);
    });

    it("PUT 中に元の値へ戻した変更も保存する", async () => {
        renderHook(() => useUserSettingsSync());
        await reply(0, { documents: [remote({ theme: "system" }, 4)] });
        changeLocal({ theme: "light" });
        changeLocal({ theme: "system" });
        await reply(1, { document: remote({ theme: "light" }, 5) });
        expectPut(2, { theme: "system" }, 5);
    });

    it("異なるキーの PUT は互いの完了を待たない", async () => {
        renderHook(() => useUserSettingsSync());
        await reply(0, {
            documents: [
                remote({ theme: "system" }, 4),
                remote({ depth: 10 }, 8, "match.analysis-settings"),
            ],
        });
        changeLocal({ theme: "light" });
        changeLocal({ depth: 12 }, "shogi-analysis-settings");
        expectPut(1, { theme: "light" }, 4);
        expectPut(2, { depth: 12 }, 8);
        expect(request(2).url).toBe("/api/user/settings/match.analysis-settings");
    });

    it("セッション再確認中に完了した自分の PUT を再取得で確認し、待機中の編集を保存する", async () => {
        const { rerender } = renderHook(() => useUserSettingsSync());
        await reply(0, { documents: [remote({ theme: "system" }, 4)] });
        changeLocal({ theme: "light" });
        changeLocal({ theme: "dark" });
        auth = { ...auth, session: { authenticated: true, user: { id: "user-1" } } };
        rerender();
        await reply(2, { documents: [remote({ theme: "light" }, 5)] });
        expectPut(3, { theme: "dark" }, 5);
        await reply(1, { document: remote({ theme: "light" }, 5) });
        expect(requests).toHaveLength(4);
        await reply(3, { document: remote({ theme: "dark" }, 6) });
        changeLocal({ theme: "custom" });
        expectPut(4, { theme: "custom" }, 6);
    });

    it("競合後にサーバーが同じ値なら保存済みとし、次の編集で取得した版を使う", async () => {
        const { result } = renderHook(() => useUserSettingsSync());
        await reply(0, { documents: [remote({ theme: "system" }, 4)] });
        changeLocal({ theme: "dark" });
        await reply(1, { error: "SETTINGS_VERSION_CONFLICT" }, 409);
        expect(request(2).options).toMatchObject({
            method: "GET",
            headers: { "X-Expected-User-Id": "user-1" },
        });
        await reply(2, { document: remote({ theme: "dark" }, 8) });
        expect(result.current.syncError).toBeNull();
        changeLocal({ theme: "dark" });
        expect(requests).toHaveLength(3);
        changeLocal({ theme: "light" });
        expectPut(3, { theme: "light" }, 8);
    });

    it.each([false, true])(
        "別タブで表示した値からの編集は取得した新しい版で再送する（StrictMode: %s）",
        async (reactStrictMode) => {
            const sync = renderHook(() => useUserSettingsSync(), { reactStrictMode });
            const ui = renderHook(() => useLocalStorage(DISPLAY_KEY, { theme: "system" }));
            const initial = requests.length - 1;
            await reply(initial, { documents: [remote({ theme: "system" }, 7)] });
            act(() => {
                localStorage.setItem(DISPLAY_KEY, JSON.stringify({ theme: "light" }));
                window.dispatchEvent(
                    new StorageEvent("storage", {
                        key: DISPLAY_KEY,
                        newValue: JSON.stringify({ theme: "light" }),
                        storageArea: localStorage,
                    }),
                );
            });
            expect(ui.result.current[0]).toEqual({ theme: "light" });
            act(() => ui.result.current[1]({ theme: "dark" }));
            expectPut(initial + 1, { theme: "dark" }, 7);
            await reply(initial + 1, { error: "SETTINGS_VERSION_CONFLICT" }, 409);
            await reply(initial + 2, { document: remote({ theme: "light" }, 8) });
            expectPut(initial + 3, { theme: "dark" }, 8);
            await reply(initial + 3, { document: remote({ theme: "dark" }, 9) });
            expect(sync.result.current.syncError).toBeNull();
            expect(readLocal()).toEqual({ theme: "dark" });
        },
    );

    it("設定画面を開く前の別タブ更新も編集開始値として使う", async () => {
        const sync = renderHook(() => useUserSettingsSync());
        await reply(0, { documents: [remote({ theme: "system" }, 7)] });
        act(() => {
            localStorage.setItem(DISPLAY_KEY, JSON.stringify({ theme: "light" }));
            window.dispatchEvent(
                new StorageEvent("storage", {
                    key: DISPLAY_KEY,
                    newValue: JSON.stringify({ theme: "light" }),
                    storageArea: localStorage,
                }),
            );
        });
        const ui = renderHook(() => useLocalStorage(DISPLAY_KEY, { theme: "system" }));
        expect(ui.result.current[0]).toEqual({ theme: "light" });
        act(() => ui.result.current[1]({ theme: "dark" }));
        await reply(1, { error: "SETTINGS_VERSION_CONFLICT" }, 409);
        await reply(2, { document: remote({ theme: "light" }, 8) });
        expectPut(3, { theme: "dark" }, 8);
        expect(sync.result.current.syncError).toBeNull();
    });

    it("native storageの受信では別利用者の所属を移さず自動送信しない", async () => {
        const sync = renderHook(() => useUserSettingsSync());
        await reply(0, { documents: [remote({ theme: "system" }, 7)] });
        const ownerKey = `shogi-user-settings-owner:${DISPLAY_KEY}`;
        const owner = JSON.stringify({
            userId: "user-2",
            value: JSON.stringify({ theme: "light" }),
        });
        act(() => {
            localStorage.setItem(DISPLAY_KEY, JSON.stringify({ theme: "light" }));
            localStorage.setItem(ownerKey, owner);
            window.dispatchEvent(
                new StorageEvent("storage", { key: DISPLAY_KEY, storageArea: localStorage }),
            );
        });
        expect(localStorage.getItem(ownerKey)).toBe(owner);
        expect(requests).toHaveLength(1);
        auth = { ...auth, session: { authenticated: true, user: { id: "user-1" } } };
        sync.rerender();
        await reply(1, { documents: [] });
        expect(requests).toHaveLength(2);
        expect(localStorage.getItem(ownerKey)).toBe(owner);
    });

    it("PUT応答待ちに受信した別タブの値を、保存成功後の編集開始値にする", async () => {
        renderHook(() => useUserSettingsSync());
        const ui = renderHook(() => useLocalStorage(DISPLAY_KEY, { theme: "system" }));
        await reply(0, { documents: [remote({ theme: "system" }, 7)] });
        act(() => ui.result.current[1]({ theme: "light" }));
        act(() => {
            localStorage.setItem(DISPLAY_KEY, JSON.stringify({ theme: "dark" }));
            window.dispatchEvent(
                new StorageEvent("storage", {
                    key: DISPLAY_KEY,
                    newValue: JSON.stringify({ theme: "dark" }),
                    storageArea: localStorage,
                }),
            );
        });
        expect(ui.result.current[0]).toEqual({ theme: "dark" });
        await reply(1, { document: remote({ theme: "light" }, 8) });
        act(() => ui.result.current[1]({ theme: "light" }));
        expectPut(2, { theme: "light" }, 8);
        await reply(2, { error: "SETTINGS_VERSION_CONFLICT" }, 409);
        await reply(3, { document: remote({ theme: "dark" }, 9) });
        expectPut(4, { theme: "light" }, 9);
    });

    it.each(["dark", "system"])(
        "PUT応答前に別タブの%sから再選択した送信中と同じ値も保存する",
        async (theme) => {
            renderHook(() => useUserSettingsSync());
            const ui = renderHook(() => useLocalStorage(DISPLAY_KEY, { theme: "system" }));
            await reply(0, { documents: [remote({ theme: "system" }, 7)] });
            act(() => ui.result.current[1]({ theme: "light" }));
            act(() => {
                localStorage.setItem(DISPLAY_KEY, JSON.stringify({ theme }));
                window.dispatchEvent(
                    new StorageEvent("storage", {
                        key: DISPLAY_KEY,
                        newValue: JSON.stringify({ theme }),
                        storageArea: localStorage,
                    }),
                );
            });
            expect(ui.result.current[0]).toEqual({ theme });
            act(() => ui.result.current[1]({ theme: "light" }));
            await reply(1, { document: remote({ theme: "light" }, 8) });
            expectPut(2, { theme: "light" }, 8);
            await reply(2, { error: "SETTINGS_VERSION_CONFLICT" }, 409);
            await reply(3, { document: remote({ theme }, 9) });
            expectPut(4, { theme: "light" }, 9);
        },
    );

    it("古い競合GETと同じ値への再選択を保存済みにしない", async () => {
        const sync = renderHook(() => useUserSettingsSync());
        await reply(0, { documents: [remote({ theme: "system" }, 7)] });
        changeLocal({ theme: "light" });
        await reply(1, { error: "SETTINGS_VERSION_CONFLICT" }, 409);
        act(() => {
            localStorage.setItem(DISPLAY_KEY, JSON.stringify({ theme: "dark" }));
            window.dispatchEvent(
                new StorageEvent("storage", { key: DISPLAY_KEY, storageArea: localStorage }),
            );
        });
        changeLocal({ theme: "light" });
        await reply(2, { document: remote({ theme: "light" }, 8) });
        expect(sync.result.current.syncError).toContain("更新が競合");
        expect(readLocal()).toEqual({ theme: "light" });
    });

    it.each(["light", "custom"])(
        "再初期化GETで古い送信を確認しても%sへの新しい編集基準を保つ",
        async (theme) => {
            const sync = renderHook(() => useUserSettingsSync());
            await reply(0, { documents: [remote({ theme: "system" }, 7)] });
            changeLocal({ theme: "light" });
            auth = { ...auth, session: { authenticated: true, user: { id: "user-1" } } };
            sync.rerender();
            act(() => {
                localStorage.setItem(DISPLAY_KEY, JSON.stringify({ theme: "dark" }));
                window.dispatchEvent(
                    new StorageEvent("storage", { key: DISPLAY_KEY, storageArea: localStorage }),
                );
            });
            changeLocal({ theme });
            await reply(2, { documents: [remote({ theme: "light" }, 8)] });
            expectPut(3, { theme }, 8);
            await reply(3, { error: "SETTINGS_VERSION_CONFLICT" }, 409);
            await reply(4, { document: remote({ theme: "dark" }, 9) });
            expectPut(5, { theme }, 9);
            await reply(5, { document: remote({ theme }, 10) });
            expect(sync.result.current.syncError).toBeNull();
        },
    );

    it("再取得中の追加編集も元の編集開始値と照合し、最新の編集だけを再送する", async () => {
        renderHook(() => useUserSettingsSync());
        await reply(0, { documents: [remote({ theme: "system" }, 7)] });
        receiveLocal({ theme: "light" });
        changeLocal({ theme: "dark" });
        await reply(1, { error: "SETTINGS_VERSION_CONFLICT" }, 409);
        changeLocal({ theme: "custom" });
        await reply(2, { document: remote({ theme: "light" }, 8) });
        expectPut(3, { theme: "custom" }, 8);
        expect(requests).toHaveLength(4);
    });

    it("再送後も版が競合した場合は無限に再送せず編集を保持する", async () => {
        const sync = renderHook(() => useUserSettingsSync());
        await reply(0, { documents: [remote({ theme: "system" }, 7)] });
        receiveLocal({ theme: "light" });
        changeLocal({ theme: "dark" });
        await reply(1, { error: "SETTINGS_VERSION_CONFLICT" }, 409);
        await reply(2, { document: remote({ theme: "light" }, 8) });
        expectPut(3, { theme: "dark" }, 8);
        await reply(3, { error: "SETTINGS_VERSION_CONFLICT" }, 409);
        await reply(4, { document: remote({ theme: "light" }, 9) });
        expect(requests).toHaveLength(5);
        expect(sync.result.current.syncError).toContain("更新が競合");
        expect(readLocal()).toEqual({ theme: "dark" });
    });

    it("再送中に別タブの更新から編集し直すと新しい編集を一度再送する", async () => {
        const sync = renderHook(() => useUserSettingsSync());
        await reply(0, { documents: [remote({ theme: "system" }, 7)] });
        receiveLocal({ theme: "light" });
        changeLocal({ theme: "dark" });
        await reply(1, { error: "SETTINGS_VERSION_CONFLICT" }, 409);
        await reply(2, { document: remote({ theme: "light" }, 8) });
        expectPut(3, { theme: "dark" }, 8);
        act(() => {
            localStorage.setItem(DISPLAY_KEY, JSON.stringify({ theme: "custom" }));
            window.dispatchEvent(
                new StorageEvent("storage", { key: DISPLAY_KEY, storageArea: localStorage }),
            );
        });
        changeLocal({ theme: "light" });
        await reply(3, { error: "SETTINGS_VERSION_CONFLICT" }, 409);
        await reply(4, { document: remote({ theme: "custom" }, 9) });
        expectPut(5, { theme: "light" }, 9);
        await reply(5, { document: remote({ theme: "light" }, 10) });
        expect(sync.result.current.syncError).toBeNull();
    });

    it("再取得した値が表示済みの開始値と違えば再送しない", async () => {
        const sync = renderHook(() => useUserSettingsSync());
        await reply(0, { documents: [remote({ theme: "system" }, 7)] });
        receiveLocal({ theme: "light" });
        changeLocal({ theme: "dark" });
        await reply(1, { error: "SETTINGS_VERSION_CONFLICT" }, 409);
        await reply(2, { document: remote({ theme: "another-device" }, 9) });
        expect(requests).toHaveLength(3);
        expect(sync.result.current.syncError).toContain("更新が競合");
        expect(readLocal()).toEqual({ theme: "dark" });
    });

    it("未確定PUTが残る場合は編集開始値と一致しても自動で版を進めない", async () => {
        const sync = renderHook(() => useUserSettingsSync());
        await reply(0, { documents: [remote({ theme: "system" }, 7)] });
        changeLocal({ theme: "light" });
        changeLocal({ theme: "dark" });
        auth = { ...auth, session: { authenticated: true, user: { id: "user-1" } } };
        sync.rerender();
        await reply(2, { documents: [remote({ theme: "system" }, 7)] });
        expectPut(3, { theme: "dark" }, 7);
        await reply(3, { error: "SETTINGS_VERSION_CONFLICT" }, 409);
        await reply(4, { document: remote({ theme: "system" }, 8) });
        expect(requests).toHaveLength(5);
        expect(sync.result.current.syncError).toContain("更新が競合");
    });

    it("送信成功後に待機していた編集は成功値を基準に再送できる", async () => {
        renderHook(() => useUserSettingsSync());
        await reply(0, { documents: [remote({ theme: "system" }, 7)] });
        changeLocal({ theme: "light" });
        changeLocal({ theme: "dark" });
        await reply(1, { document: remote({ theme: "light" }, 8) });
        expectPut(2, { theme: "dark" }, 8);
        await reply(2, { error: "SETTINGS_VERSION_CONFLICT" }, 409);
        await reply(3, { document: remote({ theme: "light" }, 9) });
        expectPut(4, { theme: "dark" }, 9);
    });

    it.each(["system", "light"])(
        "GETで自分の保存を確認した後は成功値を基準に照合する（再取得値: %s）",
        async (theme) => {
            const sync = renderHook(() => useUserSettingsSync());
            await reply(0, { documents: [remote({ theme: "system" }, 7)] });
            changeLocal({ theme: "light" });
            changeLocal({ theme: "dark" });
            auth = { ...auth, session: { authenticated: true, user: { id: "user-1" } } };
            sync.rerender();
            await reply(2, { documents: [remote({ theme: "light" }, 8)] });
            expectPut(3, { theme: "dark" }, 8);
            await reply(3, { error: "SETTINGS_VERSION_CONFLICT" }, 409);
            await reply(4, { document: remote({ theme }, 9) });
            if (theme === "light") {
                expectPut(5, { theme: "dark" }, 9);
            } else {
                expect(requests).toHaveLength(5);
                expect(sync.result.current.syncError).toContain("更新が競合");
            }
            expect(readLocal()).toEqual({ theme: "dark" });
        },
    );

    it("中断した PUT が未確定なら、GET と一致する取り消し編集も条件付きで保存する", async () => {
        const { result, rerender } = renderHook(() => useUserSettingsSync());
        await reply(0, { documents: [remote({ theme: "system" }, 4)] });
        changeLocal({ theme: "light" });
        changeLocal({ theme: "system" });
        auth = { ...auth, session: { authenticated: true, user: { id: "user-1" } } };
        rerender();
        await reply(2, { documents: [remote({ theme: "system" }, 4)] });
        expectPut(3, { theme: "system" }, 4);
        await reply(1, { document: remote({ theme: "light" }, 5) });
        await reply(3, { error: "SETTINGS_VERSION_CONFLICT" }, 409);
        await reply(4, { document: remote({ theme: "light" }, 5) });
        expect(readLocal()).toEqual({ theme: "system" });
        expect(result.current.syncError).toContain("更新が競合");
        expect(requests).toHaveLength(5);
    });

    it("PUT 失敗後に同じサーバー版を再確認できたら最新の編集を再送する", async () => {
        const { result, rerender } = renderHook(() => useUserSettingsSync());
        await reply(0, { documents: [remote({ theme: "system" }, 4)] });
        changeLocal({ theme: "light" });
        changeLocal({ theme: "dark" });
        await reply(1, { error: "INTERNAL_ERROR" }, 500);
        expect(requests).toHaveLength(2);
        expect(result.current.syncError).toContain("同期できません");
        auth = { ...auth, session: { authenticated: true, user: { id: "user-1" } } };
        rerender();
        await reply(2, { documents: [remote({ theme: "system" }, 4)] });
        expectPut(3, { theme: "dark" }, 4);
        await reply(3, { document: remote({ theme: "dark" }, 5) });
        expect(result.current.syncError).toBeNull();
    });

    it("競合の再取得に失敗してもローカル編集を保ち、確認できるまで送信しない", async () => {
        const { result, rerender } = renderHook(() => useUserSettingsSync());
        await reply(0, { documents: [remote({ theme: "system" }, 4)] });
        changeLocal({ theme: "dark" });
        await reply(1, { error: "SETTINGS_VERSION_CONFLICT" }, 409);
        await reply(2, { error: "INTERNAL_ERROR" }, 500);
        expect(readLocal()).toEqual({ theme: "dark" });
        expect(result.current.syncError).toContain("同期できません");
        auth = { ...auth, session: { authenticated: true, user: { id: "user-1" } } };
        rerender();
        await reply(3, { documents: [remote({ theme: "light" }, 5)] });
        expect(requests).toHaveLength(4);
        expect(result.current.syncError).toContain("更新が競合");
    });

    it("異なる値との競合はローカル値と通知を保持し、再確認だけでは上書きしない", async () => {
        const { result, rerender } = renderHook(() => useUserSettingsSync());
        await reply(0, { documents: [remote({ theme: "system" }, 4)] });
        changeLocal({ theme: "dark" });
        await reply(1, { error: "SETTINGS_VERSION_CONFLICT" }, 409);
        await reply(2, { document: remote({ theme: "light" }, 8) });
        expect(readLocal()).toEqual({ theme: "dark" });
        expect(result.current.syncError).toContain("表示設定の更新が競合");
        act(() => result.current.retrySync());
        expect(mockRefreshAuth).toHaveBeenCalledOnce();
        auth = { ...auth, session: { authenticated: true, user: { id: "user-1" } } };
        rerender();
        await reply(3, { documents: [remote({ theme: "light" }, 8)] });
        expect(readLocal()).toEqual({ theme: "dark" });
        expect(result.current.syncError).toContain("更新が競合");
        expect(requests).toHaveLength(4);
        changeLocal({ theme: "custom" });
        expectPut(4, { theme: "custom" }, 8);
        await reply(4, { document: remote({ theme: "custom" }, 9) });
        expect(result.current.syncError).toBeNull();
    });

    it("初回作成の競合でも既存値を上書きしない", async () => {
        localStorage.setItem(DISPLAY_KEY, JSON.stringify({ theme: "dark" }));
        const { result } = renderHook(() => useUserSettingsSync());
        await reply(0, { documents: [] });
        await reply(1, { error: "SETTINGS_VERSION_CONFLICT" }, 409);
        await reply(2, { document: remote({ theme: "light" }) });
        expectPut(1, { theme: "dark" }, null);
        expect(result.current.syncError).toContain("更新が競合");
        expect(readLocal()).toEqual({ theme: "dark" });
        expect(requests).toHaveLength(3);
    });

    it("競合の再取得が利用者切替後に届いても設定と通知を変更しない", async () => {
        const { result, rerender } = renderHook(() => useUserSettingsSync());
        await reply(0, { documents: [remote({ theme: "system" }, 4)] });
        changeLocal({ theme: "dark" });
        await reply(1, { error: "SETTINGS_VERSION_CONFLICT" }, 409);
        auth = { ...auth, session: { authenticated: true, user: { id: "user-2" } } };
        rerender();
        await reply(3, { documents: [remote({ theme: "light" }, 20)] });
        await reply(2, { document: remote({ theme: "remote" }, 8) });
        expect(result.current.syncError).toBeNull();
        expect(readLocal()).toEqual({ theme: "light" });
        changeLocal({ theme: "dark" });
        expectPut(4, { theme: "dark" }, 20, "user-2");
    });

    it("初期取得に失敗したら版を知らないまま送信せず、再確認後に編集を保存する", async () => {
        const { result, rerender } = renderHook(() => useUserSettingsSync());
        await reply(0, { error: "INTERNAL_ERROR" }, 500);
        expect(result.current.syncError).toContain("同期できません");
        changeLocal({ theme: "dark" });
        expect(requests).toHaveLength(1);
        auth = { ...auth, session: { authenticated: true, user: { id: "user-1" } } };
        rerender();
        await reply(1, { documents: [remote({ theme: "light" }, 8)] });
        expectPut(2, { theme: "dark" }, 8);
    });

    it("再確認の結果が出るまでエラーを残し、同期が済んだときだけ消す", async () => {
        const rendered: boolean[] = [];
        const { result, rerender } = renderHook(() => {
            const sync = useUserSettingsSync();
            rendered.push(sync.isRechecking);
            return sync;
        });
        const recheck = () => {
            auth = { ...auth, isLoadingSession: true };
            rerender();
            rendered.length = 0;
            expect(result.current).toMatchObject({ isRechecking: true, syncError: message });
            auth = {
                ...auth,
                isLoadingSession: false,
                session: { authenticated: true, user: { id: "user-1" } },
            };
            rerender();
            expect(result.current).toMatchObject({ isRechecking: true, syncError: message });
            expect(rendered).not.toContain(false);
        };
        await reply(0, { error: "INTERNAL_ERROR" }, 500);
        const message = result.current.syncError;
        expect(message).toContain("同期できません");
        expect(result.current.isRechecking).toBe(false);

        recheck();
        await reply(1, { error: "INTERNAL_ERROR" }, 500);
        expect(result.current).toMatchObject({ isRechecking: false, syncError: message });

        changeLocal({ theme: "dark" });
        recheck();
        await reply(2, { documents: [] });
        expect(result.current).toMatchObject({ isRechecking: true, syncError: message });
        await reply(3, { error: "UNAVAILABLE" }, 503);
        expect(result.current).toMatchObject({ isRechecking: false, syncError: message });

        recheck();
        await reply(4, { documents: [] });
        await reply(5, { document: remote({ theme: "dark" }) });
        expect(result.current).toMatchObject({ isRechecking: false, syncError: null });
    });

    it("再確認でセッションを読めなければ、エラーを残して押し直せるようにする", async () => {
        const { result, rerender } = renderHook(() => useUserSettingsSync());
        await reply(0, { error: "INTERNAL_ERROR" }, 500);
        const message = result.current.syncError;
        auth = { ...auth, isLoadingSession: true };
        rerender();
        auth = { ...auth, isLoadingSession: false, sessionError: "offline" };
        rerender();
        expect(result.current).toMatchObject({ isRechecking: false, syncError: message });
    });

    it("再確認でセッションを読めずに止まっている間の編集では、エラーを消さず、直ってから送る", async () => {
        const { result, rerender } = renderHook(() => useUserSettingsSync());
        await reply(0, { documents: [] });
        changeLocal({ theme: "dark" });
        await reply(1, { error: "INTERNAL_ERROR" }, 500);
        const message = result.current.syncError;
        expect(message).toContain("同期できません");

        auth = { ...auth, isLoadingSession: true };
        rerender();
        changeLocal({ theme: "light" });
        expect(result.current).toMatchObject({ isRechecking: true, syncError: message });
        auth = { ...auth, isLoadingSession: false, sessionError: "offline" };
        rerender();
        changeLocal({ theme: "system" });
        expect(result.current).toMatchObject({ isRechecking: false, syncError: message });
        expect(requests).toHaveLength(2);

        auth = { ...auth, sessionError: null };
        rerender();
        await reply(2, { documents: [] });
        expectPut(3, { theme: "system" }, null);
        await reply(3, { document: remote({ theme: "system" }) });
        expect(result.current).toMatchObject({ isRechecking: false, syncError: null });
    });

    it("別の利用者に替わったら、前の利用者のエラーを消す", async () => {
        const { result, rerender } = renderHook(() => useUserSettingsSync());
        await reply(0, { error: "INTERNAL_ERROR" }, 500);
        auth = { ...auth, session: { authenticated: true, user: { id: "user-2" } } };
        rerender();
        expect(result.current.syncError).toBeNull();
    });

    it("PUT の通信失敗後に他端末の更新が見つかったら自動再送しない", async () => {
        const { result, rerender } = renderHook(() => useUserSettingsSync());
        await reply(0, { documents: [remote({ theme: "system" }, 4)] });
        changeLocal({ theme: "dark" });
        await act(async () => {
            request(1).reject(new TypeError("Failed to fetch"));
        });
        expect(result.current.syncError).toContain("同期できません");
        auth = { ...auth, session: { authenticated: true, user: { id: "user-1" } } };
        rerender();
        await reply(2, { documents: [remote({ theme: "light" }, 5)] });
        expect(result.current.syncError).toContain("更新が競合");
        expect(readLocal()).toEqual({ theme: "dark" });
        expect(requests).toHaveLength(3);
    });

    it.each([
        [401, "UNAUTHORIZED"],
        [409, "SETTINGS_USER_MISMATCH"],
    ] as const)(
        "%s %s で停止し、認証再確認が同じ利用者でも一度だけ自動で再試行する",
        async (status, error) => {
            const { result, rerender } = renderHook(() => useUserSettingsSync());
            await reply(0, { error }, status);
            expect(mockRefreshAuth).toHaveBeenCalledOnce();
            expect(request(0).options.signal?.aborted).toBe(true);
            expect(result.current.syncError).toContain("ログイン状態");
            changeLocal({ theme: "dark" });
            expect(requests).toHaveLength(1);
            auth = { ...auth, session: { authenticated: true, user: { id: "user-1" } } };
            rerender();
            await reply(1, { error }, status);
            expect(mockRefreshAuth).toHaveBeenCalledOnce();
            expect(result.current.syncError).toContain("ログイン状態");
            expect(requests).toHaveLength(2);
        },
    );

    it("PUT の利用者不一致では待機中の編集を送信せず、同一利用者の再確認で再開する", async () => {
        const { result, rerender } = renderHook(() => useUserSettingsSync());
        await reply(0, { documents: [remote({ theme: "system" }, 4)] });
        changeLocal({ theme: "dark" });
        changeLocal({ theme: "light" });
        await reply(1, { error: "SETTINGS_USER_MISMATCH" }, 409);
        expect(requests).toHaveLength(2);
        expect(mockRefreshAuth).toHaveBeenCalledOnce();
        expect(readLocal()).toEqual({ theme: "light" });
        auth = { ...auth, session: { authenticated: true, user: { id: "user-1" } } };
        rerender();
        await reply(2, { documents: [remote({ theme: "system" }, 4)] });
        expectPut(3, { theme: "light" }, 4);
        await reply(3, { document: remote({ theme: "light" }, 5) });
        expect(result.current.syncError).toBeNull();
    });

    it("StrictMode の破棄された GET とアンマウント後の応答を無視する", async () => {
        const { unmount } = renderHook(() => useUserSettingsSync(), { reactStrictMode: true });
        expect(requests).toHaveLength(2);
        expect(request(0).options.signal?.aborted).toBe(true);
        await reply(1, { documents: [remote({ theme: "dark" }, 4)] });
        await reply(0, { documents: [remote({ theme: "light" }, 1)] });
        expect(readLocal()).toEqual({ theme: "dark" });
        changeLocal({ theme: "system" });
        unmount();
        expect(request(2).options.signal?.aborted).toBe(true);
        await reply(2, { document: remote({ theme: "system" }, 5) });
        expect(requests).toHaveLength(3);
        expect(readLocal()).toEqual({ theme: "system" });
    });
});
