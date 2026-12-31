import {
    LOCAL_STORAGE_SYNC_EVENT,
    type LocalStorageSyncDetail,
} from "@shogi/ui/components/shogi-match/hooks/useLocalStorage";
import { useEffect, useState } from "react";
import { createUserSettingsSync } from "../lib/userSettingsSync";
import { dispatchAuthSessionSyncEvent, useAuthSession } from "./useAuthSession";

export function useUserSettingsSync(): {
    syncError: string | null;
    /** エラーを出したまま、直ったかを確かめている */
    isRechecking: boolean;
    retrySync: () => void;
} {
    const { session, sessionError, isLoadingSession } = useAuthSession();
    const [syncError, setSyncError] = useState<string | null>(null);
    const [isSyncing, setIsSyncing] = useState(false);
    const [sync] = useState(() =>
        createUserSettingsSync((message, isRechecking) => {
            setSyncError(message);
            setIsSyncing(isRechecking);
        }, dispatchAuthSessionSyncEvent),
    );

    useEffect(() => {
        const handleLocalStorageSync = (event: Event): void => {
            const detail = (event as CustomEvent<LocalStorageSyncDetail>).detail;
            if (detail?.key) sync.localChanged(detail.key, detail.source);
        };
        const handleStorage = (event: StorageEvent): void => {
            if (event.storageArea === window.localStorage) sync.storageChanged(event.key);
        };
        window.addEventListener(LOCAL_STORAGE_SYNC_EVENT, handleLocalStorageSync);
        window.addEventListener("storage", handleStorage);
        return () => {
            window.removeEventListener(LOCAL_STORAGE_SYNC_EVENT, handleLocalStorageSync);
            window.removeEventListener("storage", handleStorage);
        };
    }, [sync]);

    useEffect(() => {
        if (isLoadingSession || sessionError) {
            sync.suspend(isLoadingSession);
        } else if (session?.authenticated) {
            sync.start(session.user.id);
        } else {
            sync.reset();
        }
        return () => sync.suspend();
    }, [isLoadingSession, session, sessionError, sync]);

    return {
        syncError,
        isRechecking: syncError !== null && (isLoadingSession || isSyncing),
        retrySync: dispatchAuthSessionSyncEvent,
    };
}
