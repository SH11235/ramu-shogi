/**
 * 対局画面の詳細設定。ふだんは触らないものをここに集める:
 * 先後それぞれの時間（端数のある時間も。AI は読む量とスレッド数も）、AI の読みの表示、変則ルール、評価関数、
 * 盤の表示。1 画面で全部に届くよう、タブで分ける。
 *
 * PC ではダイアログ、スマホでは下から出るシートの中に置く。ここで変えた内容は、設定の欄にもそのまま出る。
 */

import type { Player } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { type SimpleMessageId, t } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";
import { useId, useRef, useState } from "react";
import { BOARD_PATTERN_OPTIONS, type BoardPattern } from "../../board-appearance";
import { NativeSelect } from "../../native-select";
import { MoveNotationSelect } from "../components/MoveNotationSelect";
import { PassRightsSettingsDialog } from "../components/PassRightsSettingsDialog";
import { TabHeader } from "../components/TabHeader";
import { useMatchSettings } from "../contexts/MatchSettingsContext";
import { useMatchState } from "../contexts/MatchStateContext";
import {
    BOARD_PATTERN_LABEL,
    CANDIDATE_ARROW_HINT,
    CANDIDATE_ARROW_LABEL,
    CANDIDATE_ARROW_OPTIONS,
    candidateArrowOption,
    DISPLAY_TOGGLE_CHECKBOX_CLASS,
    DISPLAY_TOGGLE_LABELS,
    type DisplayToggleKey,
    SQUARE_NOTATION_LABEL,
    SQUARE_NOTATION_OPTIONS,
    withCandidateArrowOption,
} from "../displaySettingsFields";
import { useBoardPattern } from "../hooks/useBoardPattern";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { useShogiMatchConfig } from "../ShogiMatchContext";
import type { DisplaySettings, EngineSearchLimit } from "../types";
import { HINT_MULTI_PV_CHOICES } from "../utils/hintSettings";
import {
    type FixedSearchLimit,
    formatSearchLimit,
    parseSearchLimitInput,
    SEARCH_LIMIT_DEFAULTS,
} from "../utils/searchLimits";
import { buildThreadOptions, clampThreads, threadCapOf } from "../utils/threadOptions";
import { PLAY_OUTLINE_BUTTON } from "./playStyles";
import { usePlaySetup } from "./usePlaySetup";

const DISPLAY_TOGGLES: Array<{ key: DisplayToggleKey; labelId?: SimpleMessageId }> = [
    { key: "showBoardLabels" },
    { key: "highlightLastMove" },
    { key: "showMoveTargets" },
    // 対局中は効かないので、対局の設定では効く場面を添える
    { key: "enableWheelNavigation", labelId: "match.advancedSettings.replayWheelLabel" },
];

const MAX_SECONDS = 86_400;

/** 1 日の秒数を分で書いた上限。 */
const MAX_MINUTES = MAX_SECONDS / 60;

/**
 * ダイアログの題 (`SECTION_TITLE_CLASS`) と同じ明朝で、題より一段小さくした節の見出し。
 */
const GROUP_TITLE_CLASS = "font-display text-base font-semibold leading-snug text-wafuu-sumi";

const SUBGRID_ROW_CLASS = "col-span-2 grid grid-cols-subgrid";

type SettingsTab = Player | "engine" | "board" | "developer";

/**
 * 1 つのタブの中身。全体を「ラベル | 入力欄」の 2 列の格子にし、各行は subgrid で同じ列に乗せて入力欄の左端を
 * そろえる。横に倒したスマホでは、この組を左右に 2 つ並べる。
 * 選んでいないタブも見えないまま同じ升に重ね、一番高いタブの高さを取っておく（タブを替えても箱の大きさと
 * 「閉じる」の場所が変わらない）。
 */
function Panel({
    label,
    selected,
    children,
}: {
    label: string;
    selected: boolean;
    children: ReactNode;
}): ReactElement {
    return (
        <div
            role="tabpanel"
            aria-label={label}
            className={cn(
                "col-start-1 row-start-1 grid grid-cols-[max-content_minmax(0,1fr)] content-start gap-x-3 gap-y-2 [@media(max-height:600px)]:gap-y-1 landscape-phone:grid-cols-[max-content_minmax(0,1fr)_max-content_minmax(0,1fr)]",
                !selected && "invisible",
            )}
        >
            {children}
        </div>
    );
}

/**
 * 格子の 1 行。左の列にラベル、右の列に入力欄と単位を置く。入力欄には `id` を渡してラベルと結び、
 * 単位はラベルの外に出るので `unitId` を aria-describedby に入れて読み上げに残す。
 */
function FieldRow({
    label,
    unit,
    title,
    children,
}: {
    label: string;
    unit?: string;
    title?: string;
    children: (id: string, unitId: string | undefined) => ReactNode;
}): ReactElement {
    const id = useId();
    const unitId = `${id}-unit`;
    return (
        <div className={cn(SUBGRID_ROW_CLASS, "items-center text-sm")} title={title}>
            <label htmlFor={id}>{label}</label>
            <div className="flex min-w-0 items-center gap-1.5">
                {children(id, unit ? unitId : undefined)}
                {unit && <span id={unitId}>{unit}</span>}
            </div>
        </div>
    );
}

/** 選択欄は右の列の幅まで広げ、英語などの長い選択肢を切らない。 */
const SELECT_WRAPPER_CLASS = "w-full";

const NUMBER_INPUT_CLASS =
    "h-10 w-20 rounded-md border border-border bg-background px-2 text-right text-sm tabular-nums text-wafuu-sumi focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

const ROW_BUTTON_CLASS = cn(
    "col-span-2 flex min-h-10 w-full items-center justify-between gap-3 rounded-md border px-3 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
    PLAY_OUTLINE_BUTTON,
);

type SearchKind = EngineSearchLimit["kind"];

const SEARCH_KIND_OPTIONS: Array<{ id: SearchKind; label: SimpleMessageId }> = [
    { id: "clock", label: "match.advancedSettings.clockLimitOption" },
    { id: "nodes", label: "match.advancedSettings.nodeLimitOption" },
    { id: "depth", label: "match.advancedSettings.depthLimitOption" },
];

const searchValueOf = (limit: FixedSearchLimit): number =>
    limit.kind === "nodes" ? limit.nodes : limit.depth;

/**
 * ノード数・深さの数を入れる欄。打っている途中の文字は手元に持ち、正しい数になったときだけ保存する
 * （空や範囲外のまま離れても、保存してある数は変わらない）。
 */
function SearchLimitInput({
    limit,
    disabled,
    onChange,
}: {
    limit: FixedSearchLimit;
    disabled: boolean;
    onChange: (limit: FixedSearchLimit) => void;
}): ReactElement {
    const kind = limit.kind;
    const saved = searchValueOf(limit);
    const hintId = useId();
    // 打っている文字は、どの保存値の上で打ったかと組で持つ。設定の欄や別のタブから保存値が変わったら、
    // 古い下書きを捨てて新しい値を見せる（下書きのまま打ち続けて、新しい値を上書きしないように）。
    const [draft, setDraft] = useState<{ text: string; base: number } | null>(null);
    // 隠すだけだと、保存値が元の数に戻ったときに古い下書きが生き返るので、その場で捨てる。
    const stale = draft !== null && (draft.base !== saved || disabled);
    if (stale) setDraft(null);
    const text = draft && !stale ? draft.text : String(saved);
    const { error } = parseSearchLimitInput(text, kind);
    return (
        <>
            <FieldRow
                label={
                    kind === "nodes"
                        ? t("match.advancedSettings.nodeLimitLabel")
                        : t("match.advancedSettings.depthLimitLabel")
                }
                unit={kind === "nodes" ? t("match.advancedSettings.nodeUnit") : undefined}
            >
                {(id, unitId) => (
                    <input
                        id={id}
                        type="text"
                        inputMode="numeric"
                        value={text}
                        disabled={disabled}
                        aria-invalid={error !== null}
                        aria-describedby={unitId ? `${unitId} ${hintId}` : hintId}
                        onChange={(event) => {
                            const parsed = parseSearchLimitInput(event.target.value, kind);
                            setDraft({
                                text: event.target.value,
                                base: parsed.limit ? searchValueOf(parsed.limit) : saved,
                            });
                            if (parsed.limit) onChange(parsed.limit);
                        }}
                        onBlur={() => setDraft(null)}
                        className={cn(NUMBER_INPUT_CLASS, kind === "nodes" && "w-32")}
                    />
                )}
            </FieldRow>
            <div className={SUBGRID_ROW_CLASS}>
                <p
                    id={hintId}
                    aria-live="polite"
                    className={cn(
                        "col-start-2 text-xs",
                        error ? "text-destructive" : "text-wafuu-sumi-light",
                    )}
                >
                    {error ??
                        t("match.advancedSettings.fixedSearchHelp", {
                            limit: formatSearchLimit(limit) ?? "",
                            kind,
                        })}
                </p>
            </div>
        </>
    );
}

interface PlayAdvancedSettingsProps {
    onDisplaySettingsChange: (settings: DisplaySettings) => void;
    onOpenAbout: () => void;
    /** 開発モードで「開発者向け」に添える部品（エンジンのログ・再試行など）。 */
    devTools?: ReactNode;
}

export function PlayAdvancedSettings({
    onDisplaySettingsChange,
    onOpenAbout,
    devTools,
}: PlayAdvancedSettingsProps): ReactElement {
    const [tab, setTab] = useState<SettingsTab>("sente");
    const [boardPattern, setBoardPattern] = useBoardPattern();
    const setup = usePlaySetup();
    const {
        sides,
        timeSettings,
        onTimeSettingsChange,
        passRightsSettings,
        onPassRightsSettingsChange,
        settingsLocked: matchLocked,
        isDevMode,
        engineThreads,
        onEngineThreadsChange,
        engineSearchLimits,
        onEngineSearchLimitsChange,
        onOpenNnueManager,
        onOpenEngineManager,
        engineOptions,
    } = useMatchSettings();
    const { displaySettings } = useMatchState();
    const { play } = useShogiMatchConfig();
    // 対局中に加えて、対局を始める準備の間・前の対局を片付けている間も、設定を変えさせない。
    const settingsLocked = matchLocked || play?.busy === true;
    // スマホ幅では右の列に「Auto (recommended: 8)」が入らないので、設定の欄と同じ短い書き方にする。
    const compactThreadOptions = useMediaQuery("(max-width: 439px)");
    const passRightsButtonRef = useRef<HTMLButtonElement>(null);
    const [isPassRightsOpen, setIsPassRightsOpen] = useState(false);

    const sideName = (side: Player): string => {
        const mark =
            side === "sente"
                ? t("match.advancedSettings.markedSenteLabel")
                : t("match.advancedSettings.markedGoteLabel");
        if (setup.kind === "vs-ai") {
            return t("match.advancedSettings.sideAndRoleLabel", {
                side: mark,
                role: sides[side].role,
            });
        }
        return mark;
    };

    const setSeconds = (
        side: Player,
        field: "mainMs" | "byoyomiMs" | "incrementMs",
        raw: string,
    ) => {
        const parsed = Number(raw);
        if (Number.isNaN(parsed) || parsed < 0) return;
        const seconds = Math.min(Math.floor(parsed), MAX_SECONDS);
        // 秒読みと加算はどちらか一方の決まり。片方に秒を入れたら、もう片方は 0 にする。
        const exclusive =
            seconds > 0 && field === "byoyomiMs"
                ? { incrementMs: 0 }
                : seconds > 0 && field === "incrementMs"
                  ? { byoyomiMs: 0 }
                  : {};
        onTimeSettingsChange({
            ...timeSettings,
            [side]: { ...timeSettings[side], ...exclusive, [field]: seconds * 1000 },
        });
    };

    const setMainTime = (side: Player, part: "minutes" | "seconds", raw: string) => {
        const parsed = Math.floor(Number(raw));
        if (Number.isNaN(parsed) || parsed < 0) return;
        const current = Math.floor(timeSettings[side].mainMs / 1000);
        const total =
            part === "minutes"
                ? Math.min(parsed, MAX_MINUTES) * 60 + (current % 60)
                : Math.floor(current / 60) * 60 + Math.min(parsed, 59);
        setSeconds(side, "mainMs", String(total));
    };

    const setSearchKind = (side: Player, kind: SearchKind) => {
        if (kind === engineSearchLimits[side].kind) return;
        const limit: EngineSearchLimit =
            kind === "clock"
                ? { kind }
                : kind === "nodes"
                  ? { kind, nodes: SEARCH_LIMIT_DEFAULTS.nodes }
                  : { kind, depth: SEARCH_LIMIT_DEFAULTS.depth };
        onEngineSearchLimitsChange({ ...engineSearchLimits, [side]: limit });
    };

    const tabs: Array<{ id: SettingsTab; label: string }> = [
        { id: "sente", label: t("match.advancedSettings.markedSenteLabel") },
        { id: "gote", label: t("match.advancedSettings.markedGoteLabel") },
        { id: "engine", label: t("match.advancedSettings.engineAndRulesTab") },
        { id: "board", label: t("match.advancedSettings.boardHeading") },
        ...(isDevMode && devTools
            ? [{ id: "developer" as const, label: t("match.advancedSettings.developerHeading") }]
            : []),
    ];
    const labelOf = (id: SettingsTab) => tabs.find((item) => item.id === id)?.label ?? "";

    return (
        // 高さの低いスマホでは、シートの中の余白を詰めて、一番高いタブまで送らずに収める。
        <div className="flex flex-col gap-3 text-wafuu-sumi max-md:[@media(max-height:700px)]:-my-3 [@media(max-height:600px)]:-my-3 [@media(max-height:600px)]:gap-2">
            <TabHeader
                tabs={tabs}
                activeTab={tab}
                onChange={setTab}
                className="max-[359px]:[&_button]:text-xs"
            />
            <div className="grid">
                {(["sente", "gote"] as const).map((side) => {
                    const clock = timeSettings[side];
                    const isAi = sides[side].role === "engine";
                    const searchLimit = engineSearchLimits[side];
                    // ノード数・深さで読む AI は時計を使わないので、秒の欄の代わりに数の欄を出す。
                    const fixedSearch = isAi && searchLimit.kind !== "clock" ? searchLimit : null;
                    const inputsDisabled = settingsLocked || !clock.enabled;
                    return (
                        <Panel key={side} label={labelOf(side)} selected={tab === side}>
                            {/* contents にして欄の行も外側の格子に乗せる (fieldset 自身は subgrid にできない)。 */}
                            <fieldset className="contents">
                                <legend className="sr-only">
                                    {isAi
                                        ? t("match.advancedSettings.sideTimeAndSearchLabel", {
                                              side: sideName(side),
                                          })
                                        : t("match.advancedSettings.sideTimeLabel", {
                                              side: sideName(side),
                                          })}
                                </legend>
                                <div className="col-span-full flex flex-wrap items-baseline justify-between gap-x-3">
                                    <h3 className={GROUP_TITLE_CLASS}>
                                        {isAi
                                            ? t("match.advancedSettings.timeAndSearchHeading")
                                            : t("match.advancedSettings.exactTimeHeading")}
                                    </h3>
                                    <span aria-hidden className="text-xs text-wafuu-sumi-light">
                                        {sideName(side)}
                                    </span>
                                </div>
                                {/* AI は必ず考慮時間か読む量を持つ。人は時間無制限にできる。 */}
                                {!isAi && (
                                    <label className="col-span-2 flex min-h-10 items-center gap-2.5 text-sm">
                                        <input
                                            type="checkbox"
                                            checked={clock.enabled}
                                            disabled={settingsLocked}
                                            onChange={(event) =>
                                                onTimeSettingsChange({
                                                    ...timeSettings,
                                                    [side]: {
                                                        ...clock,
                                                        enabled: event.target.checked,
                                                    },
                                                })
                                            }
                                            className="h-4 w-4 accent-wafuu-shu"
                                        />
                                        {t("match.advancedSettings.timedLabel")}
                                    </label>
                                )}
                                {isAi && (
                                    <FieldRow label={t("match.advancedSettings.searchModeLabel")}>
                                        {(id) => (
                                            <NativeSelect
                                                id={id}
                                                value={searchLimit.kind}
                                                disabled={settingsLocked}
                                                onChange={(event) =>
                                                    setSearchKind(
                                                        side,
                                                        event.target.value as SearchKind,
                                                    )
                                                }
                                                wrapperClassName={SELECT_WRAPPER_CLASS}
                                                className="min-h-10 text-sm"
                                            >
                                                {SEARCH_KIND_OPTIONS.map((option) => (
                                                    <option key={option.id} value={option.id}>
                                                        {t(option.label)}
                                                    </option>
                                                ))}
                                            </NativeSelect>
                                        )}
                                    </FieldRow>
                                )}
                                {fixedSearch ? (
                                    <SearchLimitInput
                                        key={fixedSearch.kind}
                                        limit={fixedSearch}
                                        disabled={settingsLocked}
                                        onChange={(limit) =>
                                            onEngineSearchLimitsChange({
                                                ...engineSearchLimits,
                                                [side]: limit,
                                            })
                                        }
                                    />
                                ) : (
                                    <>
                                        <FieldRow label={t("match.advancedSettings.mainTimeLabel")}>
                                            {(id) => (
                                                <>
                                                    <input
                                                        id={id}
                                                        aria-label={t(
                                                            "match.advancedSettings.mainTimeMinutesLabel",
                                                        )}
                                                        type="number"
                                                        inputMode="numeric"
                                                        min={0}
                                                        max={MAX_MINUTES}
                                                        value={Math.floor(clock.mainMs / 60_000)}
                                                        disabled={inputsDisabled}
                                                        onChange={(event) =>
                                                            setMainTime(
                                                                side,
                                                                "minutes",
                                                                event.target.value,
                                                            )
                                                        }
                                                        className={cn(NUMBER_INPUT_CLASS, "w-14")}
                                                    />
                                                    <span>{t("match.timeDialog.minuteUnit")}</span>
                                                    <input
                                                        aria-label={t(
                                                            "match.advancedSettings.mainTimeSecondsLabel",
                                                        )}
                                                        type="number"
                                                        inputMode="numeric"
                                                        min={0}
                                                        max={59}
                                                        value={Math.floor(clock.mainMs / 1000) % 60}
                                                        disabled={inputsDisabled}
                                                        onChange={(event) =>
                                                            setMainTime(
                                                                side,
                                                                "seconds",
                                                                event.target.value,
                                                            )
                                                        }
                                                        className={cn(NUMBER_INPUT_CLASS, "w-14")}
                                                    />
                                                    <span>
                                                        {t("match.advancedSettings.secondUnit")}
                                                    </span>
                                                </>
                                            )}
                                        </FieldRow>
                                        <FieldRow
                                            label={t("match.advancedSettings.byoyomiLabel")}
                                            unit={t("match.advancedSettings.secondUnit")}
                                        >
                                            {(id, unitId) => (
                                                <input
                                                    id={id}
                                                    type="number"
                                                    inputMode="numeric"
                                                    min={0}
                                                    max={MAX_SECONDS}
                                                    value={Math.floor(clock.byoyomiMs / 1000)}
                                                    disabled={inputsDisabled}
                                                    onChange={(event) =>
                                                        setSeconds(
                                                            side,
                                                            "byoyomiMs",
                                                            event.target.value,
                                                        )
                                                    }
                                                    aria-describedby={unitId}
                                                    className={NUMBER_INPUT_CLASS}
                                                />
                                            )}
                                        </FieldRow>
                                        <FieldRow
                                            label={t("match.advancedSettings.incrementLabel")}
                                            unit={t("match.advancedSettings.secondUnit")}
                                        >
                                            {(id, unitId) => (
                                                <input
                                                    id={id}
                                                    type="number"
                                                    inputMode="numeric"
                                                    min={0}
                                                    max={MAX_SECONDS}
                                                    value={Math.floor(clock.incrementMs / 1000)}
                                                    disabled={inputsDisabled}
                                                    onChange={(event) =>
                                                        setSeconds(
                                                            side,
                                                            "incrementMs",
                                                            event.target.value,
                                                        )
                                                    }
                                                    aria-describedby={unitId}
                                                    className={NUMBER_INPUT_CLASS}
                                                />
                                            )}
                                        </FieldRow>
                                    </>
                                )}
                                {isAi && (
                                    <FieldRow label={t("match.setup.threadsSelectLabel")}>
                                        {(id) => (
                                            <NativeSelect
                                                id={id}
                                                value={String(
                                                    clampThreads(
                                                        engineThreads[side],
                                                        threadCapOf(engineOptions, [
                                                            sides[side].engineId,
                                                        ]),
                                                    ),
                                                )}
                                                disabled={settingsLocked}
                                                onChange={(event) =>
                                                    onEngineThreadsChange({
                                                        ...engineThreads,
                                                        [side]: Number(event.target.value),
                                                    })
                                                }
                                                wrapperClassName={SELECT_WRAPPER_CLASS}
                                                className="min-h-10 text-sm"
                                            >
                                                {buildThreadOptions({
                                                    compact: compactThreadOptions,
                                                    maxThreads: threadCapOf(engineOptions, [
                                                        sides[side].engineId,
                                                    ]),
                                                }).map((option) => (
                                                    <option key={option.value} value={option.value}>
                                                        {option.label}
                                                    </option>
                                                ))}
                                            </NativeSelect>
                                        )}
                                    </FieldRow>
                                )}
                            </fieldset>
                        </Panel>
                    );
                })}

                <Panel label={labelOf("engine")} selected={tab === "engine"}>
                    {(sides.sente.role === "engine" || sides.gote.role === "engine") && (
                        <label className="col-span-2 flex min-h-10 cursor-pointer items-center gap-2.5 text-sm">
                            <input
                                type="checkbox"
                                checked={displaySettings.showEngineReading}
                                onChange={(event) =>
                                    onDisplaySettingsChange({
                                        ...displaySettings,
                                        showEngineReading: event.target.checked,
                                    })
                                }
                                className="h-4 w-4 accent-wafuu-shu"
                            />
                            {t("match.advancedSettings.showEngineReadingLabel")}
                        </label>
                    )}

                    <button
                        data-usage-action="play.pass_rights"
                        ref={passRightsButtonRef}
                        type="button"
                        disabled={settingsLocked}
                        onClick={() => setIsPassRightsOpen(true)}
                        className={ROW_BUTTON_CLASS}
                    >
                        <span>{t("match.advancedSettings.passRightsLabel")}</span>
                        <span className="text-xs text-wafuu-sumi-light">
                            {passRightsSettings.enabled
                                ? t("match.advancedSettings.passRightsEnabledLabel", {
                                      sente: passRightsSettings.senteInitialCount,
                                      gote: passRightsSettings.goteInitialCount,
                                  })
                                : t("match.advancedSettings.passRightsDisabledLabel")}
                        </span>
                    </button>
                    <button
                        data-usage-action="play.nnue_manager"
                        type="button"
                        onClick={onOpenNnueManager}
                        className={ROW_BUTTON_CLASS}
                    >
                        <span>{t("match.advancedSettings.evaluationModelLabel")}</span>
                        <span aria-hidden className="text-wafuu-sumi-light">
                            ›
                        </span>
                    </button>
                    {onOpenEngineManager && (
                        <button
                            data-usage-action="play.engine_manager"
                            type="button"
                            onClick={onOpenEngineManager}
                            className={ROW_BUTTON_CLASS}
                        >
                            <span>{t("match.advancedSettings.manageEnginesButton")}</span>
                            <span aria-hidden className="text-wafuu-sumi-light">
                                ›
                            </span>
                        </button>
                    )}
                    {play && (
                        <FieldRow label={t("match.advancedSettings.hintCandidateCountLabel")}>
                            {(id) => (
                                <NativeSelect
                                    id={id}
                                    value={String(play.hintMultiPv)}
                                    onChange={(event) =>
                                        play.setHintMultiPv(Number(event.target.value))
                                    }
                                    wrapperClassName={SELECT_WRAPPER_CLASS}
                                    className="min-h-10 text-sm"
                                >
                                    {HINT_MULTI_PV_CHOICES.map((count) => (
                                        <option key={count} value={count}>
                                            {count}
                                        </option>
                                    ))}
                                </NativeSelect>
                            )}
                        </FieldRow>
                    )}
                    <button type="button" onClick={onOpenAbout} className={ROW_BUTTON_CLASS}>
                        <span>{t("match.matchLayout.aboutButton")}</span>
                        <span aria-hidden className="text-wafuu-sumi-light">
                            ›
                        </span>
                    </button>
                </Panel>

                <Panel label={labelOf("board")} selected={tab === "board"}>
                    <FieldRow label={t("match.displaySettings.moveNotationLabel")}>
                        {(id) => <MoveNotationSelect id={id} />}
                    </FieldRow>
                    <FieldRow label={t(SQUARE_NOTATION_LABEL)}>
                        {(id) => (
                            <NativeSelect
                                id={id}
                                value={displaySettings.squareNotation}
                                onChange={(event) =>
                                    onDisplaySettingsChange({
                                        ...displaySettings,
                                        squareNotation: event.target
                                            .value as DisplaySettings["squareNotation"],
                                    })
                                }
                                wrapperClassName={SELECT_WRAPPER_CLASS}
                                className="min-h-10 text-sm"
                            >
                                {SQUARE_NOTATION_OPTIONS.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                        {t(opt.label)}
                                    </option>
                                ))}
                            </NativeSelect>
                        )}
                    </FieldRow>
                    <FieldRow label={t(BOARD_PATTERN_LABEL)}>
                        {(id) => (
                            <NativeSelect
                                id={id}
                                value={boardPattern}
                                onChange={(event) =>
                                    setBoardPattern(event.target.value as BoardPattern)
                                }
                                wrapperClassName={SELECT_WRAPPER_CLASS}
                                className="min-h-10 text-sm"
                            >
                                {BOARD_PATTERN_OPTIONS.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                        {opt.label}
                                    </option>
                                ))}
                            </NativeSelect>
                        )}
                    </FieldRow>
                    <FieldRow label={t(CANDIDATE_ARROW_LABEL)} title={t(CANDIDATE_ARROW_HINT)}>
                        {(id) => (
                            <NativeSelect
                                id={id}
                                value={candidateArrowOption(displaySettings)}
                                onChange={(event) =>
                                    onDisplaySettingsChange(
                                        withCandidateArrowOption(
                                            displaySettings,
                                            event.target.value,
                                        ),
                                    )
                                }
                                wrapperClassName={SELECT_WRAPPER_CLASS}
                                className="min-h-10 text-sm"
                            >
                                {CANDIDATE_ARROW_OPTIONS.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                        {t(opt.label)}
                                    </option>
                                ))}
                            </NativeSelect>
                        )}
                    </FieldRow>
                    {DISPLAY_TOGGLES.map(({ key, labelId }) => (
                        <label
                            key={key}
                            className="col-span-2 flex min-h-8 cursor-pointer items-center gap-2.5 text-sm"
                        >
                            <input
                                type="checkbox"
                                checked={displaySettings[key] === true}
                                onChange={(event) =>
                                    onDisplaySettingsChange({
                                        ...displaySettings,
                                        [key]: event.target.checked,
                                    })
                                }
                                className={DISPLAY_TOGGLE_CHECKBOX_CLASS}
                            />
                            {t(labelId ?? DISPLAY_TOGGLE_LABELS[key])}
                        </label>
                    ))}
                </Panel>

                {/* 記録が並ぶ分だけ伸びるので、ほかのタブの高さに数えないよう、選んだときだけ描く。 */}
                {tab === "developer" && (
                    <Panel label={labelOf("developer")} selected>
                        <div className="col-span-full">{devTools}</div>
                    </Panel>
                )}
            </div>

            <PassRightsSettingsDialog
                open={isPassRightsOpen}
                onOpenChange={(open) => {
                    setIsPassRightsOpen(open);
                    // 閉じたら、開いたボタンへフォーカスを戻す（ダイアログの中のダイアログ）。
                    if (!open) requestAnimationFrame(() => passRightsButtonRef.current?.focus());
                }}
                passRightsSettings={passRightsSettings}
                onChange={onPassRightsSettingsChange}
                settingsLocked={settingsLocked}
            />
        </div>
    );
}
