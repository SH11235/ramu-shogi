import { useEffect, useState, useSyncExternalStore } from "react";

const PROBE_URL = `${import.meta.env.BASE_URL}ramu.jpeg`;
const PROBE_INTERVAL_MS = 5_000;

const subscribe = (onChange: () => void): (() => void) => {
    window.addEventListener("online", onChange);
    window.addEventListener("offline", onChange);
    return () => {
        window.removeEventListener("online", onChange);
        window.removeEventListener("offline", onChange);
    };
};

/**
 * 端末がネットワークにつながっているか。つながっていても、サーバーへ届くとは限らない。
 *
 * VPN や仮想の通信口の都合で、つながっていても圏外と答え続けるブラウザがある。圏外と答える間は、
 * サーバーに実際に届くかを確かめ、届けばつながっているとみなす。
 */
export const useIsOnline = (): boolean => {
    const claimsOnline = useSyncExternalStore(subscribe, () => navigator.onLine !== false);
    const [hasReached, setHasReached] = useState(false);
    useEffect(() => {
        if (claimsOnline) return;
        let isActive = true;
        let controller: AbortController | undefined;
        const probe = async () => {
            // 応答が無いまま待ち続けている前の回を打ち切る
            controller?.abort();
            controller = new AbortController();
            let isReached = false;
            try {
                const response = await fetch(PROBE_URL, {
                    method: "HEAD",
                    cache: "no-store",
                    redirect: "error",
                    signal: controller.signal,
                });
                isReached = response.ok;
            } catch {
                // 届かなかった
            }
            if (isActive) setHasReached(isReached);
        };
        void probe();
        // 圏外と答え続けるブラウザは本当に切れても知らせないので、届いた後も確かめ続ける
        const timer = window.setInterval(probe, PROBE_INTERVAL_MS);
        return () => {
            isActive = false;
            controller?.abort();
            window.clearInterval(timer);
            setHasReached(false);
        };
    }, [claimsOnline]);
    return claimsOnline || hasReached;
};
