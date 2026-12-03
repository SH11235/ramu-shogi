/**
 * 観戦の持ち時間とイベント名の書き方。
 *
 * 一覧のカード・進行中の一覧・単局の対局情報・観戦のスコアボードで同じ書き方にするため、ここ 1 か所で整形する。
 */

import type { RshogiTimeControl } from "@shogi/match-client";
import { resolveRshogiVenue } from "./rshogi-csa-venue";

const formatSeconds = (seconds: number): string =>
    Number.isInteger(seconds) ? String(seconds) : String(Number.parseFloat(seconds.toFixed(3)));

const formatMainTime = (seconds: number): string => {
    const minutes = Math.floor(seconds / 60);
    const rest = seconds % 60;
    if (minutes === 0) return `${formatSeconds(rest)}秒`;
    if (rest === 0) return `${minutes}分`;
    return `${minutes}分${formatSeconds(rest)}秒`;
};

/** `byoyomiSeconds` は ms からの丸め値なので、秒未満の秒読みを出すため ms があればそちらを使う。 */
const byoyomiSecondsOf = (timeControl: RshogiTimeControl): number =>
    timeControl.byoyomiMilliseconds !== undefined && timeControl.byoyomiMilliseconds > 0
        ? timeControl.byoyomiMilliseconds / 1000
        : timeControl.byoyomiSeconds;

/**
 * 持ち時間を「5分 + 1手10秒加算」「10分 + 秒読み30秒」「5分 (切れ負け)」の形にする。
 * 持ち時間が 0 で秒読み・加算だけの対局は「1手30秒」「1手10秒加算」とする。
 * ストップウォッチ方式は秒読みの数え方が違うので、末尾に方式を添えて区別する。
 */
export function formatRshogiTimeControl(timeControl: RshogiTimeControl): string {
    const text = formatClockAmounts(timeControl);
    return timeControl.kind === "stopwatch" ? `${text}（ストップウォッチ）` : text;
}

function formatClockAmounts(timeControl: RshogiTimeControl): string {
    const increment = timeControl.incrementSeconds ?? 0;
    const byoyomi = byoyomiSecondsOf(timeControl);
    const isFischer = timeControl.kind === "fischer" || (increment > 0 && byoyomi <= 0);
    if (timeControl.mainSeconds <= 0) {
        if (isFischer) return `1手${formatSeconds(increment)}秒加算`;
        if (byoyomi > 0) return `1手${formatSeconds(byoyomi)}秒`;
    }
    const main = formatMainTime(timeControl.mainSeconds);
    if (isFischer) return `${main} + 1手${formatSeconds(increment)}秒加算`;
    if (byoyomi > 0) return `${main} + 秒読み${formatSeconds(byoyomi)}秒`;
    return `${main} (切れ負け)`;
}

/** Floodgate のイベント名。`floodgate-300-10F` は持ち時間 300 秒・1 手 10 秒加算、末尾に F が無ければ秒読み。 */
const FLOODGATE_EVENT = /^floodgate-(\d+)-(\d+)(F?)$/;

/**
 * 対局場所 (Floodgate) と持ち時間の表示が、Floodgate のイベント名の中身を両方とも伝えているか。
 * 伝えているときだけ、イベント名を重ねて出さなくてよい。
 */
export function rshogiEventRepeatsVenueAndClock(
    event: string,
    source: string | undefined,
    timeControl: RshogiTimeControl | undefined,
): boolean {
    if (!timeControl || resolveRshogiVenue(source)?.kind !== "floodgate") return false;
    const label = formatRshogiEventLabel(event);
    return label !== event && label === `Floodgate ${formatRshogiTimeControl(timeControl)}`;
}

/**
 * イベント名を画面に出す言葉にする。Floodgate の内部の名前は持ち時間に直し、
 * それ以外 (大会名など) はそのまま返す。イベントのメタデータで正式名称が引けるときはそちらを優先すること。
 */
export function formatRshogiEventLabel(event: string): string {
    const match = FLOODGATE_EVENT.exec(event);
    if (!match) return event;
    const mainSeconds = Number(match[1]);
    const extra = Number(match[2]);
    const fischer = match[3] === "F";
    return `Floodgate ${formatRshogiTimeControl({
        kind: fischer ? "fischer" : "countdown",
        mainSeconds,
        byoyomiSeconds: fischer ? 0 : extra,
        incrementSeconds: fischer ? extra : 0,
    })}`;
}
