/**
 * 時間を数で決めるダイアログ（対局の設定の「指定」から開く）。
 *
 * 時間だけを聞く。持ち時間（分）と、使い切ったあとの決まり（秒読み／1 手ごとの加算）の秒数。
 * 人も AI も同じ形で決める。
 */

import { cn } from "@shogi/design-system";
import { t, tRich } from "@shogi/i18n";
import type { ReactElement } from "react";
import { useId, useRef, useState } from "react";
import { Button } from "../../button";
import { ChoiceGroup } from "../../choice-group";
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from "../../dialog";
import { formatTimeRule } from "../utils/timeSettings";
import { PLAY_OUTLINE_BUTTON, PLAY_PRIMARY_BUTTON } from "./playStyles";
import type { TimeChoice } from "./usePlaySetup";

/** 1 日。これより長い時間は対局の時計として意味がない。 */
const MAX_MINUTES = 1_440;
const MAX_SECONDS = 86_400;

const NUMBER_INPUT_CLASS =
    "h-10 w-20 rounded-md border border-border bg-background px-2 text-right text-base tabular-nums text-wafuu-sumi focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

type RuleMode = "byoyomi" | "increment";

const RULE_OPTIONS = [
    { id: "byoyomi", description: "match.timeDialog.byoyomiDescription" },
    { id: "increment", description: "match.timeDialog.incrementDescription" },
] as const;

/** このダイアログの入力（分と秒、秒読みか加算のどちらか一方）で、そのまま書き表せる時間か。 */
export function isDialogRepresentable(clock: {
    mainMs: number;
    byoyomiMs: number;
    incrementMs: number;
}): boolean {
    if (clock.mainMs % 60_000 !== 0) return false;
    if (clock.byoyomiMs > 0 && clock.incrementMs > 0) return false;
    if (clock.incrementMs > 0) return clock.incrementMs % 1000 === 0;
    return clock.byoyomiMs % 1000 === 0 && (clock.mainMs > 0 || clock.byoyomiMs > 0);
}

interface PlayTimeDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** "ai" は時間を決めずには指せないので、持ち時間も秒も 0 にはできない（人は無制限になる）。書き方も「1手○秒」にする */
    kind: "player" | "ai";
    title: string;
    mainMs: number;
    byoyomiMs: number;
    incrementMs: number;
    onApply: (choice: TimeChoice) => void;
}

export function PlayTimeDialog(props: PlayTimeDialogProps): ReactElement {
    return (
        <Dialog open={props.open} onOpenChange={props.onOpenChange}>
            <DialogContent className="w-[min(380px,calc(100%-24px))] [@media(max-height:600px)]:max-h-[calc(100dvh-24px)] landscape-phone:max-h-[calc(100dvh-16px)] landscape-phone:w-[min(680px,calc(100%-24px))] landscape-phone:gap-2 landscape-phone:p-4">
                <DialogHeader>
                    <DialogTitle>{props.title}</DialogTitle>
                </DialogHeader>
                {/* 中身は開くたびに作り直されるので、いまの値から始まる（前に打ちかけた値を残さない）。 */}
                <PlayTimeForm {...props} />
            </DialogContent>
        </Dialog>
    );
}

function PlayTimeForm({
    onOpenChange,
    kind,
    mainMs,
    byoyomiMs,
    incrementMs,
    onApply,
}: Omit<PlayTimeDialogProps, "open" | "title">): ReactElement {
    const [mode, setMode] = useState<RuleMode>(incrementMs > 0 ? "increment" : "byoyomi");
    const [minutesText, setMinutesText] = useState(String(Math.floor(mainMs / 60_000)));
    const [secondsText, setSecondsText] = useState(
        String(Math.floor((incrementMs > 0 ? incrementMs : byoyomiMs) / 1000)),
    );

    const parse = (text: string, max: number): number | null => {
        // 日本語入力のまま打った全角数字（「５」）も受け付ける。
        const trimmed = text.normalize("NFKC").trim();
        if (trimmed === "") return 0;
        if (!/^[0-9]+$/.test(trimmed)) return null;
        const value = Number(trimmed);
        if (!Number.isInteger(value) || value < 0 || value > max) return null;
        return value;
    };
    const minutes = parse(minutesText, MAX_MINUTES);
    const seconds = parse(secondsText, MAX_SECONDS);
    const isIncrement = mode === "increment";
    const minutesRef = useRef<HTMLInputElement>(null);
    const secondsRef = useRef<HTMLInputElement>(null);
    // 決められない時間のまま決めようとしたか。欄を直したら、また案内に戻す。
    const [refused, setRefused] = useState(false);
    const helpId = useId();
    // 数に読めないときだけを誤りとして知らせる。まだ足りない値は、次に入れるものの案内にとどめる。
    const invalid =
        minutes === null || seconds === null ? t("match.timeDialog.invalidIntegerMessage") : null;
    const clock =
        minutes === null || seconds === null
            ? null
            : {
                  mainMs: minutes * 60_000,
                  byoyomiMs: isIncrement ? 0 : seconds * 1000,
                  incrementMs: isIncrement ? seconds * 1000 : 0,
              };
    const isWrong =
        invalid !== null || (refused && kind === "ai" && minutes === 0 && seconds === 0);
    const isZero = minutes === 0 && seconds === 0;
    const missing = isZero && kind === "ai" ? t("match.timeDialog.secondsRequiredMessage") : null;
    // 入れた数で言い直す（決まりの名前だけでは、初めての人に伝わらない）。
    const help =
        invalid ??
        missing ??
        (minutes === null || seconds === null
            ? ""
            : isZero
              ? t("match.timeDialog.unlimitedSummary")
              : seconds === 0
                ? t("match.timeDialog.suddenDeathSummary", { minutes })
                : isIncrement
                  ? t("match.timeDialog.incrementSummary", { minutes, seconds })
                  : minutes === 0
                    ? t("match.timeDialog.perMoveSummary", { seconds })
                    : t("match.timeDialog.byoyomiSummary", { minutes, seconds }));

    const apply = () => {
        if (missing !== null || clock === null) {
            setRefused(true);
            const wrong = minutes === null ? minutesRef.current : secondsRef.current;
            wrong?.focus();
            wrong?.select();
            return;
        }
        onApply({
            id: "custom",
            label: formatTimeRule(clock, { perMove: kind === "ai" }),
            ...clock,
            enabled: !isZero,
        });
        onOpenChange(false);
    };

    return (
        <form
            // 箱の中の段を DialogBody にし、決める操作の段を、低い画面でも送らずに見せる。
            className="contents"
            onSubmit={(event) => {
                event.preventDefault();
                apply();
            }}
        >
            <DialogBody className="grid content-start gap-4 landscape-phone:grid-cols-2 landscape-phone:gap-x-6 landscape-phone:gap-y-2">
                <fieldset className="flex flex-col gap-1.5">
                    <legend className="sr-only">{t("match.timeDialog.expiryRuleLabel")}</legend>
                    <ChoiceGroup
                        options={RULE_OPTIONS.map((option) => ({
                            value: option.id,
                            label: (
                                <>
                                    <span className="text-sm font-semibold text-wafuu-sumi">
                                        {option.id === "byoyomi"
                                            ? t("match.timeDialog.byoyomiOption")
                                            : tRich("match.timeDialog.incrementOptionLabel", {
                                                  method: (chunks) => (
                                                      <span
                                                          key="method"
                                                          className="font-normal text-wafuu-sumi-light"
                                                      >
                                                          {chunks}
                                                      </span>
                                                  ),
                                              })}
                                    </span>
                                    <span className="text-xs font-normal text-wafuu-sumi-light [word-break:auto-phrase]">
                                        {t(option.description)}
                                    </span>
                                </>
                            ),
                        }))}
                        value={mode}
                        onChange={setMode}
                        size="card"
                        layout="stack"
                    />
                </fieldset>
                {/* 方式で変わる項目名は同じ升に重ね、長い方の幅を取っておく。方式を替えても入力欄が動かない。 */}
                <div className="flex flex-col gap-3 text-sm text-wafuu-sumi">
                    <div className="grid grid-cols-[max-content_auto_1fr] items-center gap-x-2 gap-y-3">
                        <label className="contents">
                            <span>{t("match.timeDialog.mainTimeLabel")}</span>
                            <input
                                ref={minutesRef}
                                type="text"
                                inputMode="numeric"
                                value={minutesText}
                                aria-invalid={minutes === null || undefined}
                                aria-describedby={helpId}
                                onChange={(event) => {
                                    setRefused(false);
                                    setMinutesText(event.target.value);
                                }}
                                className={NUMBER_INPUT_CLASS}
                            />
                            <span>{t("match.timeDialog.minuteUnit")}</span>
                        </label>
                        <label className="contents">
                            <span className="grid">
                                {RULE_OPTIONS.map((option) => (
                                    <span
                                        key={option.id}
                                        aria-hidden={option.id !== mode || undefined}
                                        className={cn(
                                            "col-start-1 row-start-1",
                                            option.id !== mode && "invisible",
                                        )}
                                    >
                                        {option.id === "increment"
                                            ? t("match.timeDialog.incrementSecondsLabel")
                                            : t("match.timeDialog.byoyomiSecondsLabel")}
                                    </span>
                                ))}
                            </span>
                            <input
                                ref={secondsRef}
                                type="text"
                                inputMode="numeric"
                                value={secondsText}
                                aria-invalid={seconds === null || (isWrong && isZero) || undefined}
                                aria-describedby={helpId}
                                onChange={(event) => {
                                    setRefused(false);
                                    setSecondsText(event.target.value);
                                }}
                                className={NUMBER_INPUT_CLASS}
                            />
                            <span>{t("match.timeDialog.secondUnit")}</span>
                        </label>
                    </div>
                    {/* 言語と方式で行数が違うので、一番長い 3 行分を取っておく。 */}
                    <p
                        id={helpId}
                        role={isWrong ? "alert" : undefined}
                        className={cn(
                            "min-h-[3.75rem] text-xs leading-5 [word-break:auto-phrase]",
                            isWrong ? "text-destructive" : "text-wafuu-sumi-light",
                        )}
                    >
                        {help}
                    </p>
                </div>
            </DialogBody>
            <div className="flex gap-2 pt-4 landscape-phone:pt-0">
                <Button
                    type="button"
                    variant="outline"
                    className={cn("flex-1", PLAY_OUTLINE_BUTTON)}
                    onClick={() => onOpenChange(false)}
                >
                    {t("common.dismissButton")}
                </Button>
                <Button
                    type="submit"
                    aria-describedby={helpId}
                    className={cn("h-10 flex-1 font-semibold", PLAY_PRIMARY_BUTTON)}
                >
                    {t("match.timeDialog.confirmButton")}
                </Button>
            </div>
        </form>
    );
}
