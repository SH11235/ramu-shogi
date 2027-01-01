import type { Player } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { useRef, useState } from "react";
import {
    formatTimeRule,
    isIncrementOnly,
    isSameClock,
    isZeroClock,
    timeRuleInPlay,
} from "../utils/timeSettings";
import type { ClockSettings } from "./useClockManager";

type Clock = ClockSettings[Player];

/** 持ち時間は、分と秒の 2 つの欄（`minutes`・`seconds`）か、秒だけの 1 つの欄（`mainSeconds`）で打つ。 */
export type ClockField = "minutes" | "seconds" | "mainSeconds" | "byoyomi" | "increment";
type ClockTexts = Partial<Record<ClockField, string>>;

const MAX_SECONDS = 86_400;

const CLOCK_FIELD_MAX: Record<ClockField, number> = {
    minutes: MAX_SECONDS / 60,
    seconds: 59,
    mainSeconds: MAX_SECONDS,
    byoyomi: MAX_SECONDS,
    increment: MAX_SECONDS,
};

const readField: Record<ClockField, (clock: Clock) => number> = {
    minutes: (clock) => Math.floor(clock.mainMs / 60_000),
    seconds: (clock) => Math.floor(clock.mainMs / 1000) % 60,
    mainSeconds: (clock) => Math.floor(clock.mainMs / 1000),
    byoyomi: (clock) => Math.floor(clock.byoyomiMs / 1000),
    increment: (clock) => Math.floor(clock.incrementMs / 1000),
};

/** 打った文字を 0 以上の整数にする。日本語入力のまま打った全角数字も受ける。空や数でない文字は打ちかけとして null。 */
export function parseClockText(text: string): number | null {
    const digits = text.normalize("NFKC").trim();
    return /^[0-9]+$/.test(digits) ? Number(digits) : null;
}

/** 欄に残す文字。上限を超えた数は上限にする。 */
export function clampClockText(field: ClockField, text: string): string {
    const max = CLOCK_FIELD_MAX[field];
    return (parseClockText(text) ?? 0) > max ? String(max) : text;
}

/** 打った文字を時計にする。数でない欄があれば "invalid"、AI の時間が全部 0 なら "zero"（AI は時間が無いと指せない）。 */
export function parseClockTexts(
    texts: ClockTexts,
    base: Clock,
    isAi: boolean,
): Clock | "invalid" | "zero" {
    const numbers = Object.fromEntries(
        Object.entries(texts).map(([field, text]) => [field, parseClockText(text) ?? Number.NaN]),
    ) as Partial<Record<ClockField, number>>;
    if (Object.values(numbers).some(Number.isNaN)) return "invalid";
    const mainSeconds = numbers.mainSeconds ?? (numbers.minutes ?? 0) * 60 + (numbers.seconds ?? 0);
    const clock: Clock = {
        ...base,
        enabled: true,
        mainMs: Math.min(mainSeconds, MAX_SECONDS) * 1000,
        byoyomiMs: (numbers.byoyomi ?? 0) * 1000,
        incrementMs: numbers.increment === undefined ? base.incrementMs : numbers.increment * 1000,
    };
    return isAi && isZeroClock(clock) ? "zero" : clock;
}

/**
 * 時計を数で打つ欄の組。打っている途中の文字は手元に持ち、対局に使える時間になったときだけ `onChange` で渡す。
 * 指せない値のまま欄の組を離れたら、いまの時間に戻す（欄どうしを移る間は残す）。
 */
export function useClockDraft({
    fields,
    clock,
    isAi,
    disabled,
    onChange,
}: {
    fields: readonly ClockField[];
    clock: Clock;
    isAi: boolean;
    disabled: boolean;
    onChange: (clock: Clock) => void;
}) {
    const groupRef = useRef<HTMLDivElement>(null);
    const [draft, setDraft] = useState<{ texts: ClockTexts; base: Clock } | null>(null);
    // 別の欄から時計が変わったら、古い下書きを捨てる。
    const stale = draft !== null && (disabled || !isSameClock(draft.base, clock));
    if (stale) setDraft(null);
    const rule = timeRuleInPlay(clock, { isAi });
    const texts: ClockTexts =
        draft && !stale
            ? draft.texts
            : Object.fromEntries(fields.map((field) => [field, String(readField[field](rule))]));
    const parsed = parseClockTexts(texts, clock, isAi);
    const problem = !disabled && typeof parsed === "string" ? parsed : null;

    const edit = (field: ClockField, raw: string) => {
        const value = parseClockText(raw) ?? 0;
        const next = { ...texts, [field]: clampClockText(field, raw) };
        // 秒読みと加算はどちらか一方の決まり。片方に秒を入れたら、もう片方は 0 にする。
        if (value > 0 && field === "byoyomi" && next.increment) next.increment = "0";
        if (value > 0 && field === "increment" && next.byoyomi) next.byoyomi = "0";
        const nextClock = parseClockTexts(next, clock, isAi);
        const usable = typeof nextClock === "string" ? null : nextClock;
        setDraft({ texts: next, base: usable ?? clock });
        if (usable) onChange(usable);
    };

    /** 欄の下に出す案内。使えない値の間は、いま始めるとどの時間になるかを書く。 */
    const hint = (() => {
        if (disabled) return null;
        if (problem !== null) {
            const time = rule.enabled
                ? formatTimeRule(rule, { perMove: isAi })
                : t("match.setup.unlimitedOption");
            return problem === "zero"
                ? t("match.advancedSettings.zeroTimeDraftHelp", { time })
                : t("match.advancedSettings.invalidTimeDraftHelp", { time });
        }
        if (isIncrementOnly(clock)) {
            return t("match.advancedSettings.incrementOnlyHelp", {
                seconds: Math.round(clock.incrementMs / 1000),
            });
        }
        return rule.enabled ? null : t("match.advancedSettings.zeroTimeHelp");
    })();

    return {
        /** 欄の組を包む要素に付ける。組の外へ出たかを見るのに使う。 */
        groupRef,
        hint,
        invalid: problem !== null,
        fieldProps: (field: ClockField) => ({
            type: "number",
            inputMode: "numeric" as const,
            min: 0,
            max: CLOCK_FIELD_MAX[field],
            value: texts[field] ?? "",
            disabled,
            "aria-invalid": problem !== null || undefined,
            onChange: (event: { target: { value: string } }) => edit(field, event.target.value),
            onBlur: (event: { relatedTarget: Element | null }) => {
                if (!groupRef.current?.contains(event.relatedTarget)) setDraft(null);
            },
        }),
    };
}
