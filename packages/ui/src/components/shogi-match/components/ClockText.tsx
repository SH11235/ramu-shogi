import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { COUNTDOWN_SECONDS } from "../hooks/useCountdownSound";
import { formatTime } from "../utils/timeFormat";

/** 時計に出す秒。切り上げに揃える（0 秒の表示と時間切れが同時になるように）。 */
export const clockSeconds = (ms: number): number => Math.max(0, Math.ceil(ms / 1000));

/**
 * 残り時間を言葉にする（「残り 09:32」「残り 18秒」）。1 分を切ったら秒で出す
 * （秒読みに入ったときと書き方を揃える）。
 */
export function describeRemaining(mainMs: number, byoyomiMs: number): string {
    const main = clockSeconds(mainMs);
    if (main >= 60) return t("match.playerBar.remainingTime", { time: formatTime(main * 1000) });
    if (main > 0) return t("match.playerBar.remainingSeconds", { seconds: main });
    return t("match.playerBar.remainingSeconds", { seconds: clockSeconds(byoyomiMs) });
}

/** 残りが少なく、時計を目立たせる時間か。手番かどうかは呼び出し側で見る。 */
export function isClockUrgent(mainMs: number, byoyomiMs: number): boolean {
    return mainMs + byoyomiMs <= COUNTDOWN_SECONDS * 1000;
}

/**
 * 時計の文言。`urgent` では朱地に白で出す。地は文字の外へはみ出させ、右端と行の高さは変えない。
 *
 * `reserveText` に、その対局でいちばん長くなる文を渡すと、その幅を先に取り、秒が減っても隣が動かない。
 */
export function ClockText({
    text,
    urgent,
    reserveText,
}: {
    text: string;
    urgent: boolean;
    reserveText?: string;
}): ReactElement {
    const clock = (
        <span
            className={cn(
                urgent &&
                    "relative isolate inline-block text-base font-bold leading-5 text-wafuu-shu-fg before:absolute before:-inset-x-1.5 before:-inset-y-0.5 before:-z-10 before:rounded-md before:bg-wafuu-shu before:content-['']",
            )}
        >
            {text}
        </span>
    );
    if (reserveText === undefined) return clock;
    return (
        <span className="inline-grid justify-items-end whitespace-nowrap [&>*]:col-start-1 [&>*]:row-start-1">
            <span aria-hidden className="invisible">
                {reserveText}
            </span>
            {clock}
        </span>
    );
}
