import { useLocation } from "@tanstack/react-router";
import { useState } from "react";

/**
 * 棋譜を見る画面で、見ていた手数を残す場所の名前。履歴の位置ごとに分けるので、読み直しや「戻る」では
 * 同じ名前になり、リンクから開き直したときは別の名前になる。画面の `key` にも使う。
 */
export function useSavedPlyKey(screen: "public-game" | "rshogi-game", id: string): string {
    const entryKey = useLocation({ select: (location) => location.state.__TSR_key });
    return `ramu-${screen}-ply:${id}:${entryKey}`;
}

/** 前に見ていた手数（無ければ undefined）と、いまの手数を残す操作。 */
export function useSavedPly(storageKey: string): {
    initialPly: number | undefined;
    savePly: (ply: number) => void;
} {
    const [initialPly] = useState(() => {
        try {
            const saved = window.sessionStorage.getItem(storageKey);
            return saved !== null && /^\d+$/.test(saved) ? Number(saved) : undefined;
        } catch {
            return undefined;
        }
    });
    const savePly = (ply: number): void => {
        try {
            window.sessionStorage.setItem(storageKey, String(ply));
        } catch {
            // 履歴を保存できない環境でも、盤の操作と研究ノートへの引き継ぎは続ける。
        }
    };
    return { initialPly, savePly };
}
