/**
 * 対局の設定（対局画面の最初の画面）。
 *
 * 「誰と・どちらの手番で・どのくらいの時間で指すか」を決めて「対局開始」を押す、だけの欄。
 * 細かい設定（端数のある時間、パス権、評価関数の管理、表示）は詳細設定に置く。
 */

import { formatFileSize, type Player } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { SKILL_LEVEL_MAX } from "@shogi/engine-client";
import { getLocale, type SimpleMessageId, t } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";
import { Fragment, useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { type PlayRecord, playRecordNames } from "../../../record/playRecord";
import { Button } from "../../button";
import { ChoiceGroup } from "../../choice-group";
import { NativeSelect } from "../../native-select";
import { SoundToggle } from "../components/SoundToggle";
import { useMatchSettings } from "../contexts/MatchSettingsContext";
import { useMatchState } from "../contexts/MatchStateContext";
import type { ClockSettings } from "../hooks/useClockManager";
import { randomSideNotice } from "../hooks/usePlayScreen";
import { useShogiMatchConfig } from "../ShogiMatchContext";
import type { EngineSearchLimit } from "../types";
import { matchStartProblem } from "../utils/boardUtils";
import { formatSearchLimit, type SearchLimitKind } from "../utils/searchLimits";
import { buildThreadOptions } from "../utils/threadOptions";
import { formatTimeRule, isSameClock } from "../utils/timeSettings";
import { PlayMessage } from "./PlayControls";
import { PlaySearchLimitDialog } from "./PlaySearchLimitDialog";
import { isDialogRepresentable, PlayTimeDialog } from "./PlayTimeDialog";
import { PlayTimeRulesHelp } from "./PlayTimeRulesHelp";
import {
    PLAY_HEADING,
    PLAY_OUTLINE_BUTTON,
    PLAY_PRIMARY_BUTTON,
    PLAY_TEXT_LINK,
} from "./playStyles";
import { findStartPosition, START_POSITIONS } from "./startPositions";
import {
    AI_MATCH_TIME_CHOICES,
    AI_TIME_CHOICES,
    clockAsChoice,
    MY_TIME_CHOICES,
    type PlayMatchKind,
    type TimeChoice,
    usePlaySetup,
} from "./usePlaySetup";

type SideChoice = Player | "random";

function Segmented<T extends string>({
    label,
    rowLabel,
    labelAddon,
    selfExplanatory,
    wrapLabels,
    options,
    value,
    onChange,
    disabled,
}: {
    label: string;
    /** 行の形で並べるときの、左に出す短い項目名（読み上げは `label` のまま）。 */
    rowLabel?: string;
    /** 項目名の横に添える部品（説明の「?」など）。選べない間も押せる */
    labelAddon?: ReactNode;
    /** 選択肢だけで何の設定か分かる。高さの低い窓では項目名を出さない（読み上げには残す） */
    selfExplanatory?: boolean;
    /** 選択肢の文言を 2 行に折り返してよい（「10分 秒読み30秒」をスマホの幅に収める） */
    wrapLabels?: boolean;
    options: Array<{ id: T; label: ReactNode; ariaLabel?: string }>;
    value: T | null;
    onChange: (id: T) => void;
    disabled?: boolean;
}): ReactElement {
    return (
        <fieldset
            className={cn("flex min-w-0", rowLabel ? ROW_CLASS : "flex-col")}
            disabled={disabled}
        >
            {/* legend は flex の子として並ばないので、行の形では見出しを別の要素で出す。
                legend の中の部品は、fieldset を disabled にしても押せる。 */}
            <legend
                className={
                    rowLabel
                        ? "sr-only"
                        : cn(
                              "flex items-center gap-1.5 pb-1.5 text-xs font-medium text-wafuu-sumi-light",
                              selfExplanatory && "[@media(max-height:799px)]:sr-only",
                          )
                }
            >
                {label}
                {!rowLabel && labelAddon}
            </legend>
            {rowLabel && (
                <span className={cn(ROW_LABEL_CLASS, "flex items-center gap-1")}>
                    <span aria-hidden>{rowLabel}</span>
                    {labelAddon}
                </span>
            )}
            <ChoiceGroup
                options={options.map(({ id, ...option }) => ({ ...option, value: id }))}
                value={value}
                onChange={onChange}
                layout="fill"
                className={cn(
                    "min-w-0 flex-1",
                    rowLabel && "max-[399px]:gap-1 max-[359px]:gap-0.5 landscape-phone:gap-1",
                    // 先頭の「無制限」は文が変わらず短いので、その幅だけ取り、残りの 3 つに幅を回す。
                    rowLabel && wrapLabels && "grid-cols-[max-content_repeat(3,minmax(0,1fr))]",
                )}
                optionClassName={cn(
                    // 幅 320〜390px 級の端末でも、時間の 4〜5 個の選択肢を 1 行に収める。
                    rowLabel &&
                        "px-1.5 max-[399px]:px-1 max-[399px]:text-xs max-[359px]:px-0.5 landscape-phone:px-1",
                    // 選んだときに太字にすると文字の幅が増えて枠に触れるので、枠と地の色だけで示す。
                    rowLabel && wrapLabels && "font-medium",
                    wrapLabels
                        ? "whitespace-normal break-keep px-1 py-0.5 leading-tight max-[399px]:text-xs max-[399px]:leading-4 max-[399px]:tracking-tight max-[389px]:tracking-tighter max-[359px]:leading-[14px] max-[359px]:h-12 landscape-phone:h-10 landscape-phone:text-xs landscape-phone:leading-4 landscape-phone:tracking-tight landscape-phone:max-[699px]:h-12 landscape-phone:max-[699px]:leading-[14px] landscape-phone:max-[699px]:tracking-tighter"
                        : "whitespace-nowrap",
                )}
            />
        </fieldset>
    );
}

/**
 * 時間の選択肢の文言。幅が足りないときは「10分」と「秒読み30秒」の間で折り返す
 * （語の途中で折ると、選択肢ごとに行数が変わって行の高さがそろわない）。
 */
function TimeLabel({ text }: { text: string }): ReactElement {
    return (
        <>
            {[...text.matchAll(/\S+/g)].map(({ 0: word, index }) => {
                const [, name, amount] = /^([^\d\s+]{2,})(\d.*)$/.exec(word) ?? [];
                return (
                    <Fragment key={index}>
                        {index > 0 && " "}
                        <span className="inline-block">
                            {name ? (
                                <>
                                    {name}
                                    <wbr />
                                    {amount}
                                </>
                            ) : (
                                word
                            )}
                        </span>
                    </Fragment>
                );
            })}
        </>
    );
}

/** 時間を数で決める項目（押すと時間だけを聞くダイアログを開く）。 */
const CUSTOM_TIME_ID = "custom";

type Clock = ClockSettings[Player];

/**
 * 「指定」の札に 2 行で書ける時間か。3 行になると、札の高さが増えて下の行が動く。
 * 桁の多い数と、語が 4 つ以上になる文（英語の秒単位の持ち時間と秒読み）は 2 行に収まらない。
 */
const fitsTimeLabel = (clock: Clock, text: string): boolean => {
    const minutes = clock.mainMs / 60_000;
    const perMove = Math.max(clock.byoyomiMs, clock.incrementMs) / 1000;
    if (perMove === 0) return minutes < 1000;
    if (clock.byoyomiMs > 0 && clock.incrementMs > 0) return false;
    return minutes < 100 && perMove < 100 && text.split(" ").length <= 3;
};

/**
 * 時間の選択肢と「指定」。いまの時間がどれにも当たらなければ、「指定」の所にその時間を書いて選ばれた状態にする。
 * `currentClock` が null（両者の時間が違う）か、書くと札に収まらない時間なら、「指定」のまま選ばれた状態にする。
 */
const timeOptions = (
    choices: TimeChoice[],
    currentId: string | null,
    currentClock: Clock | null,
) => {
    const custom = t("match.setup.customOption");
    const current =
        currentId === null && currentClock !== null ? formatTimeRule(currentClock) : null;
    const text =
        current !== null && currentClock && fitsTimeLabel(currentClock, current) ? current : custom;
    return [
        ...choices.map(({ id, label }) => ({ id, text: label, ariaLabel: label })),
        {
            id: CUSTOM_TIME_ID,
            text,
            ariaLabel: current === null || current === text ? text : `${text}: ${current}`,
        },
    ].map(({ text, ...option }) => ({ ...option, label: <TimeLabel text={text} /> }));
};

/** 選択欄の値: 「自分と同じ」・選択肢に無いいまの時間・ノード数や深さで決めた読む量。 */
const SAME_AS_MINE_ID = "same";
const CURRENT_TIME_ID = "current";
const CURRENT_LIMIT_ID = "limit";
const CUSTOM_NODES_ID = "custom-nodes";
const CUSTOM_DEPTH_ID = "custom-depth";

/**
 * AI の考慮時間の選択欄。AI の行（相手・強さと並べる）に置く。
 * いまの時間が選択肢に無いときは、その時間を 1 つ足して選ばれた状態にする。末尾の「…で指定」で数を決める。
 * 時間の代わりに、ノード数・深さで読む量を決めることもできる。
 */
function AiTimeSelect({
    id,
    label,
    choices,
    clock,
    searchLimit,
    sameAsMine,
    onChoose,
    onCustom,
    onCustomLimit,
    disabled,
    className,
}: {
    id: string;
    label: string;
    choices: TimeChoice[];
    clock: Clock;
    searchLimit: EngineSearchLimit;
    /** 「自分と同じ」に当てる時計（人と AI の対局で、自分の時間が決まっているときだけ） */
    sameAsMine: Clock | null;
    onChoose: (choice: TimeChoice) => void;
    onCustom: () => void;
    onCustomLimit: (kind: SearchLimitKind) => void;
    disabled?: boolean;
    className?: string;
}): ReactElement {
    const limitText = formatSearchLimit(searchLimit);
    // 自分と同じ時間なら、選択肢の 1 つと同じ時間でも「自分と同じ」と見せる（自分の時間を変えると付いてくる）。
    const isSame = sameAsMine !== null && isSameClock(clock, sameAsMine);
    const matched = choices.find((choice) => choice.enabled && isSameClock(clock, choice));
    const value = limitText
        ? CURRENT_LIMIT_ID
        : isSame
          ? SAME_AS_MINE_ID
          : (matched?.id ?? CURRENT_TIME_ID);
    return (
        <NativeSelect
            id={id}
            aria-label={label}
            value={value}
            disabled={disabled}
            onChange={(event) => {
                const next = event.target.value;
                if (next === CUSTOM_TIME_ID) {
                    onCustom();
                    return;
                }
                if (next === CUSTOM_NODES_ID || next === CUSTOM_DEPTH_ID) {
                    onCustomLimit(next === CUSTOM_NODES_ID ? "nodes" : "depth");
                    return;
                }
                if (next === SAME_AS_MINE_ID && sameAsMine) {
                    onChoose(
                        clockAsChoice(
                            SAME_AS_MINE_ID,
                            t("match.setup.sameAsPlayerLabel"),
                            sameAsMine,
                        ),
                    );
                    return;
                }
                const choice = choices.find((item) => item.id === next);
                if (choice) onChoose(choice);
            }}
            wrapperClassName={className}
            className={COMPACT_SELECT_CLASS}
        >
            {choices.map((choice) => (
                <option key={choice.id} value={choice.id}>
                    {choice.label}
                </option>
            ))}
            {sameAsMine && (
                <option value={SAME_AS_MINE_ID}>{t("match.setup.sameAsPlayerOption")}</option>
            )}
            {value === CURRENT_TIME_ID && (
                <option value={CURRENT_TIME_ID}>
                    {clock.enabled
                        ? formatTimeRule(clock, { perMove: true })
                        : t("match.matchConditions.unlimitedTimeLabel")}
                </option>
            )}
            {limitText && <option value={CURRENT_LIMIT_ID}>{limitText}</option>}
            <option value={CUSTOM_TIME_ID}>{t("match.setup.customTimeOption")}</option>
            <option value={CUSTOM_NODES_ID}>{t("match.setup.customNodeLimitOption")}</option>
            <option value={CUSTOM_DEPTH_ID}>{t("match.setup.customDepthOption")}</option>
        </NativeSelect>
    );
}

const KIND_OPTIONS: Array<{ id: PlayMatchKind; label: SimpleMessageId }> = [
    { id: "vs-ai", label: "match.setup.humanVsAiOption" },
    { id: "humans", label: "match.setup.humanVsHumanOption" },
    { id: "ai-vs-ai", label: "match.setup.aiVsAiOption" },
];

type TimeTarget = "ai" | "my" | "both" | "sente-ai" | "gote-ai";
type LimitTarget = "ai" | Player;

const sideLabel = (side: Player): string =>
    side === "sente" ? t("common.senteLabel") : t("common.goteLabel");

const FIELD_LABEL_CLASS = "text-xs font-medium text-wafuu-sumi-light";
const TEXT_LINK_CLASS = PLAY_TEXT_LINK;
/** 行の形: 左に項目名、右に選択肢。項目の間は細い線で区切る。
 * 背の低いスマホ（375x553 など）では、指しかけの対局の行が足されても 1 画面に収まるよう、
 * 行の上下の余白を詰める（押せる高さは選択欄の min-h-10 のまま）。 */
const ROW_CLASS =
    "items-center gap-x-2 max-[359px]:gap-x-1 gap-y-0.5 border-b border-border py-1 md:py-0.5 [@media(max-height:600px)]:py-0.5";
const ROW_LABEL_CLASS =
    "w-14 shrink-0 text-xs font-medium text-wafuu-sumi-light max-[359px]:w-[3.25rem] max-[359px]:tracking-tighter";
/** AI の行（AI・強さ・考慮時間を横に並べる）。スマホの幅でも 1 行に収まるよう、選択欄の余白を詰める。 */
const AI_ROW_CONTROLS_CLASS = "flex min-w-0 flex-1 items-center gap-1.5 md:gap-2";
const COMPACT_SELECT_CLASS = "min-h-10 pl-2 pr-7 text-sm";
const AI_TIME_SELECT_WIDTH = "w-[7.5rem] shrink-0";

/**
 * 指しかけの対局。新しく始めても一覧に残るので、消す操作は置かない。
 * PC では盤の下の操作の場所に置くので、その高さ（40px）を越えない。
 */
export function PlayResumeRow({
    record,
    className,
}: {
    record: PlayRecord;
    className?: string;
}): ReactElement {
    const { play } = useShogiMatchConfig();
    const names = playRecordNames(record);
    return (
        <div className={cn("flex min-h-10 items-center justify-between gap-3", className)}>
            <span className="flex min-w-0 flex-col text-xs">
                <span className="truncate text-wafuu-sumi-light">
                    {t("match.savedMatch.resumeLabel", { count: record.moves.length })}
                </span>
                <span className="truncate font-medium text-wafuu-sumi">
                    ☗{names.sente} ☖{names.gote}
                </span>
            </span>
            <Button
                data-usage-action="play.resume_saved"
                type="button"
                variant="outline"
                disabled={play?.busy}
                className={cn(
                    PLAY_OUTLINE_BUTTON,
                    "h-9 min-h-9 shrink-0 px-3 text-sm font-semibold",
                )}
                onClick={play?.resumeSaved}
            >
                {t("match.savedMatch.resumeButton")}
            </Button>
        </div>
    );
}

/** 注記の場所に重ねる知らせと操作。注記の行の高さはそのまま残す。 */
const NOTE_OVERLAY_CLASS =
    "absolute inset-x-0 z-10 flex min-h-full flex-col justify-center bg-background";

/** 詳細設定の箱（PC はダイアログ、スマホはシート）に渡す部品。 */
export interface AdvancedSettingsSlot {
    /** 詳細設定を開くボタン */
    trigger: ReactElement;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** 箱の下端の「閉じる」の隣に固定する「対局開始」。どのタブを見ていても、そのまま始められるようにする */
    startButton: ReactElement;
    /** 平手に戻してから始めるとき、その理由（`startButton` の説明として結んである）。ボタンの段の上に出す */
    startNote: ReactElement | null;
}

interface PlaySetupPanelProps {
    renderAdvancedSettings: (slot: AdvancedSettingsSlot) => ReactElement;
    /**
     * 項目を「左に項目名、右に選択肢」の行で並べる（スマホ用。盤を出さず、設定だけを 1 画面に収める）。
     * 対局開始は欄の下端に置く。
     */
    rows?: boolean;
    /** 盤が隣に見えているか。見えているときは、盤のそばに出るもの（音の切り替え・パス権・指しかけの対局）を欄に出さない */
    boardVisible?: boolean;
    className?: string;
}

/** 待ちの文言のすべて。見えないまま同じ升に重ね、どの文言でも一番高い高さを押す前から取っておく。 */
const BUSY_TEXTS = [
    "match.setup.preparingMatchMessage",
    "match.setup.preparingAiMessage",
    "match.setup.restoringBoardMessage",
    "match.setup.loadingPositionMessage",
] as const;

export function PlaySetupPanel({
    renderAdvancedSettings,
    rows = false,
    boardVisible = false,
    className,
}: PlaySetupPanelProps): ReactElement {
    const { play } = useShogiMatchConfig();
    const { position, message } = useMatchState();
    const startProblemId = useId();
    const advancedProblemId = useId();
    const setup = usePlaySetup();
    const { randomSide, setRandomSide } = setup;
    const { passRightsSettings } = useMatchSettings();
    const [advancedOpen, setAdvancedOpen] = useState(false);
    // 注記の場所に重ねた知らせは、次の操作で引っ込めて注記を見せる。
    const [dismissedMessage, setDismissedMessage] = useState<typeof message>(null);
    const noticeRef = useRef<HTMLDivElement>(null);
    const [pendingStart, setPendingStart] = useState(false);
    const [pendingNotice, setPendingNotice] = useState<string | undefined>(undefined);
    // 閉じる間も題名と中身を保つため、開閉と対象を分けて持つ。
    const [timeDialog, setTimeDialogTarget] = useState<TimeTarget>("my");
    const [timeDialogOpen, setTimeDialogOpen] = useState(false);
    const setTimeDialog = (target: TimeTarget) => {
        setTimeDialogTarget(target);
        setTimeDialogOpen(true);
    };
    const [limitDialog, setLimitDialogTarget] = useState<{
        target: LimitTarget;
        kind: SearchLimitKind;
    }>({ target: "ai", kind: "nodes" });
    const [limitDialogOpen, setLimitDialogOpen] = useState(false);
    const openLimitDialog = (target: LimitTarget, kind: SearchLimitKind) => {
        setLimitDialogTarget({ target, kind });
        setLimitDialogOpen(true);
    };
    const startMatch = useEffectEvent(() => {
        void play?.startMatch(pendingNotice);
        setPendingNotice(undefined);
    });
    const busy = play?.busy === true;
    // 先後・相手・開始局面を書き換えた直後は、それが行き渡ってから始める。
    useEffect(() => {
        if (!pendingStart || busy) return;
        setPendingStart(false);
        startMatch();
    }, [pendingStart, busy]);

    const isVsAi = setup.kind === "vs-ai";
    // 対局を始める準備の最中・前の対局を片付けている最中は、設定を変えさせない。
    const locked = setup.locked || busy;
    const sideChoice: SideChoice = randomSide ? "random" : setup.mySide;

    const startSfen = play?.startSfen ?? "startpos";
    const preset = findStartPosition(startSfen);
    const startValue = !play?.isCustomStart ? "hirate" : (preset?.id ?? "custom");

    // 引き継いだ局面・読み込んだ局面には、対局を始められないものがある。
    const problem = busy ? null : (matchStartProblem(position)?.text ?? null);

    /** 対局を始める。始められない局面なら、平手に戻してから始める（押せないまま行き止まりにしない）。 */
    const start = ({ simpleAi = false } = {}) => {
        setAdvancedOpen(false);
        if (problem !== null) play?.resetToStartpos();
        if (isVsAi && randomSide) {
            // 先後と相手は 1 回の更新で決める（別々に替えると、あとの更新が相手を元に戻す）。
            setPendingNotice(randomSideNotice(setup.drawSide(simpleAi ? "material" : undefined)));
        } else if (simpleAi) {
            setup.chooseSimpleAi();
        } else if (problem === null) {
            void play?.startMatch();
            return;
        }
        setPendingStart(true);
    };

    const handleStartPositionChange = (value: string) => {
        if (value === "hirate") {
            play?.resetToStartpos();
        } else if (value === "edit") {
            play?.openPositionEditor();
        } else {
            const next = START_POSITIONS.find((item) => item.id === value);
            if (next) play?.loadStartPosition(next.sfen);
        }
    };

    // パス権があることを、盤も対局者の帯も見えないときに知らせる。
    const passCounts =
        passRightsSettings.enabled && !boardVisible
            ? {
                  sente: passRightsSettings.senteInitialCount,
                  gote: passRightsSettings.goteInitialCount,
              }
            : null;
    const passRightsNotice = passCounts && t("match.setup.passRightsNotice", passCounts);
    const passRightsSummary = passCounts && (
        <span className="min-w-0 flex-1 text-xs leading-tight text-wafuu-sumi-light">
            {t("match.setup.passRightsSummary", passCounts)}
        </span>
    );
    const busyMessageId =
        play?.busyReason === "starting"
            ? setup.kind === "humans"
                ? "match.setup.preparingMatchMessage"
                : "match.setup.preparingAiMessage"
            : play?.busyReason === "resetting"
              ? "match.setup.restoringBoardMessage"
              : play?.busyReason === "loading"
                ? "match.setup.loadingPositionMessage"
                : null;
    const startLabel = t(
        problem === null ? "match.setup.startButton" : "match.setup.resetAndStartButton",
    );
    const startButton = (
        <>
            <Button
                type="button"
                size="lg"
                onClick={() => start()}
                disabled={busy}
                aria-describedby={problem ? startProblemId : undefined}
                aria-busy={busyMessageId !== null}
                className={cn(
                    "h-auto min-h-12 w-full whitespace-normal px-3 py-1.5 text-base font-semibold sm:px-8",
                    // 待つ間は理由が読めるよう薄くせず、朱をやめて枠の無い沈んだ地にし、押せるボタンと見分ける。
                    busyMessageId === null
                        ? PLAY_PRIMARY_BUTTON
                        : "bg-border/60 text-wafuu-sumi shadow-none disabled:bg-border/60 disabled:text-wafuu-sumi disabled:ring-0",
                )}
            >
                {/* 設定が灰色になっている理由を、ボタンの文言の入れ替えで知らせる。どの文言も同じ升に重ねて置き、
                    文字を大きくして行数が文言ごとに違っても、押す前から同じ高さを取って並びを動かさない。 */}
                <span className="grid w-full place-items-center">
                    <span
                        aria-hidden={busyMessageId !== null || undefined}
                        className={cn(
                            "col-start-1 row-start-1",
                            busyMessageId !== null && "invisible",
                        )}
                    >
                        {startLabel}
                    </span>
                    {BUSY_TEXTS.map((id) => (
                        <span
                            key={id}
                            aria-hidden={busyMessageId !== id || undefined}
                            className={cn(
                                "col-start-1 row-start-1 flex items-center justify-center gap-2 text-center leading-snug",
                                busyMessageId !== id && "invisible",
                            )}
                        >
                            <span
                                aria-hidden
                                className="size-5 shrink-0 rounded-full border-[3px] border-wafuu-shu border-r-transparent motion-safe:animate-spin"
                            />
                            <span>{t(id)}</span>
                        </span>
                    ))}
                </span>
            </Button>
            {/* 押せなくなったボタンからはフォーカスが外れうるので、理由はボタンの外の常設の領域でも読み上げる。 */}
            <span role="status" className="sr-only">
                {busyMessageId === null ? "" : t(busyMessageId)}
            </span>
        </>
    );
    const advancedStartButton = (
        <Button
            type="button"
            onClick={() => start()}
            disabled={busy}
            aria-busy={busy}
            aria-describedby={problem ? advancedProblemId : undefined}
            className={cn(
                "h-10 text-base font-semibold sm:min-w-52",
                // 「平手に戻して開始」は英語で長く、狭い幅では 1 行に入らない。
                problem && "whitespace-normal text-balance max-sm:text-sm max-sm:leading-4",
                PLAY_PRIMARY_BUTTON,
            )}
        >
            {busy ? t("match.playerBar.preparingStatus") : startLabel}
        </Button>
    );
    const advancedStartNote = problem ? (
        <span id={advancedProblemId} className="text-xs text-wafuu-sumi [word-break:auto-phrase]">
            {problem}
        </span>
    ) : null;
    // 初回にダウンロードが要る AI（AI 対 AI で両方が同じなら 1 つに数える）。
    const downloads = [
        ...new Map(
            (isVsAi
                ? [setup.opponent]
                : setup.kind === "ai-vs-ai"
                  ? [setup.sideAi.sente.option, setup.sideAi.gote.option]
                  : []
            ).flatMap((option) =>
                option && option.downloadSize !== null ? [[option.value, option] as const] : [],
            ),
        ).values(),
    ];
    const [firstDownload, secondDownload] = downloads;
    const downloadText = !firstDownload
        ? null
        : secondDownload
          ? t("match.setup.twoDownloadsNote", {
                first: firstDownload.label,
                second: secondDownload.label,
                size: formatFileSize(firstDownload.downloadBytes + secondDownload.downloadBytes),
            })
          : t("match.setup.firstDownloadNote", {
                model: firstDownload.label,
                size: firstDownload.downloadSize ?? "",
            });
    const quickStartButton = isVsAi && downloadText !== null && (
        <button
            type="button"
            onClick={() => start({ simpleAi: true })}
            disabled={locked}
            className={cn(
                TEXT_LINK_CLASS,
                "font-medium text-wafuu-ai hover:text-wafuu-ai-light disabled:opacity-50",
                // 押せる範囲だけを、上の文の高さまで広げる。
                rows &&
                    "relative min-h-0 before:absolute before:inset-x-0 before:-top-4 before:-bottom-1",
            )}
        >
            {t("match.setup.useLightweightAiButton")}
        </button>
    );
    const usesSimpleAi = isVsAi
        ? setup.opponentValue === "material"
        : [setup.sideAi.sente, setup.sideAi.gote].every((ai) => ai.value === "material");
    // 注記と知らせは同じ場所に出す。注記が無くても場所を空けておき、相手を替えても・知らせが出入りしても
    // 設定の行と開始ボタンを動かさない。
    const note = problem ?? downloadText ?? (setup.kind === "humans" ? passRightsNotice : null);
    const noteSlot = (
        <div className={cn("relative", rows ? "min-h-9" : "min-h-10")}>
            {rows ? (
                <div className="flex min-h-9 flex-col items-center justify-end gap-0.5 text-center text-xs leading-4 text-wafuu-sumi-light max-[359px]:-mx-2 max-[359px]:tracking-tight">
                    <span
                        id={problem ? startProblemId : undefined}
                        className={cn("break-keep", problem && "text-balance text-wafuu-sumi")}
                    >
                        {note}
                    </span>
                    {problem === null && quickStartButton}
                </div>
            ) : (
                note && (
                    <p className="break-keep text-center text-xs leading-relaxed text-wafuu-sumi-light">
                        <span
                            id={problem ? startProblemId : undefined}
                            className={cn("inline-block", problem && "text-wafuu-sumi")}
                        >
                            {note}
                        </span>
                        {/* 中国語は句点の後に空白を入れない (日本語・英語は文とボタンの間を空ける) */}
                        {getLocale().startsWith("zh") ? "" : " "}
                        {problem === null && quickStartButton}
                    </p>
                )
            )}
            {play?.busyReason === "starting" && (
                // AI の一覧やファイルの取得が応答しないままでも、設定に戻れるようにする。
                <div className={cn(NOTE_OVERLAY_CLASS, rows ? "bottom-0" : "top-0")}>
                    <button
                        type="button"
                        onClick={play.cancelStart}
                        className={cn(TEXT_LINK_CLASS, "mx-auto text-xs")}
                    >
                        {t("match.setup.cancelStartButton")}
                    </button>
                </div>
            )}
            {message !== null && message !== dismissedMessage && (
                <div
                    ref={noticeRef}
                    className={cn(NOTE_OVERLAY_CLASS, rows ? "bottom-0" : "top-0")}
                >
                    <PlayMessage />
                    {message?.aiUnavailable && setup.kind !== "humans" && !usesSimpleAi && (
                        <button
                            type="button"
                            onClick={() => start({ simpleAi: true })}
                            disabled={locked}
                            className={cn(
                                TEXT_LINK_CLASS,
                                "mx-auto font-medium text-xs text-wafuu-ai hover:text-wafuu-ai-light disabled:opacity-50",
                            )}
                        >
                            {t("match.setup.startWithSimpleAiButton")}
                        </button>
                    )}
                </div>
            )}
        </div>
    );
    // 時間のダイアログは、いまの時間から始める。分と秒の入力で書き表せないとき（無制限・秒単位の持ち時間）は、
    // よく使う時間から始める（そのまま決めても、いまの時間を黙って丸めないように）。
    const isAiDialog = timeDialog !== "my" && timeDialog !== "both";
    const currentDialogClock =
        timeDialog === "sente-ai"
            ? setup.clocks.sente
            : timeDialog === "gote-ai"
              ? setup.clocks.gote
              : isAiDialog
                ? setup.aiClock
                : setup.myClock;
    const dialogClock =
        currentDialogClock.enabled && isDialogRepresentable(currentDialogClock)
            ? currentDialogClock
            : isAiDialog
              ? { mainMs: 0, byoyomiMs: 10_000, incrementMs: 0 }
              : { mainMs: 600_000, byoyomiMs: 30_000, incrementMs: 0 };
    // 決めずに閉じたときに使う時間か読む量。打ちかけの間、ダイアログの中に書く。
    const clockText = (clock: Clock, isAi: boolean) =>
        clock.enabled ? formatTimeRule(clock, { perMove: isAi }) : t("match.setup.unlimitedOption");
    const aiLimitText = (target: LimitTarget) => {
        const [limit, clock] =
            target === "ai"
                ? [setup.aiSearchLimit, setup.aiClock]
                : [setup.sideAi[target].searchLimit, setup.sideAi[target].clock];
        return formatSearchLimit(limit) ?? clockText(clock, true);
    };
    const { sente: senteClock, gote: goteClock } = setup.clocks;
    const currentTimeText =
        timeDialog === "sente-ai"
            ? aiLimitText("sente")
            : timeDialog === "gote-ai"
              ? aiLimitText("gote")
              : timeDialog === "ai"
                ? aiLimitText("ai")
                : timeDialog === "both" && !isSameClock(senteClock, goteClock)
                  ? `☗${clockText(senteClock, false)} ☖${clockText(goteClock, false)}`
                  : clockText(setup.myClock, false);
    const timeDialogTitle =
        timeDialog === "sente-ai"
            ? t("match.setup.senteAiTimeDialogTitle")
            : timeDialog === "gote-ai"
              ? t("match.setup.goteAiTimeDialogTitle")
              : timeDialog === "ai"
                ? t("match.setup.aiTimeDialogTitle")
                : timeDialog === "both"
                  ? t("match.setup.sharedTimeDialogTitle")
                  : t("match.setup.playerTimeDialogTitle");
    const limitDialogOwner =
        limitDialog.target === "ai"
            ? "AI"
            : t("match.setup.aiOwnedBySide", {
                  side: t(
                      limitDialog.target === "sente"
                          ? "match.setup.markedSenteOption"
                          : "match.setup.markedGoteOption",
                  ),
              });
    const limitDialogTitle = t("match.setup.searchLimitDialogTitle", {
        owner: limitDialogOwner,
        kind: limitDialog.kind,
    });
    const threadsSelect = ({
        id,
        label,
        value,
        maxThreads,
        onChoose,
        wrapperClassName,
    }: {
        id?: string;
        label?: string;
        value: number;
        maxThreads: number | undefined;
        onChoose: (threads: number) => void;
        wrapperClassName?: string;
    }) => (
        <NativeSelect
            id={id}
            aria-label={label}
            value={String(value)}
            disabled={locked}
            onChange={(event) => onChoose(Number(event.target.value))}
            wrapperClassName={wrapperClassName}
            className={COMPACT_SELECT_CLASS}
        >
            {buildThreadOptions({ compact: true, maxThreads }).map((option) => (
                <option key={option.value} value={option.value}>
                    {option.label}
                </option>
            ))}
        </NativeSelect>
    );
    const aiThreadsSelect = (wrapperClassName?: string) =>
        threadsSelect({
            id: "play-setup-threads",
            value: setup.aiThreads,
            maxThreads: setup.aiMaxThreads,
            onChoose: setup.chooseAiThreads,
            wrapperClassName,
        });
    const aiTimeSelect = (className: string) => (
        <AiTimeSelect
            id="play-setup-ai-time"
            label={t("match.setup.aiThinkTimeLabel")}
            choices={AI_TIME_CHOICES}
            clock={setup.aiClock}
            searchLimit={setup.aiSearchLimit}
            sameAsMine={setup.myClock.enabled ? setup.myClock : null}
            onChoose={setup.chooseAiTime}
            onCustom={() => setTimeDialog("ai")}
            onCustomLimit={(kind) => openLimitDialog("ai", kind)}
            disabled={locked}
            className={className}
        />
    );
    // 背の低いスマホ（375x553 など）では、設定が 1 画面に収まらなくなるので、スレッド数は詳細設定に任せて
    // この行を出さない。
    const threadsRowClass = rows
        ? cn("flex", ROW_CLASS, "[@media(max-height:600px)]:hidden")
        : "flex flex-col gap-1.5";
    const threadsRow = (
        <div className={threadsRowClass}>
            <label
                htmlFor="play-setup-threads"
                className={rows ? ROW_LABEL_CLASS : FIELD_LABEL_CLASS}
            >
                {rows ? t("match.setup.threadsLabel") : t("match.setup.threadsSelectLabel")}
            </label>
            {aiThreadsSelect(rows ? "min-w-0 flex-1" : undefined)}
        </div>
    );
    // AI 対 AI: 先後それぞれのスレッド数を 1 行に並べる（AI の行に足すと、スマホの幅で全部の欄が切れる）。
    const sideThreadsRow = (
        <div className={threadsRowClass}>
            <span className={rows ? ROW_LABEL_CLASS : FIELD_LABEL_CLASS}>
                {rows ? t("match.setup.threadsLabel") : t("match.setup.threadsSelectLabel")}
            </span>
            <div className={cn("flex min-w-0 flex-1", rows ? "gap-1" : "gap-2")}>
                {(["sente", "gote"] as const).map((side) => (
                    <span
                        key={side}
                        className={cn(
                            "flex min-w-0 flex-1 items-center",
                            rows ? "gap-0.5" : "gap-1.5",
                        )}
                    >
                        <span aria-hidden className="text-sm text-wafuu-sumi">
                            {side === "sente" ? "☗" : "☖"}
                        </span>
                        {threadsSelect({
                            label: t("match.setup.aiThreadsLabel", { side: sideLabel(side) }),
                            value: setup.sideAi[side].threads,
                            maxThreads: setup.sideAi[side].maxThreads,
                            onChoose: (threads) => setup.chooseSideThreads(side, threads),
                            wrapperClassName: "min-w-0 flex-1",
                        })}
                    </span>
                ))}
            </div>
        </div>
    );
    // PC で強さを選べるときは、スレッド数を強さの右に並べる（相手・考慮時間の行と同じ 2 列。縦を増やさない）。
    const threadsBesideLevel = isVsAi && !rows && setup.opponent?.supportsLevel !== false;
    const levelSlider = (
        <input
            id="play-setup-level"
            type="range"
            min={0}
            max={SKILL_LEVEL_MAX}
            value={setup.level}
            disabled={locked}
            onChange={(event) => setup.chooseLevel(Number(event.target.value))}
            className={cn("min-w-0 flex-1 accent-wafuu-shu", rows ? "h-10" : "h-8 md:h-6")}
        />
    );
    // 平手以外は、先手から指し始めるとは限らない。先に指す対局者を名前で示す（人同士は名前が同じなので先後の印）。
    // 行の形では、選択欄の幅も行の高さも変えないよう、項目名の下に先後の印だけを書く。
    const editTurn = play?.editTurn ?? "sente";
    const firstMover =
        setup.kind === "humans"
            ? editTurn === "sente"
                ? "☗"
                : "☖"
            : (play?.playerNames[editTurn] ?? (editTurn === "sente" ? "☗" : "☖"));
    const firstMoverText =
        preset && !rows
            ? t("match.setup.handicapFirstMoverMessage", { player: firstMover })
            : t("match.setup.firstMoverMessage", { player: firstMover });
    const advancedButton = (
        <Button
            type="button"
            variant="outline"
            className={cn(
                PLAY_OUTLINE_BUTTON,
                "h-9 min-h-9 gap-1.5 px-3 text-sm",
                rows && "max-[359px]:px-2",
            )}
        >
            <svg
                aria-hidden="true"
                xmlns="http://www.w3.org/2000/svg"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={rows ? "max-[359px]:hidden" : undefined}
            >
                <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
                <circle cx="12" cy="12" r="3" />
            </svg>
            {t("match.playLayout.advancedSettingsButton")}
        </Button>
    );

    return (
        <section
            aria-labelledby="play-setup-heading"
            onClickCapture={(event) => {
                // 知らせの中のボタンは、捕捉の段階で引っ込めると、押した処理が届く前に消える。
                if (!noticeRef.current?.contains(event.target as Node))
                    setDismissedMessage(message);
            }}
            onChangeCapture={() => setDismissedMessage(message)}
            className={cn(
                // 設定はこの画面の主役なので、背景付きの欄にしない（見出しと項目を、地の上に並べる）。
                // 横に倒したスマホでは 2 列に分け、1 画面に収める。
                // 高さの低い PC の窓（1280x720 など）では、行の間を詰めて 1 画面に収める。
                // 設定に Tab で移ったとき、下端に留めた開始ボタンの手前までスクロールする。
                rows
                    ? "flex flex-col landscape-phone:grid landscape-phone:grid-cols-2 landscape-phone:grid-rows-[auto_auto_1fr] landscape-phone:gap-x-4"
                    : "flex flex-col gap-4 [@media(min-height:641px)_and_(max-height:799px)]:gap-2.5 [@media(max-height:640px)]:gap-1.5 [&_:focus]:scroll-mb-14",
                className,
            )}
        >
            {/* 詳細設定への入口は、見出しの右に見える大きさで置く。 */}
            <div className="flex items-center gap-2 max-[359px]:gap-1 landscape-phone:col-span-2">
                <h1
                    id="play-setup-heading"
                    data-play-heading
                    tabIndex={-1}
                    className={cn(
                        PLAY_HEADING,
                        "outline-none",
                        rows && "text-xl",
                        // 長い見出しはスマホの幅で 2 行になるので、その 2 行が見出しの行の高さに収まる大きさにする。
                        isVsAi
                            ? "shrink-0"
                            : rows && "max-[399px]:text-base max-[399px]:leading-[18px]",
                    )}
                >
                    {setup.kind === "vs-ai"
                        ? t("match.setup.aiGameHeading")
                        : setup.kind === "humans"
                          ? t("match.setup.localMultiplayerOption")
                          : t("match.setup.watchAiGameOption")}
                </h1>
                {isVsAi && passRightsSummary}
                {/* 音の切り替えも、対局開始前に止められるよう見出しの行に置く（AI が先手なら初手から鳴る）。 */}
                <span className="ml-auto flex shrink-0 items-center gap-2">
                    {!boardVisible && <SoundToggle />}
                    {renderAdvancedSettings({
                        trigger: advancedButton,
                        open: advancedOpen,
                        onOpenChange: setAdvancedOpen,
                        startButton: advancedStartButton,
                        startNote: advancedStartNote,
                    })}
                </span>
            </div>
            {!boardVisible && play?.resumable && (
                <PlayResumeRow
                    record={play.resumable}
                    className={cn(
                        "border-y border-border",
                        rows
                            ? "mt-1 max-[359px]:mt-0 landscape-phone:col-start-2 landscape-phone:mt-0"
                            : "py-1",
                    )}
                />
            )}
            {/* 棋譜を調べたくて来た人が、最初に気づける位置に置く。行の形（スマホ）と高さの低い窓では、
                設定を 1 画面に収めるために出さない（研究ノートへはメニューから行ける）。欄に指しかけの
                対局を出すときも、同じ理由でその行に譲る。 */}
            {!rows && (boardVisible || !play?.resumable) && play?.setupFooter && (
                <div className="[@media(max-height:799px)]:hidden">{play.setupFooter}</div>
            )}

            <div className="contents landscape-phone:col-start-1 landscape-phone:row-span-2 landscape-phone:row-start-2 landscape-phone:flex landscape-phone:flex-col">
                <Segmented<PlayMatchKind>
                    label={t("match.setup.matchTypeLabel")}
                    rowLabel={rows ? t("match.setup.matchTypeShortLabel") : undefined}
                    selfExplanatory
                    options={KIND_OPTIONS.map(({ id, label }) => ({ id, label: t(label) }))}
                    value={setup.kind}
                    onChange={setup.chooseKind}
                    disabled={locked}
                />

                {isVsAi && (
                    <Segmented<SideChoice>
                        label={t("match.setup.playerSideLabel")}
                        rowLabel={rows ? t("match.setup.sideShortLabel") : undefined}
                        selfExplanatory
                        options={[
                            { id: "sente", label: t("match.setup.markedSenteOption") },
                            { id: "gote", label: t("match.setup.markedGoteOption") },
                            { id: "random", label: t("match.setup.randomSideOption") },
                        ]}
                        value={sideChoice}
                        onChange={(id) => {
                            if (id === "random") {
                                setRandomSide(true);
                                return;
                            }
                            setRandomSide(false);
                            setup.chooseSide(id);
                        }}
                        disabled={locked}
                    />
                )}

                {setup.kind === "ai-vs-ai" && (
                    <>
                        {/* AI ごとに 1 行: どの AI か・強さ・考慮時間。先後で別の時間にできる。 */}
                        {(["sente", "gote"] as const).map((side) => {
                            const ai = setup.sideAi[side];
                            const name = sideLabel(side);
                            const mark = side === "sente" ? "☗" : "☖";
                            return (
                                <div
                                    key={side}
                                    className={
                                        rows ? cn("flex", ROW_CLASS) : "flex flex-col gap-1.5"
                                    }
                                >
                                    <label
                                        htmlFor={`play-setup-ai-${side}`}
                                        className={rows ? ROW_LABEL_CLASS : FIELD_LABEL_CLASS}
                                    >
                                        {rows
                                            ? `${mark} ${name}`
                                            : t("match.setup.sideAiLabel", { mark, side: name })}
                                    </label>
                                    {/* スマホ（行の形）は幅が足りないので、AI を 1 段目、強さと時間を 2 段目に置く。 */}
                                    <div
                                        className={
                                            rows
                                                ? "grid min-w-0 flex-1 grid-cols-2 gap-1.5 landscape-phone:gap-y-0.5"
                                                : AI_ROW_CONTROLS_CLASS
                                        }
                                    >
                                        <NativeSelect
                                            id={`play-setup-ai-${side}`}
                                            value={ai.value}
                                            disabled={locked}
                                            onChange={(event) =>
                                                setup.chooseSideAi(side, event.target.value)
                                            }
                                            wrapperClassName={
                                                rows ? "col-span-2" : "min-w-0 flex-1"
                                            }
                                            className={COMPACT_SELECT_CLASS}
                                        >
                                            {!ai.option && (
                                                <option value={ai.value} disabled>
                                                    {play?.playerNames[side]}
                                                </option>
                                            )}
                                            {setup.opponentOptions.map((option) => (
                                                <option key={option.value} value={option.value}>
                                                    {option.label}
                                                </option>
                                            ))}
                                        </NativeSelect>
                                        {ai.option?.supportsLevel !== false && (
                                            <NativeSelect
                                                aria-label={t("match.setup.sideAiStrengthLabel", {
                                                    side: name,
                                                })}
                                                value={String(ai.level)}
                                                disabled={locked}
                                                onChange={(event) =>
                                                    setup.chooseSideLevel(
                                                        side,
                                                        Number(event.target.value),
                                                    )
                                                }
                                                wrapperClassName={
                                                    rows ? undefined : "w-28 shrink-0"
                                                }
                                                className={COMPACT_SELECT_CLASS}
                                            >
                                                {Array.from(
                                                    { length: SKILL_LEVEL_MAX + 1 },
                                                    (_, level) => (
                                                        // biome-ignore lint/suspicious/noArrayIndexKey: レベルそのものが並びの位置
                                                        <option key={level} value={level}>
                                                            {t("match.setup.skillLevelValue", {
                                                                level,
                                                            })}
                                                        </option>
                                                    ),
                                                )}
                                            </NativeSelect>
                                        )}
                                        <AiTimeSelect
                                            id={`play-setup-ai-time-${side}`}
                                            label={t("match.setup.sideAiTimeLabel", { side: name })}
                                            choices={AI_MATCH_TIME_CHOICES}
                                            clock={ai.clock}
                                            searchLimit={ai.searchLimit}
                                            sameAsMine={null}
                                            onChoose={(choice) =>
                                                setup.chooseSideTime(side, choice)
                                            }
                                            onCustom={() => setTimeDialog(`${side}-ai`)}
                                            onCustomLimit={(kind) => openLimitDialog(side, kind)}
                                            disabled={locked}
                                            className={
                                                rows
                                                    ? ai.option?.supportsLevel === false
                                                        ? "col-span-2"
                                                        : undefined
                                                    : AI_TIME_SELECT_WIDTH
                                            }
                                        />
                                    </div>
                                </div>
                            );
                        })}
                        {sideThreadsRow}
                        <div className={cn("flex items-center justify-end gap-2", rows && "mt-1")}>
                            {passRightsSummary}
                            <PlayTimeRulesHelp variant="text" />
                        </div>
                    </>
                )}

                {isVsAi && (
                    <div
                        className={rows ? cn("flex flex-wrap", ROW_CLASS) : "flex flex-col gap-1.5"}
                    >
                        {rows ? (
                            <label htmlFor="play-setup-opponent" className={ROW_LABEL_CLASS}>
                                {t("match.setup.opponentHeading")}
                            </label>
                        ) : (
                            <div className="flex gap-2">
                                <label htmlFor="play-setup-opponent" className="flex-1">
                                    <span className={FIELD_LABEL_CLASS}>
                                        {t("match.setup.opponentLabel")}
                                    </span>
                                </label>
                                <label
                                    htmlFor="play-setup-ai-time"
                                    className={AI_TIME_SELECT_WIDTH}
                                >
                                    <span className={FIELD_LABEL_CLASS}>
                                        {setup.aiSearchLimit.kind === "clock"
                                            ? t("match.setup.thinkTimeShortLabel")
                                            : t("match.setup.searchLimitShortLabel")}
                                    </span>
                                </label>
                            </div>
                        )}
                        <div className={AI_ROW_CONTROLS_CLASS}>
                            <NativeSelect
                                id="play-setup-opponent"
                                value={setup.opponentValue}
                                disabled={locked}
                                onChange={(event) => setup.chooseOpponent(event.target.value)}
                                wrapperClassName="min-w-0 flex-1"
                                className={COMPACT_SELECT_CLASS}
                            >
                                {/* 一覧がそろう前に先頭の別の AI を表示しない。盤の名前と同じ表示にする。 */}
                                {!setup.opponent && (
                                    <option value={setup.opponentValue} disabled>
                                        {play?.playerNames[setup.aiSide]}
                                    </option>
                                )}
                                {setup.opponentOptions.map((option) => (
                                    <option key={option.value} value={option.value}>
                                        {option.label}
                                        {option.description ? ` ・ ${option.description}` : ""}
                                        {/* 閉じた欄に名前と用途が収まるよう、スマホの幅では「ダウンロード不要」を省く
                                        （選んだ AI のダウンロードの大きさは下の注記に出る）。 */}
                                        {!rows && option.noDownloadNote
                                            ? ` ・ ${option.noDownloadNote}`
                                            : ""}
                                    </option>
                                ))}
                            </NativeSelect>
                            {!rows && aiTimeSelect(AI_TIME_SELECT_WIDTH)}
                        </div>
                    </div>
                )}

                {/* スマホの幅では、AI の考慮時間を相手の欄と同じ行に置くと相手の名前と用途が途中で切れるので、
                    次の行に分ける。 */}
                {isVsAi && rows && (
                    <div className={cn("flex", ROW_CLASS)}>
                        <label htmlFor="play-setup-ai-time" className={ROW_LABEL_CLASS}>
                            {setup.aiSearchLimit.kind === "clock"
                                ? t("match.setup.thinkTimeShortLabel")
                                : t("match.setup.searchLimitShortLabel")}
                        </label>
                        {aiTimeSelect("min-w-0 flex-1")}
                    </div>
                )}

                {isVsAi &&
                    setup.opponent?.supportsLevel !== false &&
                    (rows ? (
                        <label htmlFor="play-setup-level" className={cn("flex", ROW_CLASS)}>
                            <span className={ROW_LABEL_CLASS}>
                                {t("match.setup.strengthLabel")}
                            </span>
                            {levelSlider}
                            <span className="w-16 shrink-0 text-right text-sm tabular-nums text-wafuu-sumi">
                                {t("match.setup.skillLevelValue", { level: setup.level })}
                            </span>
                        </label>
                    ) : (
                        <div className="flex items-end gap-2">
                            <label
                                htmlFor="play-setup-level"
                                className="flex min-w-0 flex-1 flex-col gap-1.5"
                            >
                                <span
                                    // レベルは右端に寄せず「強さ」に続ける。寄せると右隣の「スレッド数」とつながって読める。
                                    className={cn("flex items-baseline gap-2", FIELD_LABEL_CLASS)}
                                >
                                    <span>{t("match.setup.strengthLabel")}</span>
                                    <span className="text-sm tabular-nums text-wafuu-sumi">
                                        {t("match.setup.skillLevelValue", { level: setup.level })}
                                    </span>
                                </span>
                                <span className="flex min-h-10 items-center gap-2 text-xs text-wafuu-sumi-light">
                                    <span aria-hidden>{t("match.setup.weakLabel")}</span>
                                    {levelSlider}
                                    <span aria-hidden>{t("match.setup.strongLabel")}</span>
                                </span>
                            </label>
                            <div className={cn("flex flex-col gap-1.5", AI_TIME_SELECT_WIDTH)}>
                                <label htmlFor="play-setup-threads" className={FIELD_LABEL_CLASS}>
                                    {t("match.setup.threadsSelectLabel")}
                                </label>
                                {aiThreadsSelect()}
                            </div>
                        </div>
                    ))}

                {isVsAi && !threadsBesideLevel && threadsRow}
            </div>

            <div className="contents landscape-phone:col-start-2 landscape-phone:row-start-3 landscape-phone:flex landscape-phone:flex-col">
                {isVsAi && (
                    <Segmented
                        label={t("match.setup.playerTimeLabel")}
                        rowLabel={rows ? t("match.setup.playerTimeShortLabel") : undefined}
                        labelAddon={<PlayTimeRulesHelp />}
                        wrapLabels
                        options={timeOptions(MY_TIME_CHOICES, setup.myTimeId, setup.myClock)}
                        value={setup.myTimeId ?? CUSTOM_TIME_ID}
                        onChange={(id) => {
                            if (id === CUSTOM_TIME_ID) {
                                setTimeDialog("my");
                                return;
                            }
                            const choice = MY_TIME_CHOICES.find((item) => item.id === id);
                            if (choice) setup.chooseMyTime(choice);
                        }}
                        disabled={locked}
                    />
                )}

                {setup.kind === "humans" && (
                    <Segmented
                        label={t("match.setup.sharedTimeLabel")}
                        rowLabel={rows ? t("match.setup.sharedTimeShortLabel") : undefined}
                        labelAddon={<PlayTimeRulesHelp />}
                        wrapLabels
                        options={timeOptions(
                            MY_TIME_CHOICES,
                            setup.bothTimeId,
                            isSameClock(setup.clocks.sente, setup.clocks.gote)
                                ? setup.clocks.sente
                                : null,
                        )}
                        value={setup.bothTimeId ?? CUSTOM_TIME_ID}
                        onChange={(id) => {
                            if (id === CUSTOM_TIME_ID) {
                                setTimeDialog("both");
                                return;
                            }
                            const choice = MY_TIME_CHOICES.find((item) => item.id === id);
                            if (choice) setup.chooseBothTime(choice);
                        }}
                        disabled={locked}
                    />
                )}

                <div className={rows ? cn("flex", ROW_CLASS) : "flex flex-col gap-1.5"}>
                    <div
                        className={
                            rows ? ROW_LABEL_CLASS : "flex items-baseline justify-between gap-2"
                        }
                    >
                        <label
                            htmlFor="play-setup-start-position"
                            className={rows ? undefined : FIELD_LABEL_CLASS}
                        >
                            {t("match.setup.startPositionLabel")}
                        </label>
                        {play?.isCustomStart &&
                            (rows ? (
                                <span className="block" title={firstMoverText}>
                                    <span aria-hidden>
                                        {t("match.setup.firstMoverShortLabel", {
                                            mark: editTurn === "sente" ? "☗" : "☖",
                                        })}
                                    </span>
                                    <span className="sr-only">{firstMoverText}</span>
                                </span>
                            ) : (
                                <span className="text-xs text-wafuu-sumi-light">
                                    {firstMoverText}
                                </span>
                            ))}
                    </div>
                    <div className={rows ? "contents" : "flex items-center gap-2"}>
                        <NativeSelect
                            id="play-setup-start-position"
                            value={startValue}
                            disabled={locked}
                            onChange={(event) => handleStartPositionChange(event.target.value)}
                            wrapperClassName="min-w-0 flex-1"
                            className="min-h-10 text-sm"
                        >
                            <option value="hirate">{t("match.setup.hirateOption")}</option>
                            {START_POSITIONS.map((item) => (
                                <option key={item.id} value={item.id}>
                                    {t(item.labelId)}
                                </option>
                            ))}
                            {startValue === "custom" && (
                                <option value="custom">
                                    {t("match.startPosition.customLabel")}
                                </option>
                            )}
                            <option value="edit">{t("match.setup.editBoardOption")}</option>
                        </NativeSelect>
                        {startValue === "custom" && (
                            <Button
                                type="button"
                                variant="outline"
                                className={cn(
                                    "shrink-0 px-3",
                                    rows && "px-2 text-xs",
                                    PLAY_OUTLINE_BUTTON,
                                )}
                                disabled={locked}
                                onClick={() => play?.openPositionEditor()}
                            >
                                {t("match.positionEditor.fixPositionButton")}
                            </Button>
                        )}
                    </div>
                </div>

                {/* 行の形では、開始ボタンを欄の下端（親指の届く位置）に置き、注記はそのすぐ上に添える。
                    間の空きはマージンではなく伸びる要素で取る（欄の高さは呼び出し側が決める）。 */}
                {rows && <div aria-hidden className="flex-1" />}
                {rows ? (
                    <div className="sticky bottom-0 z-10 flex flex-col gap-1 bg-background pt-2 [@media(max-height:640px)]:gap-0.5 [@media(max-height:640px)]:pt-0">
                        {noteSlot}
                        {startButton}
                    </div>
                ) : (
                    <>
                        <div className="sticky bottom-0 z-10 bg-background">{startButton}</div>
                        {/* 開始ボタンの下に置く（ボタンを下端に留めるために、同じ並びの別の要素にしている）。 */}
                        {noteSlot}
                    </>
                )}
            </div>
            <PlayTimeDialog
                open={timeDialogOpen}
                onOpenChange={setTimeDialogOpen}
                kind={isAiDialog ? "ai" : "player"}
                title={timeDialogTitle}
                mainMs={dialogClock.mainMs}
                byoyomiMs={dialogClock.byoyomiMs}
                incrementMs={dialogClock.incrementMs}
                currentText={currentTimeText}
                onApply={(choice) => {
                    if (timeDialog === "ai") setup.chooseAiTime(choice);
                    else if (timeDialog === "sente-ai") setup.chooseSideTime("sente", choice);
                    else if (timeDialog === "gote-ai") setup.chooseSideTime("gote", choice);
                    else if (timeDialog === "my") setup.chooseMyTime(choice);
                    else setup.chooseBothTime(choice);
                }}
            />
            <PlaySearchLimitDialog
                open={limitDialogOpen}
                onOpenChange={setLimitDialogOpen}
                kind={limitDialog.kind}
                title={limitDialogTitle}
                current={
                    limitDialog.target === "ai"
                        ? setup.aiSearchLimit
                        : setup.sideAi[limitDialog.target].searchLimit
                }
                currentText={aiLimitText(limitDialog.target)}
                onApply={(limit) => {
                    if (limitDialog.target === "ai") setup.chooseAiSearchLimit(limit);
                    else setup.chooseSideSearchLimit(limitDialog.target, limit);
                }}
            />
        </section>
    );
}
