/**
 * 時計設定のユーティリティ関数
 */

import type { Player } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import type { ClockSettings } from "../hooks/useClockManager";

/**
 * 旧バージョンの「秒」保存値をmsに復元するためのしきい値
 * 1000未満の値は秒として扱い、1000倍する
 */
const LEGACY_TIME_THRESHOLD_MS = 1000;

/**
 * 時間値を正規化（ミリ秒単位）
 *
 * @param value - 正規化する値
 * @param fallback - 無効な値の場合のフォールバック値
 * @returns 正規化された時間値（ミリ秒）
 */
function normalizeTimeValueMs(value: number, fallback: number): number {
    if (!Number.isFinite(value)) return fallback;
    if (value < 0) return fallback;
    // 旧バージョン互換: 1000未満は秒として扱う
    if (value > 0 && value < LEGACY_TIME_THRESHOLD_MS) {
        return value * 1000;
    }
    return Math.trunc(value);
}

/**
 * 時計設定を正規化
 *
 * 旧バージョンで「秒」として保存された値をミリ秒に変換し、
 * 無効な値をデフォルト値で補完する
 *
 * @param settings - 正規化する設定
 * @param defaults - デフォルト値
 * @returns 正規化された時計設定
 */
export function normalizeTimeSettings(
    settings: ClockSettings,
    defaults: ClockSettings,
): ClockSettings {
    const normalizeSide = (side: Player): ClockSettings[Player] => {
        const value = settings[side];
        const fallback = defaults[side];
        return {
            mainMs: normalizeTimeValueMs(value.mainMs, fallback.mainMs),
            byoyomiMs: normalizeTimeValueMs(value.byoyomiMs, fallback.byoyomiMs),
            // 加算は最初から ms で保存するので、秒で保存した古い値の読み替えはしない。
            // 項目が無い保存値（加算を持つ前の設定）は加算なしとして読む。
            incrementMs:
                Number.isFinite(value.incrementMs) && value.incrementMs >= 0
                    ? Math.trunc(value.incrementMs)
                    : 0,
            enabled: value.enabled ?? fallback.enabled,
        };
    };
    return { sente: normalizeSide("sente"), gote: normalizeSide("gote") };
}

/**
 * 2つの時計設定が同一かどうかを比較
 *
 * @param a - 比較対象1
 * @param b - 比較対象2
 * @returns 同一の場合 true
 */
export function isSameTimeSettings(a: ClockSettings, b: ClockSettings): boolean {
    return isSameClock(a.sente, b.sente) && isSameClock(a.gote, b.gote);
}

export function isSameClock(a: ClockSettings[Player], b: ClockSettings[Player]): boolean {
    return (
        a.enabled === b.enabled &&
        a.mainMs === b.mainMs &&
        a.byoyomiMs === b.byoyomiMs &&
        a.incrementMs === b.incrementMs
    );
}

/**
 * 始めた直後に時間切れになる時計か。加算は指した後に足すので、加算だけでは 1 手目が指せない。
 * 時間を決めていなければ null。
 */
export function clockProblem(clock: ClockSettings[Player]): "incrementOnly" | "zero" | null {
    if (!clock.enabled || clock.mainMs > 0 || clock.byoyomiMs > 0) return null;
    return clock.incrementMs > 0 ? "incrementOnly" : "zero";
}

/**
 * 時間の決まりを言葉にする。「+」は加算（フィッシャー）だけに使い、秒読みは「秒読み」と書く
 * （「10分+30秒」は将棋では秒読み、チェスでは加算と読まれて紛らわしい）。
 * - 秒読み: 「10分 秒読み30秒」、持ち時間なしは「秒読み30秒」（`perMove` なら「1手30秒」。AI の考慮時間）
 * - 加算: 「5分 +10秒」
 * - どちらも無い: 「10分 切れ負け」
 * 時間を決めていない（無制限）ときの書き方は呼び出し側が決める。
 */
export function formatTimeRule(
    clock: Pick<ClockSettings[Player], "mainMs" | "byoyomiMs" | "incrementMs">,
    options?: { perMove?: boolean },
): string {
    const mainSeconds = Math.round(clock.mainMs / 1000);
    const minutes = Math.floor(mainSeconds / 60);
    const rest = mainSeconds % 60;
    const hasMain = mainSeconds > 0 ? "yes" : "no";
    const increment = Math.round(clock.incrementMs / 1000);
    const byoyomi = Math.round(clock.byoyomiMs / 1000);
    if (increment > 0 && byoyomi > 0)
        return t("match.clockRule.incrementAndByoyomi", {
            minutes,
            rest,
            hasMain,
            increment,
            byoyomi,
        });
    if (increment > 0) return t("match.clockRule.increment", { minutes, rest, hasMain, increment });
    if (byoyomi > 0 && hasMain === "no" && options?.perMove)
        return t("match.clockRule.perMove", { byoyomi });
    if (byoyomi > 0) return t("match.clockRule.byoyomi", { minutes, rest, hasMain, byoyomi });
    if (hasMain === "yes") return t("match.clockRule.suddenDeath", { minutes, rest });
    return "";
}
