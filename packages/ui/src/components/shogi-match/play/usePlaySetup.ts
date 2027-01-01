/**
 * 対局画面（`screen="play"`）の「かんたん設定」。
 *
 * 対局の設定は内部では「先手・後手それぞれの担当・評価関数・時間」で持っている。この画面では
 * 「対局の組み合わせ・自分の手番・相手・強さ・時間」に絞って見せ、内部の設定へ書き戻す。
 */

import type { NnueSelection, Player } from "@shogi/app-core";
import { formatFileSize, NONE_NNUE_SELECTION } from "@shogi/app-core";
import { SKILL_LEVEL_MAX } from "@shogi/engine-client";
import { t } from "@shogi/i18n";
import { presetText } from "../../nnue-library/presetText";
import { useMatchSettings } from "../contexts/MatchSettingsContext";
import type { MatchSettingsContextValue } from "../contexts/types";
import type { ClockSettings } from "../hooks/useClockManager";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { presetDownloadSize } from "../hooks/useMatchNnueDownload";
import type {
    EngineSearchLimit,
    EngineSearchLimits,
    EngineThreadSettings,
    SideSetting,
} from "../types";
import { isSameNnueSelection } from "../utils/nnueSelectionUtils";
import { normalizeEngineSearchLimits } from "../utils/searchLimits";
import { clampThreads, threadCapOf } from "../utils/threadOptions";
import {
    formatTimeRule,
    isSameClock,
    normalizeTimeSettings,
    timeRuleInPlay,
} from "../utils/timeSettings";

/** 対局の組み合わせ。 */
export type PlayMatchKind = "vs-ai" | "humans" | "ai-vs-ai";

interface OpponentOption {
    /** "preset:<key>" | "nnue:<id>" | "material" | "ext:<engineId>" */
    value: string;
    label: string;
    /** 初回にダウンロードが要るときの大きさ（「111 MB」）。要らなければ null */
    downloadSize: string | null;
    /** `downloadSize` のバイト数（要らなければ 0） */
    downloadBytes: number;
    /** 強さ（レベル）を選べるか。外部エンジンは選べない */
    supportsLevel: boolean;
    /** 用途の短い案内（「軽量」「棋力重視」など）。無ければ null */
    description: string | null;
    /** ダウンロードが要らないことの案内。スマホの幅では、下の注記と重なるので選択肢に出さない */
    noDownloadNote: string | null;
}

export interface TimeChoice {
    id: string;
    label: string;
    mainMs: number;
    byoyomiMs: number;
    incrementMs: number;
    enabled: boolean;
}

const withTimeLabel = (choice: Omit<TimeChoice, "label">, perMove = false): TimeChoice => ({
    ...choice,
    get label() {
        return choice.enabled
            ? formatTimeRule(choice, { perMove })
            : t("match.setup.unlimitedOption");
    },
});

const perMove = (seconds: number): TimeChoice =>
    withTimeLabel(
        {
            id: String(seconds),
            mainMs: 0,
            byoyomiMs: seconds * 1000,
            incrementMs: 0,
            enabled: true,
        },
        true,
    );

/**
 * 自分と指す AI の考慮時間。1 手ごとの秒数にそろえる（返事の速さが毎手同じで、AI が時間切れで負けない）。
 * 持ち時間・加算は「指定」で決める。
 */
export const AI_TIME_CHOICES: TimeChoice[] = [perMove(1), perMove(3), perMove(10), perMove(30)];

/**
 * AI 同士の考慮時間。持ち時間の使い方も強さのうちなので、短い加算（フィッシャー）も選べるようにする。
 * 1 分 +1 秒は 1 手あたり平均 1〜2 秒で、「1手3秒」と同じくらいの長さで終わる。
 */
export const AI_MATCH_TIME_CHOICES: TimeChoice[] = [
    perMove(1),
    perMove(3),
    perMove(10),
    withTimeLabel({
        id: "1m+1",
        mainMs: 60_000,
        byoyomiMs: 0,
        incrementMs: 1_000,
        enabled: true,
    }),
    withTimeLabel({
        id: "3m+2",
        mainMs: 180_000,
        byoyomiMs: 0,
        incrementMs: 2_000,
        enabled: true,
    }),
];

type Sides = Record<Player, SideSetting>;

/** 組み合わせを離れたときの設定の 1 組。 */
interface SavedSetup {
    sides: Sides;
    timeSettings: ClockSettings;
    nnue: Record<Player, NnueSelection>;
    engineSearchLimits: EngineSearchLimits;
    engineThreads: EngineThreadSettings;
}

/** 組み合わせごとの直前の設定と、手番に「振り駒」を選んでいるか。 */
type PlaySetups = Partial<Record<PlayMatchKind, SavedSetup>> & { randomSide?: boolean };

const PLAY_SETUPS_KEY = "shogi-play-setups";
const NO_SETUPS: PlaySetups = {};

const kindOf = (sides: Sides): PlayMatchKind => {
    const humans = [sides.sente, sides.gote].filter((side) => side.role === "human").length;
    return humans === 2 ? "humans" : humans === 1 ? "vs-ai" : "ai-vs-ai";
};

const selectionFrom = (value: Partial<NnueSelection> | undefined): NnueSelection => ({
    presetKey: value?.presetKey ?? null,
    nnueId: value?.nnueId ?? null,
});

/** 自分の持ち時間。 */
export const MY_TIME_CHOICES: TimeChoice[] = [
    withTimeLabel({ id: "none", mainMs: 0, byoyomiMs: 10_000, incrementMs: 0, enabled: false }),
    withTimeLabel({ id: "30", mainMs: 0, byoyomiMs: 30_000, incrementMs: 0, enabled: true }),
    withTimeLabel({
        id: "10+30",
        mainMs: 600_000,
        byoyomiMs: 30_000,
        incrementMs: 0,
        enabled: true,
    }),
];

const opposite = (side: Player): Player => (side === "sente" ? "gote" : "sente");

export const matchesChoice = (setting: ClockSettings[Player], choice: TimeChoice): boolean =>
    choice.enabled
        ? setting.enabled &&
          setting.mainMs === choice.mainMs &&
          setting.byoyomiMs === choice.byoyomiMs &&
          setting.incrementMs === choice.incrementMs
        : !setting.enabled;

/** 時計の設定を選択肢の形にする（「自分と同じ」や、選択肢に無い時間を選び直すのに使う）。 */
export const clockAsChoice = (
    id: string,
    label: string,
    clock: ClockSettings[Player],
): TimeChoice => ({
    id,
    label,
    mainMs: clock.mainMs,
    byoyomiMs: clock.byoyomiMs,
    incrementMs: clock.incrementMs,
    enabled: clock.enabled,
});

interface PlaySetup {
    kind: PlayMatchKind;
    /** 自分の手番（kind が "vs-ai" のときだけ意味を持つ） */
    mySide: Player;
    /** AI の側（"vs-ai" では相手、それ以外では後手を代表にする） */
    aiSide: Player;
    opponentOptions: OpponentOption[];
    opponentValue: string;
    opponent: OpponentOption | null;
    level: number;
    /** AI の読む量（時計どおり・ノード数・深さ） */
    aiSearchLimit: EngineSearchLimit;
    /** AI のスレッド数（0 は自動） */
    aiThreads: number;
    /** AI のエンジンが使えるスレッド数の上限。無ければ undefined */
    aiMaxThreads: number | undefined;
    aiTimeId: string | null;
    myTimeId: string | null;
    /** いまの AI・自分の時間を、対局で使う決まりとして読んだもの（選択肢に無い値を、そのまま見せる・直すのに使う） */
    aiClock: ClockSettings[Player];
    myClock: ClockSettings[Player];
    /** 先後それぞれの時間（人同士・AI 同士で、両者が同じかを見る） */
    clocks: ClockSettings;
    locked: boolean;
    /** 手番に「振り駒」を選んでいるか。先後は対局を始めるたびに `drawSide` で決める */
    randomSide: boolean;
    setRandomSide: (random: boolean) => void;
    /** 先後を引いて設定に書き、自分の手番を返す（`opponentValue` を渡すと相手も同時に替える） */
    drawSide: (opponentValue?: string) => Player;
    /** 自分の手番を決めて、人 対 AI の組み合わせにする（`opponentValue` を渡すと相手も同時に替える） */
    chooseSide: (side: Player, opponentValue?: string) => void;
    chooseOpponent: (value: string) => void;
    /** AI の側を、端末に入っている簡易 AI にする。配布 AI のキーを渡すと、その AI を選んでいる側だけを替える */
    chooseSimpleAi: (presetKeys?: readonly string[]) => void;
    chooseLevel: (level: number) => void;
    chooseAiTime: (choice: TimeChoice) => void;
    /** AI の読む量をノード数・深さで決める */
    chooseAiSearchLimit: (limit: EngineSearchLimit) => void;
    chooseAiThreads: (threads: number) => void;
    chooseMyTime: (choice: TimeChoice) => void;
    /** 人 対 人の持ち時間（両者に同じ決まりを当てる）。両者が同じでなければ null */
    bothTimeId: string | null;
    chooseBothTime: (choice: TimeChoice) => void;
    /** 対局の組み合わせを替える。前に選んだことのある組み合わせは、そのときの設定に戻す */
    chooseKind: (kind: PlayMatchKind) => void;
    /** AI 対 AI のときの、それぞれの側の AI（選択欄の値）・強さ・考慮時間 */
    sideAi: Record<
        Player,
        {
            value: string;
            option: OpponentOption | null;
            level: number;
            clock: ClockSettings[Player];
            searchLimit: EngineSearchLimit;
            /** スレッド数（0 は自動）と、そのエンジンが使える上限 */
            threads: number;
            maxThreads: number | undefined;
            /** AI_MATCH_TIME_CHOICES のどれに当たるか。当たらなければ（ノード数・深さで読むときも）null */
            timeId: string | null;
        }
    >;
    chooseSideAi: (side: Player, value: string) => void;
    chooseSideLevel: (side: Player, level: number) => void;
    chooseSideTime: (side: Player, choice: TimeChoice) => void;
    chooseSideSearchLimit: (side: Player, limit: EngineSearchLimit) => void;
    chooseSideThreads: (side: Player, threads: number) => void;
}

/** 組み合わせの設定を読み書きするのに使う、対局の設定。 */
type PlaySetupSource = Pick<
    MatchSettingsContextValue,
    | "sides"
    | "onSidesChange"
    | "timeSettings"
    | "onTimeSettingsChange"
    | "settingsLocked"
    | "senteNnueSelection"
    | "onSenteNnueSelectionChange"
    | "goteNnueSelection"
    | "onGoteNnueSelectionChange"
    | "nnueList"
    | "presets"
    | "internalEngineId"
    | "engineOptions"
    | "engineThreads"
    | "onEngineThreadsChange"
    | "engineSearchLimits"
    | "onEngineSearchLimitsChange"
>;

export function usePlaySetup(): PlaySetup {
    return usePlaySetupFrom(useMatchSettings());
}

/** `MatchSettingsProvider` の外（「もう一局」の処理）で使う形。 */
export function usePlaySetupFrom(source: PlaySetupSource): PlaySetup {
    const {
        sides,
        onSidesChange,
        timeSettings,
        onTimeSettingsChange,
        settingsLocked,
        senteNnueSelection,
        onSenteNnueSelectionChange,
        goteNnueSelection,
        onGoteNnueSelectionChange,
        nnueList,
        presets,
        internalEngineId,
        engineOptions,
        engineThreads,
        onEngineThreadsChange,
        engineSearchLimits,
        onEngineSearchLimitsChange,
    } = source;
    const [setups, setSetups] = useLocalStorage<PlaySetups>(PLAY_SETUPS_KEY, NO_SETUPS, false);

    const kind = kindOf(sides);
    const mySide: Player = kind === "vs-ai" && sides.gote.role === "human" ? "gote" : "sente";
    const aiSide: Player = kind === "vs-ai" ? opposite(mySide) : "gote";

    const selectionOf = (side: Player): NnueSelection =>
        side === "sente" ? senteNnueSelection : goteNnueSelection;
    const setSelection = (side: Player, selection: NnueSelection) => {
        if (side === "sente") onSenteNnueSelectionChange(selection);
        else onGoteNnueSelectionChange(selection);
    };

    const externalEngines = (engineOptions ?? []).filter((engine) => engine.kind === "external");
    const opponentOptions: OpponentOption[] = [
        ...presets.map((preset) => ({
            value: `preset:${preset.config.presetKey}`,
            label: preset.config.displayName,
            downloadSize:
                preset.status === "not-downloaded"
                    ? formatFileSize(presetDownloadSize(preset.config))
                    : null,
            downloadBytes:
                preset.status === "not-downloaded" ? presetDownloadSize(preset.config) : 0,
            supportsLevel: true,
            // 一覧では「RAMU ・ 棋力重視」のように、用途の短い案内を名前に添える。
            description: presetText(preset.config).usageLabel ?? null,
            noDownloadNote: null,
        })),
        ...nnueList
            .filter((nnue) => nnue.source !== "preset")
            .map((nnue) => ({
                value: `nnue:${nnue.id}`,
                label: nnue.displayName,
                downloadSize: null,
                downloadBytes: 0,
                supportsLevel: true,
                description: null,
                noDownloadNote: null,
            })),
        {
            value: "material",
            label: t("match.setup.lightweightAiOption"),
            downloadSize: null,
            downloadBytes: 0,
            supportsLevel: true,
            description: null,
            noDownloadNote: t("match.setup.noDownloadNote"),
        },
        ...externalEngines.map((engine) => ({
            value: `ext:${engine.id}`,
            label: engine.label,
            downloadSize: null,
            downloadBytes: 0,
            supportsLevel: false,
            description: null,
            noDownloadNote: null,
        })),
    ];

    // 見せるのは対局で使う決まり。書き戻すときは保存してある値（`timeSettings`）を元にする。
    const rules: ClockSettings = {
        sente: timeRuleInPlay(timeSettings.sente, { isAi: sides.sente.role === "engine" }),
        gote: timeRuleInPlay(timeSettings.gote, { isAi: sides.gote.role === "engine" }),
    };
    const aiSetting: SideSetting =
        sides[aiSide].role === "engine"
            ? sides[aiSide]
            : { role: "engine", engineId: internalEngineId };
    const aiSelection = selectionOf(aiSide);
    /** その側の AI を、選択欄の値で表す。 */
    const aiValueOf = (setting: SideSetting, selection: NnueSelection): string =>
        externalEngines.some((engine) => engine.id === setting.engineId)
            ? `ext:${setting.engineId}`
            : selection.presetKey
              ? `preset:${selection.presetKey}`
              : selection.nnueId
                ? `nnue:${selection.nnueId}`
                : "material";
    const opponentValue = aiValueOf(aiSetting, aiSelection);
    const opponent = opponentOptions.find((option) => option.value === opponentValue) ?? null;
    const sideAiOf = (side: Player) => {
        const value = aiValueOf(sides[side], selectionOf(side));
        const maxThreads = threadCapOf(engineOptions, [sides[side].engineId]);
        return {
            value,
            option: opponentOptions.find((option) => option.value === value) ?? null,
            level: sides[side].skillLevel?.skillLevel ?? SKILL_LEVEL_MAX,
            clock: rules[side],
            searchLimit: engineSearchLimits[side],
            threads: clampThreads(engineThreads[side], maxThreads),
            maxThreads,
            timeId:
                engineSearchLimits[side].kind === "clock"
                    ? (AI_MATCH_TIME_CHOICES.find((choice) => matchesChoice(rules[side], choice))
                          ?.id ?? null)
                    : null,
        };
    };

    const aiClock = rules[aiSide];
    const myClock = rules[mySide];
    const aiSearchLimit = engineSearchLimits[aiSide];
    const aiTimeId =
        aiSearchLimit.kind === "clock"
            ? (AI_TIME_CHOICES.find((choice) => matchesChoice(aiClock, choice))?.id ?? null)
            : null;
    const aiMaxThreads = threadCapOf(engineOptions, [aiSetting.engineId]);
    const myTimeId = MY_TIME_CHOICES.find((choice) => matchesChoice(myClock, choice))?.id ?? null;

    /** 相手の種類（選択欄の値）から、AI の側に入れる設定と評価関数を作る。 */
    const resolveOpponent = (
        value: string,
        base: SideSetting = aiSetting,
    ): { setting: SideSetting; selection: NnueSelection | null } | null => {
        if (value === "material") {
            return {
                setting: {
                    role: "engine",
                    engineId: internalEngineId,
                    skillLevel: base.skillLevel,
                },
                selection: NONE_NNUE_SELECTION,
            };
        }
        if (value.startsWith("preset:")) {
            return {
                setting: {
                    role: "engine",
                    engineId: internalEngineId,
                    skillLevel: base.skillLevel,
                },
                selection: { presetKey: value.slice("preset:".length), nnueId: null },
            };
        }
        if (value.startsWith("nnue:")) {
            return {
                setting: {
                    role: "engine",
                    engineId: internalEngineId,
                    skillLevel: base.skillLevel,
                },
                selection: { presetKey: null, nnueId: value.slice("nnue:".length) },
            };
        }
        if (value.startsWith("ext:")) {
            return {
                setting: {
                    role: "engine",
                    engineId: value.slice("ext:".length),
                    skillLevel: undefined,
                },
                // 外部エンジンは内蔵 AI の評価関数を使わない（選択は変えない）
                selection: null,
            };
        }
        return null;
    };

    /**
     * 自分の手番を決めて、人 対 AI の組み合わせにする。`opponentValue` を渡すと、相手も
     * 同時に替える（別々に替えると、あとの更新が前の更新を古い値で上書きする）。
     */
    const chooseSide = (side: Player, opponentValue?: string) => {
        const next = opponentValue === undefined ? null : resolveOpponent(opponentValue);
        if (kind === "vs-ai" && side === mySide && !next) return;
        const other = opposite(side);
        const nextSetting = next?.setting ?? aiSetting;
        const nextSelection = next ? next.selection : aiSelection;
        // いまの AI の設定（評価関数・強さ・考慮時間）は、そのまま相手の側へ持っていく。
        const humanClock = kind === "vs-ai" ? timeSettings[mySide] : MY_TIME_CHOICES[0];
        const engineClock = aiClock.enabled ? timeSettings[aiSide] : AI_TIME_CHOICES[1];
        if (nextSelection) setSelection(other, nextSelection);
        onEngineSearchLimitsChange({
            ...engineSearchLimits,
            // 人 対 人の時計は AI の考慮時間に使えないので、読む量も時計どおりから始める。
            [other]: kind === "humans" ? { kind: "clock" } : aiSearchLimit,
        });
        onEngineThreadsChange({ ...engineThreads, [other]: engineThreads[aiSide] });
        onSidesChange({
            ...sides,
            [side]: { role: "human", engineId: undefined, skillLevel: undefined },
            [other]: nextSetting,
        });
        onTimeSettingsChange({
            ...timeSettings,
            [side]: {
                mainMs: humanClock.mainMs,
                byoyomiMs: humanClock.byoyomiMs,
                incrementMs: humanClock.incrementMs,
                enabled: humanClock.enabled,
            },
            [other]: {
                mainMs: engineClock.mainMs,
                byoyomiMs: engineClock.byoyomiMs,
                incrementMs: engineClock.incrementMs,
                enabled: true,
            },
        });
    };

    const chooseOpponent = (value: string) => {
        const next = resolveOpponent(value);
        if (!next) return;
        if (next.selection) setSelection(aiSide, next.selection);
        onSidesChange({ ...sides, [aiSide]: next.setting });
    };

    const chooseSimpleAi = (presetKeys?: readonly string[]) => {
        const next = { ...sides };
        for (const side of ["sente", "gote"] as const) {
            if (sides[side].role !== "engine") continue;
            const value = aiValueOf(sides[side], selectionOf(side));
            if (presetKeys && !presetKeys.some((key) => value === `preset:${key}`)) continue;
            const simple = resolveOpponent("material", sides[side]);
            if (!simple) continue;
            next[side] = simple.setting;
            if (simple.selection) setSelection(side, simple.selection);
        }
        onSidesChange(next);
    };

    const chooseLevel = (level: number) => {
        onSidesChange({
            ...sides,
            [aiSide]: { ...aiSetting, skillLevel: { skillLevel: level } },
        });
    };

    const drawSide = (opponentValue?: string): Player => {
        const side: Player = Math.random() < 0.5 ? "sente" : "gote";
        chooseSide(side, opponentValue);
        return side;
    };

    /** 控えた設定を、いま使える形で返す。形が崩れているか、組み合わせが合わなければ null。 */
    const savedSetupOf = (target: PlayMatchKind): SavedSetup | null => {
        const saved = setups[target];
        if (
            !saved?.sides?.sente ||
            !saved.sides.gote ||
            !saved.timeSettings?.sente ||
            !saved.timeSettings.gote ||
            kindOf(saved.sides) !== target
        ) {
            return null;
        }
        const usable = (setting: SideSetting): SideSetting =>
            setting.role === "human" ||
            setting.engineId === internalEngineId ||
            engineOptions?.some((engine) => engine.id === setting.engineId)
                ? setting
                : { role: "engine", engineId: internalEngineId, skillLevel: setting.skillLevel };
        return {
            sides: { sente: usable(saved.sides.sente), gote: usable(saved.sides.gote) },
            timeSettings: normalizeTimeSettings(saved.timeSettings, timeSettings),
            nnue: {
                sente: selectionFrom(saved.nnue?.sente),
                gote: selectionFrom(saved.nnue?.gote),
            },
            engineSearchLimits: normalizeEngineSearchLimits(saved.engineSearchLimits),
            engineThreads: {
                sente: clampThreads(saved.engineThreads?.sente ?? 0, undefined),
                gote: clampThreads(saved.engineThreads?.gote ?? 0, undefined),
            },
        };
    };

    const chooseKind = (next: PlayMatchKind) => {
        if (next === kind) return;
        const current: SavedSetup = {
            sides,
            timeSettings,
            nnue: { sente: senteNnueSelection, gote: goteNnueSelection },
            engineSearchLimits,
            engineThreads,
        };
        setSetups((previous) => ({ ...previous, [kind]: current }));
        const saved = savedSetupOf(next);
        if (saved) {
            // 同じ選択は書き直さない（自動で決まった既定の AI を、利用者が選んだ AI として残さない）。
            for (const side of ["sente", "gote"] as const) {
                if (!isSameNnueSelection(saved.nnue[side], selectionOf(side))) {
                    setSelection(side, saved.nnue[side]);
                }
            }
            onEngineSearchLimitsChange(saved.engineSearchLimits);
            onEngineThreadsChange(saved.engineThreads);
            onSidesChange(saved.sides);
            onTimeSettingsChange(saved.timeSettings);
            return;
        }
        if (next === "vs-ai") {
            chooseSide(mySide);
            return;
        }
        if (next === "humans") {
            const clock = MY_TIME_CHOICES[0];
            onSidesChange({
                sente: { role: "human", engineId: undefined, skillLevel: undefined },
                gote: { role: "human", engineId: undefined, skillLevel: undefined },
            });
            const off = {
                mainMs: clock.mainMs,
                byoyomiMs: clock.byoyomiMs,
                incrementMs: clock.incrementMs,
                enabled: false,
            };
            onTimeSettingsChange({ sente: { ...off }, gote: { ...off } });
            return;
        }
        // AI 対 AI: いまの相手の AI（評価関数・強さ・考慮時間）を、両方の側に置く。
        const engineClock = aiClock.enabled ? aiClock : AI_TIME_CHOICES[1];
        const clock = {
            mainMs: engineClock.mainMs,
            byoyomiMs: engineClock.byoyomiMs,
            incrementMs: engineClock.incrementMs,
            enabled: true,
        };
        setSelection("sente", aiSelection);
        setSelection("gote", aiSelection);
        onEngineSearchLimitsChange({ sente: aiSearchLimit, gote: aiSearchLimit });
        onEngineThreadsChange({ sente: engineThreads[aiSide], gote: engineThreads[aiSide] });
        onSidesChange({ sente: aiSetting, gote: aiSetting });
        onTimeSettingsChange({ sente: { ...clock }, gote: { ...clock } });
    };

    const chooseSideAi = (side: Player, value: string) => {
        const base: SideSetting =
            sides[side].role === "engine"
                ? sides[side]
                : { role: "engine", engineId: internalEngineId };
        const next = resolveOpponent(value, base);
        if (!next) return;
        if (next.selection) setSelection(side, next.selection);
        onSidesChange({ ...sides, [side]: next.setting });
    };

    const chooseSideLevel = (side: Player, level: number) => {
        onSidesChange({
            ...sides,
            [side]: { ...sides[side], skillLevel: { skillLevel: level } },
        });
    };

    const resetToClockLimit = (side: Player) => {
        if (engineSearchLimits[side].kind === "clock") return;
        onEngineSearchLimitsChange({ ...engineSearchLimits, [side]: { kind: "clock" } });
    };

    const applyClock = (side: Player, choice: TimeChoice) => {
        onTimeSettingsChange({
            ...timeSettings,
            [side]: {
                mainMs: choice.mainMs,
                byoyomiMs: choice.byoyomiMs,
                incrementMs: choice.incrementMs,
                enabled: choice.enabled,
            },
        });
    };

    return {
        kind,
        mySide,
        aiSide,
        opponentOptions,
        opponentValue,
        opponent,
        level: aiSetting.skillLevel?.skillLevel ?? SKILL_LEVEL_MAX,
        aiSearchLimit,
        aiThreads: clampThreads(engineThreads[aiSide], aiMaxThreads),
        aiMaxThreads,
        aiTimeId,
        myTimeId,
        aiClock,
        myClock,
        clocks: rules,
        locked: settingsLocked,
        randomSide: setups.randomSide === true,
        setRandomSide: (random) => setSetups((previous) => ({ ...previous, randomSide: random })),
        drawSide,
        chooseSide,
        chooseOpponent,
        chooseSimpleAi,
        chooseLevel,
        chooseAiTime: (choice) => {
            resetToClockLimit(aiSide);
            applyClock(aiSide, choice);
        },
        chooseAiSearchLimit: (limit) =>
            onEngineSearchLimitsChange({ ...engineSearchLimits, [aiSide]: limit }),
        chooseAiThreads: (threads) =>
            onEngineThreadsChange({ ...engineThreads, [aiSide]: threads }),
        chooseMyTime: (choice) => {
            // AI の時間が自分と同じ（選択欄に「自分と同じ」と出ている）なら、自分の時間を変えたときに AI もそろえる。
            // 無制限は AI に当てられないので、そのときは AI を動かさない。
            const followsMine =
                kind === "vs-ai" &&
                choice.enabled &&
                myClock.enabled &&
                isSameClock(aiClock, myClock);
            if (!followsMine) {
                applyClock(mySide, choice);
                return;
            }
            const clock = {
                mainMs: choice.mainMs,
                byoyomiMs: choice.byoyomiMs,
                incrementMs: choice.incrementMs,
                enabled: true,
            };
            onTimeSettingsChange({ ...timeSettings, [mySide]: clock, [aiSide]: { ...clock } });
        },
        bothTimeId:
            MY_TIME_CHOICES.find(
                (choice) => matchesChoice(rules.sente, choice) && matchesChoice(rules.gote, choice),
            )?.id ?? null,
        chooseBothTime: (choice) => {
            const clock = {
                mainMs: choice.mainMs,
                byoyomiMs: choice.byoyomiMs,
                incrementMs: choice.incrementMs,
                enabled: choice.enabled,
            };
            onTimeSettingsChange({ sente: { ...clock }, gote: { ...clock } });
        },
        chooseKind,
        sideAi: { sente: sideAiOf("sente"), gote: sideAiOf("gote") },
        chooseSideAi,
        chooseSideLevel,
        // AI は時間を決めずには指せないので、常に時間制限ありにする。
        chooseSideTime: (side, choice) => {
            resetToClockLimit(side);
            applyClock(side, { ...choice, enabled: true });
        },
        chooseSideSearchLimit: (side, limit) =>
            onEngineSearchLimitsChange({ ...engineSearchLimits, [side]: limit }),
        chooseSideThreads: (side, threads) =>
            onEngineThreadsChange({ ...engineThreads, [side]: threads }),
    };
}
