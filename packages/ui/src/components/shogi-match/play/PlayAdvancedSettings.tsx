/**
 * 対局画面の詳細設定。ふだんは触らないものをここに集める:
 * 時間を秒で指定（AI は読む量も）、先後別のスレッド数、AI の読みの表示、変則ルール、評価関数、盤の表示。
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
import { PassRightsSettingsDialog } from "../components/PassRightsSettingsDialog";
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
    // 対局中は効かないので、対局の設定では効く場面を添える
    { key: "enableWheelNavigation", labelId: "match.advancedSettings.replayWheelLabel" },
];

const MAX_SECONDS = 86_400;

/**
 * ダイアログの題 (`SECTION_TITLE_CLASS`) と同じ明朝で、題より一段小さくした節の見出し。
 */
const GROUP_TITLE_CLASS = "font-display text-base font-semibold leading-snug text-wafuu-sumi";

/**
 * 全体を「ラベル | 入力欄」の 2 列の格子にし、各節・各行は subgrid で同じ列に乗せる。
 * ラベルの列は一番長いラベルの幅になり、節をまたいでも入力欄の左端がそろう。
 */
const FORM_GRID_CLASS = "grid grid-cols-[max-content_minmax(0,1fr)] gap-x-3";

const SUBGRID_ROW_CLASS = "col-span-full grid grid-cols-subgrid";

function Group({ title, children }: { title: string; children: ReactNode }): ReactElement {
    return (
        <section
            className={cn(
                SUBGRID_ROW_CLASS,
                "gap-y-2.5 border-t border-border pt-4 first:border-t-0 first:pt-0",
            )}
        >
            <h3 className={cn("col-span-full", GROUP_TITLE_CLASS)}>{title}</h3>
            {children}
        </section>
    );
}

/** 格子の 1 行。左の列にラベル、右の列に入力欄 (と単位) を置く。入力欄には `id` を渡してラベルと結ぶ。 */
function FieldRow({
    label,
    title,
    children,
}: {
    label: string;
    title?: string;
    children: (id: string) => ReactNode;
}): ReactElement {
    const id = useId();
    return (
        <div className={cn(SUBGRID_ROW_CLASS, "items-center text-sm")} title={title}>
            <label htmlFor={id}>{label}</label>
            <div className="flex min-w-0 items-center gap-1.5">{children(id)}</div>
        </div>
    );
}

/** 選択欄は右の列の幅まで広げ、英語などの長い選択肢を切らない。 */
const SELECT_WRAPPER_CLASS = "w-full max-w-60";

const NUMBER_INPUT_CLASS =
    "h-10 w-20 rounded-md border border-border bg-background px-2 text-right text-sm tabular-nums text-wafuu-sumi focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

const ROW_BUTTON_CLASS = cn(
    "col-span-full flex min-h-10 w-full items-center justify-between gap-3 rounded-md border px-3 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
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
            >
                {(id) => (
                    <>
                        <input
                            id={id}
                            type="text"
                            inputMode="numeric"
                            value={text}
                            disabled={disabled}
                            aria-invalid={error !== null}
                            aria-describedby={hintId}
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
                        {kind === "nodes" && t("match.advancedSettings.nodeUnit")}
                    </>
                )}
            </FieldRow>
            <p
                id={hintId}
                aria-live="polite"
                className={cn(
                    "col-start-2 -mt-1 text-xs",
                    error ? "text-destructive" : "text-wafuu-sumi-light",
                )}
            >
                {error ??
                    t("match.advancedSettings.fixedSearchHelp", {
                        limit: formatSearchLimit(limit) ?? "",
                        kind,
                    })}
            </p>
        </>
    );
}

interface PlayAdvancedSettingsProps {
    onDisplaySettingsChange: (settings: DisplaySettings) => void;
    /** 開発モードで「開発者向け」に添える部品（エンジンのログ・再試行など）。 */
    devTools?: ReactNode;
}

export function PlayAdvancedSettings({
    onDisplaySettingsChange,
    devTools,
}: PlayAdvancedSettingsProps): ReactElement {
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
    const compactThreadOptions = useMediaQuery("(width < 440px)");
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

    const hasAi = sides.sente.role === "engine" || sides.gote.role === "engine";

    return (
        <div className={cn(FORM_GRID_CLASS, "gap-y-4 text-wafuu-sumi")}>
            <Group
                title={
                    hasAi
                        ? t("match.advancedSettings.timeAndSearchHeading")
                        : t("match.advancedSettings.timeInSecondsHeading")
                }
            >
                {(["sente", "gote"] as const).map((side) => {
                    const clock = timeSettings[side];
                    const isAi = sides[side].role === "engine";
                    const searchLimit = engineSearchLimits[side];
                    // ノード数・深さで読む AI は時計を使わないので、秒の欄の代わりに数の欄を出す。
                    const fixedSearch = isAi && searchLimit.kind !== "clock" ? searchLimit : null;
                    const inputsDisabled = settingsLocked || !clock.enabled;
                    return (
                        // contents にして先後の欄の行も外側の格子に乗せる (fieldset 自身は subgrid にできない)。
                        <fieldset key={side} className="contents">
                            <legend className="sr-only">
                                {isAi
                                    ? t("match.advancedSettings.sideTimeAndSearchLabel", {
                                          side: sideName(side),
                                      })
                                    : t("match.advancedSettings.sideTimeLabel", {
                                          side: sideName(side),
                                      })}
                            </legend>
                            <div className="col-span-full flex min-h-8 items-center justify-between gap-3 pt-1">
                                <span aria-hidden className="text-sm font-medium">
                                    {sideName(side)}
                                </span>
                                {/* AI は必ず考慮時間か読む量を持つ。人は時間無制限にできる。 */}
                                {!isAi && (
                                    <label className="flex min-h-8 items-center gap-1.5 text-sm">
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
                            </div>
                            {isAi && (
                                <FieldRow label={t("match.advancedSettings.searchModeLabel")}>
                                    {(id) => (
                                        <>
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
                                        </>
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
                                                    type="number"
                                                    inputMode="numeric"
                                                    min={0}
                                                    max={MAX_SECONDS}
                                                    value={Math.floor(clock.mainMs / 1000)}
                                                    disabled={inputsDisabled}
                                                    onChange={(event) =>
                                                        setSeconds(
                                                            side,
                                                            "mainMs",
                                                            event.target.value,
                                                        )
                                                    }
                                                    className={NUMBER_INPUT_CLASS}
                                                />
                                                {t("match.advancedSettings.secondUnit")}
                                            </>
                                        )}
                                    </FieldRow>
                                    <FieldRow label={t("match.advancedSettings.byoyomiLabel")}>
                                        {(id) => (
                                            <>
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
                                                    className={NUMBER_INPUT_CLASS}
                                                />
                                                {t("match.advancedSettings.secondUnit")}
                                            </>
                                        )}
                                    </FieldRow>
                                    <FieldRow label={t("match.advancedSettings.incrementLabel")}>
                                        {(id) => (
                                            <>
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
                                                    className={NUMBER_INPUT_CLASS}
                                                />
                                                {t("match.advancedSettings.secondUnit")}
                                            </>
                                        )}
                                    </FieldRow>
                                </>
                            )}
                        </fieldset>
                    );
                })}
            </Group>

            {(sides.sente.role === "engine" || sides.gote.role === "engine") && (
                <Group title={t("match.advancedSettings.engineThreadsHeading")}>
                    {(["sente", "gote"] as const)
                        .filter((side) => sides[side].role === "engine")
                        .map((side) => (
                            <FieldRow
                                key={side}
                                label={
                                    side === "sente"
                                        ? t("match.advancedSettings.markedSenteLabel")
                                        : t("match.advancedSettings.markedGoteLabel")
                                }
                            >
                                {(id) => (
                                    <>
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
                                    </>
                                )}
                            </FieldRow>
                        ))}
                </Group>
            )}

            {(sides.sente.role === "engine" || sides.gote.role === "engine") && (
                <Group title={t("match.advancedSettings.engineReadingHeading")}>
                    <label className="col-span-full flex min-h-8 cursor-pointer items-center gap-2.5 text-sm">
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
                </Group>
            )}

            <Group title={t("match.advancedSettings.rulesAndEngineHeading")}>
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
            </Group>

            {play && (
                <Group title={t("match.advancedSettings.hintHeading")}>
                    <FieldRow label={t("match.advancedSettings.hintCandidateCountLabel")}>
                        {(id) => (
                            <>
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
                            </>
                        )}
                    </FieldRow>
                </Group>
            )}

            <Group title={t("match.advancedSettings.boardHeading")}>
                <FieldRow label={t(SQUARE_NOTATION_LABEL)}>
                    {(id) => (
                        <>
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
                        </>
                    )}
                </FieldRow>
                <FieldRow label={t(BOARD_PATTERN_LABEL)}>
                    {(id) => (
                        <>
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
                        </>
                    )}
                </FieldRow>
                <FieldRow label={t(CANDIDATE_ARROW_LABEL)} title={t(CANDIDATE_ARROW_HINT)}>
                    {(id) => (
                        <>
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
                        </>
                    )}
                </FieldRow>
                {DISPLAY_TOGGLES.map(({ key, labelId }) => (
                    <label
                        key={key}
                        className="col-span-full flex min-h-8 cursor-pointer items-center gap-2.5 text-sm"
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
            </Group>

            {isDevMode && devTools && (
                <Group title={t("match.advancedSettings.developerHeading")}>
                    <div className="col-span-full">{devTools}</div>
                </Group>
            )}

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
