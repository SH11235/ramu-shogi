import type { RouterHistory } from "@tanstack/react-router";
import { type BookView, restoreView } from "./view";

const KEY = "ramu-book-unsaved";
type State = RouterHistory["location"]["state"];

/**
 * まだ履歴に書いていない手順を、同じタブに残す。
 * ページを離れるときに履歴を書き換えても、読み込み直しは書き換える前の履歴で開かれる。
 */
export function keepUnsaved({ __TSR_key }: State, view: BookView) {
    try {
        window.sessionStorage.setItem(KEY, JSON.stringify({ at: __TSR_key, view }));
    } catch {
        // 端末に残せない設定なら、少し前に履歴へ書いた手順で開く。
    }
}

/** 履歴のその位置を離れるときに、書き残していた手順。 */
export function unsavedView({ __TSR_key }: State): BookView | null {
    try {
        const kept = JSON.parse(window.sessionStorage.getItem(KEY) ?? "null");
        return kept && kept.at === __TSR_key ? restoreView(kept.view) : null;
    } catch {
        return null;
    }
}
