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
import { clampClockText, parseClockText, parseClockTexts } from "../hooks/useClockDraft";
import { formatTimeRule, isZeroClock, losesOnTime } from "../utils/timeSettings";
import { PLAY_NUMBER_DIALOG, PLAY_OUTLINE_BUTTON, PLAY_PRIMARY_BUTTON } from "./playStyles";
import type { TimeChoice } from "./usePlaySetup";

const NO_TIME = { mainMs: 0, byoyomiMs: 0, incrementMs: 0, enabled: true };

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
    /** いま設定してある時間（決めずに閉じたときに使う時間）の書き方 */
    currentText: string;
    onApply: (choice: TimeChoice) => void;
}

export function PlayTimeDialog(props: PlayTimeDialogProps): ReactElement {
    return (
        <Dialog open={props.open} onOpenChange={props.onOpenChange}>
            <DialogContent
                className={cn(PLAY_NUMBER_DIALOG, "landscape-phone:w-[min(680px,calc(100%-24px))]")}
            >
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
    currentText,
    onApply,
}: Omit<PlayTimeDialogProps, "open" | "title">): ReactElement {
    const [mode, setMode] = useState<RuleMode>(incrementMs > 0 ? "increment" : "byoyomi");
    const [minutesText, setMinutesText] = useState(String(Math.floor(mainMs / 60_000)));
    const [secondsText, setSecondsText] = useState(
        String(Math.floor((incrementMs > 0 ? incrementMs : byoyomiMs) / 1000)),
    );

    const minutesRef = useRef<HTMLInputElement>(null);
    const secondsRef = useRef<HTMLInputElement>(null);
    const helpId = useId();
    const isAi = kind === "ai";
    const parsed = parseClockTexts({ minutes: minutesText, [mode]: secondsText }, NO_TIME, isAi);
    // 入れた数で言い直す（決まりの名前だけでは、初めての人に伝わらない）。使えない値の間は、決めずに閉じると
    // どの時間で始まるかを書く。
    const summarize = (clock: typeof NO_TIME): string => {
        const minutes = clock.mainMs / 60_000;
        const seconds = (clock.byoyomiMs + clock.incrementMs) / 1000;
        if (isZeroClock(clock)) return t("match.timeDialog.unlimitedSummary");
        if (seconds === 0) return t("match.timeDialog.suddenDeathSummary", { minutes });
        if (clock.incrementMs > 0)
            return losesOnTime(clock, { isAi })
                ? t("match.timeDialog.incrementSummary", { minutes, seconds })
                : t("match.timeDialog.aiIncrementOnlySummary", { seconds });
        return minutes === 0
            ? t("match.timeDialog.perMoveSummary", { seconds })
            : t("match.timeDialog.byoyomiSummary", { minutes, seconds });
    };
    const isWrong = typeof parsed === "string";
    const help =
        parsed === "invalid"
            ? t("match.timeDialog.invalidDraftHelp", { time: currentText })
            : parsed === "zero"
              ? t("match.timeDialog.zeroDraftHelp", { time: currentText })
              : summarize(parsed);
    const isMinutesWrong = parseClockText(minutesText) === null;
    const isSecondsWrong = parsed === "zero" || parseClockText(secondsText) === null;

    const apply = () => {
        if (typeof parsed === "string") {
            const wrong = isMinutesWrong ? minutesRef.current : secondsRef.current;
            wrong?.focus();
            wrong?.select();
            return;
        }
        onApply({
            id: "custom",
            label: formatTimeRule(parsed, { perMove: isAi }),
            ...parsed,
            enabled: !isZeroClock(parsed),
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
                                aria-invalid={isMinutesWrong || undefined}
                                aria-describedby={helpId}
                                onChange={(event) =>
                                    setMinutesText(clampClockText("minutes", event.target.value))
                                }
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
                                aria-invalid={isSecondsWrong || undefined}
                                aria-describedby={helpId}
                                onChange={(event) =>
                                    setSecondsText(clampClockText(mode, event.target.value))
                                }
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
