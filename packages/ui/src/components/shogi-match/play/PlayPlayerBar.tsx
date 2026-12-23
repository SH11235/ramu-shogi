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
import { PlayerIcon } from "../components/PlayerIcon";
import { useMatchSettings } from "../contexts/MatchSettingsContext";
import { useMatchState } from "../contexts/MatchStateContext";
import { COUNTDOWN_SECONDS } from "../hooks/useCountdownSound";
import { useShogiMatchConfig } from "../ShogiMatchContext";
import { formatSearchLimit } from "../utils/searchLimits";
import { formatTime } from "../utils/timeFormat";
import { formatTimeRule } from "../utils/timeSettings";
import { PlayBarReading } from "./PlayEngineReading";
import { PlayPromotionPicker, useIsChoosingPromotion } from "./PlayPromotionPicker";

const seconds = (ms: number): number => Math.max(0, Math.ceil(ms / 1000));

/** 対局者の時間の文言と、残りが少ない（人の手番で 10 秒以下）かどうか。 */
function usePlayerTime(owner: Player): { text: string; urgent: boolean } {
    const text = usePlayerTimeTextOnly(owner);
    const { play } = useShogiMatchConfig();
    const { timeSettings } = useMatchSettings();
    const { sides, clocks, position } = useMatchState();
    const rule = timeSettings[owner];
    const clock = clocks[owner];
    const urgent =
        play?.phase === "playing" &&
        !play.preparingRematch &&
        sides[owner].role === "human" &&
        rule.enabled &&
        position.turn === owner &&
        clock.mainMs + clock.byoyomiMs <= COUNTDOWN_SECONDS * 1000;
    return { text, urgent };
}

/** 対局者の時間を言葉にする（「時間無制限」「1手10秒」「残り 09:32」「残り 7秒」）。 */
function usePlayerTimeTextOnly(owner: Player): string {
    const { play } = useShogiMatchConfig();
    const { timeSettings, engineSearchLimits } = useMatchSettings();
    const { sides, clocks } = useMatchState();
    const phase = play?.phase ?? "setup";
    const isAI = sides[owner].role === "engine";
    const rule = timeSettings[owner];
    const clock = clocks[owner];
    const fixedSearch = isAI ? formatSearchLimit(engineSearchLimits[owner]) : null;
    if (fixedSearch) return fixedSearch;
    if (!rule.enabled) return t("match.matchConditions.unlimitedTimeLabel");
    if ((phase !== "playing" && phase !== "paused") || play?.preparingRematch) {
        // 対局の前後は、残り時間でなく決まり（持ち時間・秒読み）を出す。
        return describeTimeRule(rule, { perMove: isAI });
    }
    // AI の 1 手の考慮時間は、設定と同じ言い方で出す（刻々と減る秒は見せない）。
    if (isAI && rule.mainMs === 0)
        return t("match.playerBar.perMoveTime", { seconds: seconds(rule.byoyomiMs) });
    return describeRemaining(clock.mainMs, clock.byoyomiMs);
}

/**
 * 残り時間を言葉にする（「残り 09:32」「残り 18秒」）。1 分を切ったら秒で出す
 * （秒読みに入ったときと書き方を揃える）。秒は切り上げに揃える（境目で表示が止まらないように）。
 */
export function describeRemaining(mainMs: number, byoyomiMs: number): string {
    const main = seconds(mainMs);
    if (main >= 60) return t("match.playerBar.remainingTime", { time: formatTime(main * 1000) });
    if (main > 0) return t("match.playerBar.remainingSeconds", { seconds: main });
    return t("match.playerBar.remainingSeconds", { seconds: seconds(byoyomiMs) });
}

/**
 * 時間の決まりを言葉にする（「10分 秒読み30秒」「5分 +10秒」「1手10秒」）。秒は切り上げに揃える。
 * `perMove` は AI の考慮時間の書き方（持ち時間なしの秒読みを「1手◯秒」と書く）。
 */
export function describeTimeRule(
    clock: { mainMs: number; byoyomiMs: number; incrementMs: number },
    options?: { perMove?: boolean },
): string {
    const ceilSeconds = (ms: number) => seconds(ms) * 1000;
    const text = formatTimeRule(
        {
            mainMs: ceilSeconds(clock.mainMs),
            byoyomiMs: ceilSeconds(clock.byoyomiMs),
            incrementMs: ceilSeconds(clock.incrementMs),
        },
        options,
    );
    return text || t("match.playerBar.perMoveTime", { seconds: 0 });
}

/** 時間の文言。残りが少なくなったら朱地に白で出す。地は文字の外へはみ出させ、右端と行の高さは変えない。 */
function PlayTimeText({ text, urgent }: { text: string; urgent: boolean }): ReactElement {
    return (
        <span
            className={cn(
                urgent &&
                    "relative isolate inline-block text-base font-bold leading-5 text-wafuu-shu-fg before:absolute before:-inset-x-1.5 before:-inset-y-0.5 before:-z-10 before:rounded-md before:bg-wafuu-shu before:content-['']",
            )}
        >
            {text}
        </span>
    );
}

/** パス権（変則ルール）の残りの文言。対局が始まる前は、設定した初めの回数を出す。無効なら null。 */
function usePassRightsText(owner: Player): string | null {
    const { passRightsSettings } = useMatchSettings();
    const { position } = useMatchState();
    if (!passRightsSettings.enabled) return null;
    const remaining =
        position.passRights?.[owner] ??
        (owner === "sente"
            ? passRightsSettings.senteInitialCount
            : passRightsSettings.goteInitialCount);
    return t("match.playerBar.passRightsLabel", { remaining });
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
    const choosingPromotion = useIsChoosingPromotion() && position === "bottom";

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
                "@container/player-bar flex min-h-9 w-full items-center gap-2 rounded-md px-2 py-1 transition-colors",
                isTurn ? "bg-wafuu-kin/20 ring-1 ring-wafuu-kin/60" : "bg-transparent",
                className,
            )}
        >
            {choosingPromotion ? (
                // 帯の高さは変えず、上下の余白へはみ出させる。
                <PlayPromotionPicker className="-my-2 md:-my-1" />
            ) : (
                <>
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
                        <span className="ml-auto flex min-w-0 justify-end has-[button]:min-w-9">
                            <PlayBarReading owner={owner} fitPlayerBar />
                        </span>
                    )}
                </>
            )}
            <span
                className={cn(
                    "whitespace-nowrap text-sm tabular-nums",
                    // パス権と時計が長いときは、まずパス権の文字を詰め、時計を残す。
                    passText
                        ? "grid min-w-min shrink-[3] grid-cols-[minmax(0,1fr)_auto]"
                        : "shrink-0",
                    (choosingPromotion || !showReading) && "ml-auto",
                    isTurn ? "font-semibold text-wafuu-sumi" : "text-wafuu-sumi-light",
                )}
            >
                {passText && (
                    <span className="truncate" title={passText}>
                        {passText} ・{" "}
                    </span>
                )}
                <PlayTimeText text={timeText} urgent={urgent} />
            </span>
        </div>
    );
}

/** 盤の下の側について、時間・パス権・AI の読みのうち出すもの。 */
function useMyStatusParts() {
    const { timeSettings } = useMatchSettings();
    const { getHandInfo, sides, displaySettings } = useMatchState();
    const owner = getHandInfo("bottom").owner;
    const passText = usePassRightsText(owner);
    const showTime = timeSettings[owner].enabled;
    // 盤を反転して AI が盤の下に来たときも、その AI の読みは出す。
    const showReading = sides[owner].role === "engine" && displaySettings.showEngineReading;
    const preparing = usePreparingOwner() === owner;
    return { owner, passText, showTime, showReading, preparing };
}

/**
 * 盤の下の側について、`PlayMyStatus` が何かを出すか（時間・パス権・AI の読み、`withPlayer` なら対局者）。
 */
export function useHasMyStatus(withPlayer: boolean): boolean {
    return hasMyStatus(useMyStatusParts(), withPlayer);
}

function hasMyStatus(
    { passText, showTime, showReading, preparing }: ReturnType<typeof useMyStatusParts>,
    withPlayer: boolean,
): boolean {
    return withPlayer || showTime || Boolean(passText) || showReading || preparing;
}

/**
 * 自分（盤の下の側）のパス権の残りと時間を出す（スマホの操作の帯に置く。盤の下に自分の側の帯を出せない
 * 背の低い画面で使う）。盤の下が AI なら、その AI の読みも添える。どれも無ければ何も出さない。
 */
export function PlayMyStatus({
    withPlayer = false,
    className,
}: {
    /** 盤の下の対局者のアイコンと名前も添える（AI 同士・人同士。盤の下が「あなた」とは限らない） */
    withPlayer?: boolean;
    className?: string;
}): ReactElement | null {
    const { play } = useShogiMatchConfig();
    const { sides } = useMatchState();
    const parts = useMyStatusParts();
    const { owner, passText, showTime, showReading, preparing } = parts;
    const { text: timeText, urgent } = usePlayerTime(owner);
    if (!hasMyStatus(parts, withPlayer)) return null;
    const sideLabel = owner === "sente" ? t("common.senteLabel") : t("common.goteLabel");
    const bothHumans = sides.sente.role === "human" && sides.gote.role === "human";
    const name = bothHumans ? sideLabel : (play?.playerNames[owner] ?? sideLabel);
    return (
        <span
            className={cn(
                "flex min-w-0 shrink-0 items-center gap-1.5 whitespace-nowrap text-sm font-semibold tabular-nums",
                "text-wafuu-sumi",
                className,
            )}
        >
            {withPlayer && (
                <>
                    <PlayerIcon side={owner} isAI={sides[owner].role === "engine"} size="md" />
                    {/* 幅の狭い端末では名前を省き、手番の行（ヒントの指し手など）の幅を残す。 */}
                    <span className="min-w-0 max-w-24 truncate max-[399px]:hidden">{name}</span>
                    {(passText || showTime) && <span aria-hidden>・</span>}
                </>
            )}
            {preparing && <PreparingStatus />}
            {passText}
            {passText && showTime ? " ・ " : ""}
            {showTime && <PlayTimeText text={timeText} urgent={urgent} />}
            {/* 盤の下が AI（AI 同士・盤を反転したとき）なら、盤の上の帯と同じく、その AI の読みを添える。 */}
            {showReading && <PlayBarReading owner={owner} />}
        </span>
    );
}
