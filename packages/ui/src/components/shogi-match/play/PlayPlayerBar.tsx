/**
 * 対局者の帯（盤の上 = 相手、盤の下 = 自分）。誰が・どのくらいの時間で指しているかを言葉で出す。
 *
 * 時計は「∞」「00:00+00:10」のような記号にせず、「時間無制限」「1手10秒」「5分 +10秒」「残り 9:32」と書く。
 * 手番の側を強調する。
 */

import type { Player } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { SKILL_LEVEL_MAX } from "@shogi/engine-client";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { ClockText, clockSeconds, describeRemaining, isClockUrgent } from "../components/ClockText";
import { PlayerIcon } from "../components/PlayerIcon";
import { useMatchSettings } from "../contexts/MatchSettingsContext";
import { useMatchState } from "../contexts/MatchStateContext";
import { useShogiMatchConfig } from "../ShogiMatchContext";
import { remainingPassRights } from "../utils/passRightsSettings";
import { formatSearchLimit } from "../utils/searchLimits";
import { formatTimeRule, startingClock, timeRuleInPlay } from "../utils/timeSettings";
import { PlayBarReading } from "./PlayEngineReading";

/** 対局者の時間の文言と、残りが少ない（人の手番で 10 秒以下）かどうか。 */
function usePlayerTime(owner: Player): { text: string; urgent: boolean } {
    const text = usePlayerTimeTextOnly(owner);
    const { play } = useShogiMatchConfig();
    const { timeSettings } = useMatchSettings();
    const { sides, clocks, position } = useMatchState();
    const rule = timeRuleInPlay(timeSettings[owner], { isAi: sides[owner].role === "engine" });
    const clock = clocks[owner];
    const urgent =
        play?.phase === "playing" &&
        !play.preparingRematch &&
        sides[owner].role === "human" &&
        rule.enabled &&
        position.turn === owner &&
        isClockUrgent(clock.mainMs, clock.byoyomiMs);
    return { text, urgent };
}

/** 対局者の時間を言葉にする（「時間無制限」「1手10秒」「残り 09:32」「残り 7秒」）。 */
function usePlayerTimeTextOnly(owner: Player): string {
    const { play } = useShogiMatchConfig();
    const { timeSettings, engineSearchLimits } = useMatchSettings();
    const { sides, clocks } = useMatchState();
    const phase = play?.phase ?? "setup";
    const isAI = sides[owner].role === "engine";
    const rule = timeRuleInPlay(timeSettings[owner], { isAi: isAI });
    const clock = clocks[owner];
    const fixedSearch = isAI ? formatSearchLimit(engineSearchLimits[owner]) : null;
    if (fixedSearch) return fixedSearch;
    if (!rule.enabled) return t("match.matchConditions.unlimitedTimeLabel");
    if ((phase !== "playing" && phase !== "paused") || play?.preparingRematch) {
        // 対局の前後は、残り時間でなく決まり（持ち時間・秒読み）を出す。
        return describeTimeRule(rule, { perMove: isAI });
    }
    // AI の 1 手の考慮時間は、設定と同じ言い方で出す（刻々と減る秒は見せない）。
    if (isAI && startingClock(rule, { isAi: true }).mainMs === 0)
        return t("match.playerBar.perMoveTime", { seconds: clockSeconds(rule.byoyomiMs) });
    return describeRemaining(clock.mainMs, clock.byoyomiMs);
}

/**
 * 時間の決まりを言葉にする（「10分 秒読み30秒」「5分 +10秒」「1手10秒」）。秒は切り上げに揃える。
 * `perMove` は AI の考慮時間の書き方（持ち時間なしの秒読みを「1手◯秒」と書く）。
 */
export function describeTimeRule(
    clock: { mainMs: number; byoyomiMs: number; incrementMs: number },
    options?: { perMove?: boolean },
): string {
    const ceilSeconds = (ms: number) => clockSeconds(ms) * 1000;
    return formatTimeRule(
        {
            mainMs: ceilSeconds(clock.mainMs),
            byoyomiMs: ceilSeconds(clock.byoyomiMs),
            incrementMs: ceilSeconds(clock.incrementMs),
        },
        options,
    );
}

/** パス権（変則ルール）の残りの文言。対局が始まる前は、設定した初めの回数を出す。無効なら null。 */
function usePassRightsText(owner: Player): { full: string; short: string } | null {
    const { passRightsSettings } = useMatchSettings();
    const { position } = useMatchState();
    if (!passRightsSettings.enabled) return null;
    const remaining = remainingPassRights(position, passRightsSettings)[owner];
    return {
        full: t("match.playerBar.passRightsLabel", { remaining }),
        short: t("match.playerBar.passRightsShortLabel", { remaining }),
    };
}

/** 「もう一局」の準備中と知らせる側。相手（人と AI の対局なら、盤の向きによらず AI）。準備中でなければ null。 */
function usePreparingOwner(): Player | null {
    const { play } = useShogiMatchConfig();
    const { getHandInfo, sides } = useMatchState();
    if (!play?.preparingRematch) return null;
    const engines = (["sente", "gote"] as const).filter((side) => sides[side].role === "engine");
    return engines.length === 1 ? engines[0] : getHandInfo("top").owner;
}

function PreparingStatus(): ReactElement {
    return (
        <span
            role="status"
            className="shrink-0 whitespace-nowrap text-xs font-normal text-wafuu-sumi-light"
        >
            {t("match.playerBar.preparingStatus")}
        </span>
    );
}

interface PlayPlayerBarProps {
    /** 盤の上か下か（盤の向きに合わせて、どちらの対局者かが決まる） */
    position: "top" | "bottom";
    /** CPU のアイコンをクリックで拡大できるようにするか */
    enableIconZoom?: boolean;
    className?: string;
}

export function PlayPlayerBar({
    position,
    enableIconZoom = false,
    className,
}: PlayPlayerBarProps): ReactElement {
    const { play } = useShogiMatchConfig();
    const { engineOptions } = useMatchSettings();
    const {
        getHandInfo,
        sides,
        isMatchRunning,
        position: board,
        displaySettings,
    } = useMatchState();
    const owner = getHandInfo(position).owner;
    const setting = sides[owner];
    const isAI = setting.role === "engine";
    const phase = play?.phase ?? "setup";
    const { text: timeText, urgent } = usePlayerTime(owner);
    const passText = usePassRightsText(owner);

    const engine = engineOptions?.find((option) => option.id === setting.engineId);
    const levelText =
        isAI && engine?.kind !== "external"
            ? t("match.playerBar.skillLevelLabel", {
                  level: setting.skillLevel?.skillLevel ?? SKILL_LEVEL_MAX,
              })
            : null;

    // 人 対 人では、どちらも「あなた」になってしまうので、先手・後手で呼ぶ。
    const bothHumans = sides.sente.role === "human" && sides.gote.role === "human";
    const isTurn = phase === "playing" && isMatchRunning && board.turn === owner;
    const sideLabel = owner === "sente" ? t("common.senteLabel") : t("common.goteLabel");
    const preparing = usePreparingOwner() === owner;
    const showReading =
        isAI &&
        !play?.preparingRematch &&
        displaySettings.showEngineReading &&
        (phase === "playing" || phase === "paused" || phase === "finished");

    return (
        <div
            className={cn(
                "@container/player-bar flex min-h-9 w-full items-center gap-2 rounded-md px-2 py-1 transition-colors landscape-phone:max-[720px]:gap-1 landscape-phone:max-[720px]:px-1",
                isTurn ? "bg-wafuu-kin/20 ring-1 ring-wafuu-kin/60" : "bg-transparent",
                className,
            )}
        >
            <PlayerIcon side={owner} isAI={isAI} size="bar" enableZoom={enableIconZoom} />
            <span className="min-w-0 truncate text-sm font-semibold text-wafuu-sumi">
                {bothHumans ? sideLabel : (play?.playerNames[owner] ?? sideLabel)}
            </span>
            {preparing ? (
                <PreparingStatus />
            ) : (
                !bothHumans && (
                    // 盤の横の操作で帯が狭くなるので、画面全体でなく帯の幅で先後と強さを省く。
                    // パス権も書く対局では、名前と時間に幅を残す。
                    <span
                        className={cn(
                            "hidden shrink-0 text-xs text-wafuu-sumi-light",
                            passText
                                ? "@[28rem]/player-bar:inline"
                                : showReading
                                  ? "@[22rem]/player-bar:inline"
                                  : "@[17.5rem]/player-bar:inline",
                        )}
                    >
                        {sideLabel}
                        {levelText ? ` ・ ${levelText}` : ""}
                    </span>
                )
            )}
            {showReading && (
                // パス権も書く対局では、幅が足りないときは読みを省いて名前を残す。
                <span
                    className={cn(
                        "ml-auto flex shrink-0",
                        passText &&
                            "@max-[16rem]/player-bar:hidden @max-[20rem]/player-bar:[&:lang(en)]:hidden",
                    )}
                >
                    <PlayBarReading owner={owner} fitPlayerBar />
                </span>
            )}
            <span
                hidden={Boolean(play?.studyPosition)}
                className={cn(
                    "shrink-0 whitespace-nowrap text-sm tabular-nums",
                    passText && "@max-[12rem]/player-bar:tracking-tight",
                    !showReading && "ml-auto",
                    showReading &&
                        passText &&
                        "@max-[16rem]/player-bar:ml-auto @max-[20rem]/player-bar:[&:lang(en)]:ml-auto",
                    isTurn ? "font-semibold text-wafuu-sumi" : "text-wafuu-sumi-light",
                )}
            >
                {passText && (
                    <>
                        <span className="sr-only">{passText.full} ・ </span>
                        <span aria-hidden className="hidden @[24rem]/player-bar:inline">
                            {passText.full} ・{" "}
                        </span>
                        <span aria-hidden className="@[24rem]/player-bar:hidden">
                            {passText.short} ・{" "}
                        </span>
                    </>
                )}
                <ClockText text={timeText} urgent={urgent} />
            </span>
        </div>
    );
}

/** 盤の下の側について、対局者・時間・パス権・AI の読みのうち出すもの。 */
function useMyStatusParts() {
    const { timeSettings, engineSearchLimits } = useMatchSettings();
    const { getHandInfo, sides, displaySettings } = useMatchState();
    const owner = getHandInfo("bottom").owner;
    const passRights = usePassRightsText(owner);
    const isAI = sides[owner].role === "engine";
    const isVsAi = (sides.sente.role === "human") !== (sides.gote.role === "human");
    const clock = startingClock(timeSettings[owner], { isAi: isAI });
    // 自分 対 AI で盤を反転し、AI が盤の下に来た。考慮時間の決まりは省き、減っていく時間だけを出す。
    const flippedAi = isAI && isVsAi;
    const hasMainTime =
        clock.enabled && clock.mainMs > 0 && !formatSearchLimit(engineSearchLimits[owner]);
    return {
        owner,
        flippedAi,
        // 自分 対 AI で盤の下が自分のときは、時間だけで誰のものか分かる。
        showPlayer: !isVsAi || isAI,
        // 人の残りの回数は「パス」のボタンに出す。
        passText: isAI ? (passRights?.short ?? null) : null,
        showTime: flippedAi ? hasMainTime : clock.enabled,
        // AI 同士では、どちらの番かの文が切れないよう、スマホの幅では時間と読みの片方だけにする。
        watchedAiTime:
            isAI && !isVsAi ? (hasMainTime ? ("main" as const) : ("perMove" as const)) : null,
        showReading: isAI && displaySettings.showEngineReading && !(flippedAi && hasMainTime),
        preparing: usePreparingOwner() === owner,
    };
}

/** 盤の下の側について、`PlayMyStatus` が何かを出すか。 */
export function useHasMyStatus(): boolean {
    return hasMyStatus(useMyStatusParts());
}

function hasMyStatus({
    showPlayer,
    showTime,
    passText,
    showReading,
    preparing,
}: ReturnType<typeof useMyStatusParts>): boolean {
    return showPlayer || showTime || Boolean(passText) || showReading || preparing;
}

/**
 * 自分（盤の下の側）の時間を出す（スマホの操作の帯に置く。盤の下に自分の側の帯を出せない背の低い画面で使う）。
 * 盤の下が「あなた」とは限らない対局では、対局者のアイコンと名前も添える。盤の下が AI なら、その AI の
 * パス権の残りと読みも添える。どれも無ければ何も出さない。
 */
export function PlayMyStatus({
    iconOnly = false,
    className,
}: {
    /** 反転して下に来た AI の名前と読みを省き、アイコンだけにする（行の左側のヒントの手に幅を譲る） */
    iconOnly?: boolean;
    className?: string;
}): ReactElement | null {
    const { play } = useShogiMatchConfig();
    const { sides } = useMatchState();
    const parts = useMyStatusParts();
    const { owner, showPlayer, flippedAi, showTime, watchedAiTime, preparing } = parts;
    const reduced = iconOnly && flippedAi;
    const passText = reduced ? null : parts.passText;
    const showReading = parts.showReading && !reduced;
    const { text: timeText, urgent } = usePlayerTime(owner);
    if (!hasMyStatus(parts)) return null;
    const sideLabel = owner === "sente" ? t("common.senteLabel") : t("common.goteLabel");
    const bothHumans = sides.sente.role === "human" && sides.gote.role === "human";
    const name = bothHumans ? sideLabel : (play?.playerNames[owner] ?? sideLabel);
    return (
        <span
            className={cn(
                "flex min-w-0 shrink-0 items-center gap-1.5 whitespace-nowrap text-sm font-semibold tabular-nums",
                "text-wafuu-sumi",
                // 名前も出すので、隣の手番の文に幅を残す。
                flippedAi && "max-[374px]:gap-1",
                className,
            )}
        >
            {showPlayer && (
                <>
                    <span className={cn("contents", watchedAiTime && "max-[359px]:hidden")}>
                        <PlayerIcon side={owner} isAI={sides[owner].role === "engine"} size="md" />
                    </span>
                    {/* 幅の狭い端末では名前を省き、手番の行（ヒントの指し手など）の幅を残す。 */}
                    <span
                        className={cn(
                            "min-w-0 max-w-24 truncate",
                            reduced ? "sr-only" : !flippedAi && "max-[399px]:hidden",
                        )}
                    >
                        {name}
                    </span>
                    {(passText || showTime) && (
                        <span
                            aria-hidden
                            className={cn(
                                reduced
                                    ? "hidden"
                                    : !flippedAi &&
                                          (watchedAiTime === "perMove"
                                              ? "max-[479px]:hidden"
                                              : "max-[399px]:hidden"),
                            )}
                        >
                            ・
                        </span>
                    )}
                </>
            )}
            {preparing && <PreparingStatus />}
            {passText}
            {passText && showTime ? " ・ " : ""}
            {showTime && (
                <span className={cn(watchedAiTime === "perMove" && "max-[479px]:hidden")}>
                    <ClockText text={timeText} urgent={urgent} />
                </span>
            )}
            {/* 盤の下が AI（AI 同士・盤を反転したとき）なら、盤の上の帯と同じく、その AI の読みを添える。 */}
            {showReading && (
                <span
                    className={cn(
                        "contents",
                        flippedAi && "max-[359px]:hidden",
                        watchedAiTime === "main" && "max-[479px]:hidden",
                    )}
                >
                    <PlayBarReading owner={owner} />
                </span>
            )}
        </span>
    );
}
