import { useSyncExternalStore } from "react";

const subscribe = (onChange: () => void): (() => void) => {
    window.addEventListener("online", onChange);
    window.addEventListener("offline", onChange);
    return () => {
        window.removeEventListener("online", onChange);
        window.removeEventListener("offline", onChange);
    };
};

/** 端末がネットワークにつながっているか。つながっていても、サーバーへ届くとは限らない。 */
export const useIsOnline = (): boolean =>
    useSyncExternalStore(subscribe, () => navigator.onLine !== false);
