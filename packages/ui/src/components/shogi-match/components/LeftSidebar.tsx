import type { NnueSelection } from "@shogi/app-core";
import { NONE_NNUE_SELECTION } from "@shogi/app-core";
import type { SkillLevelSettings } from "@shogi/engine-client";
import { t } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";
import { ChevronIcon } from "../../chevron-icon";
import { Input } from "../../input";
import { NativeSelect } from "../../native-select";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../select";
import { Switch } from "../../switch";
import { useMatchSettings } from "../contexts/MatchSettingsContext";
import { missingNnueSelectionOption } from "../utils/nnueSelectionUtils";
import { buildThreadOptions, clampThreads, threadCapOf } from "../utils/threadOptions";
import { ActiveEngineSettingsButtons } from "./ActiveEngineSettingsButtons";
import { PlayerIcon } from "./PlayerIcon";
import { SkillLevelSelector } from "./SkillLevelSelector";

type SideKey = "sente" | "gote";

const sectionClassName = "flex flex-col gap-3";
const labelClassName = "flex flex-col gap-1 text-xs text-wafuu-sumi-light";
const inputClassName = "border border-border bg-wafuu-washi text-xs";

/**
 * 左サイドバーコンポーネント
 * 対局設定、分析設定、NNUE管理、表示設定を含む
 *
 * 対局設定は MatchSettingsContext から取得
 * 分析設定は AnalysisContext から取得
 */
export function LeftSidebar({
    displaySettingsOpen = false,
    onDisplaySettingsToggle,
    displaySettingsPanel,
}: {
    displaySettingsOpen?: boolean;
    onDisplaySettingsToggle?: () => void;
    displaySettingsPanel?: ReactNode;
}): ReactElement {
    // 対局設定は Context から取得
    const {
        sides,
        onSidesChange,
        timeSettings,
        onTimeSettingsChange,
        passRightsSettings,
        onPassRightsSettingsChange,
        settingsLocked,
        isDevMode,
        engineThreads,
        onEngineThreadsChange,
        internalEngineId,
        nnueList,
        presets,
        isPresetsLoading = false,
        senteNnueSelection,
        onSenteNnueSelectionChange,
        goteNnueSelection,
        onGoteNnueSelectionChange,
        analysisEngineId,
        onAnalysisEngineIdChange,
        onOpenNnueManager,
        onOpenDisplaySettings,
        onOpenPassRightsSettings,
        engineOptions,
        onOpenEngineManager,
        onOpenEngineSettings,
    } = useMatchSettings();

    const externalEngines = engineOptions?.filter((e) => e.kind === "external") ?? [];
    const availableEngines = engineOptions ?? [];

    const threadOptionsFor = (side: SideKey) =>
        buildThreadOptions({ maxThreads: threadCapOf(engineOptions, [sides[side].engineId]) });

    // カスタム NNUE（プリセット以外）のフィルタリング
    const customNnueList = nnueList.filter((n) => n.source !== "preset");

    // プレイヤー選択の値を生成: "human", "material", "preset:{presetKey}", "nnue:{nnueId}", "ext:{engineId}"
    const getSelectorValue = (
        side: SideKey,
        setting: { role: string; engineId?: string },
    ): string => {
        if (setting.role === "human") return "human";
        // 外部エンジンの場合
        if (setting.engineId && externalEngines.some((e) => e.id === setting.engineId)) {
            return `ext:${setting.engineId}`;
        }
        const selection = side === "sente" ? senteNnueSelection : goteNnueSelection;
        if (selection.presetKey) return `preset:${selection.presetKey}`;
        if (selection.nnueId) return `nnue:${selection.nnueId}`;
        return "material";
    };

    const handlePlayerChange = (side: SideKey, value: string) => {
        const currentSetting = sides[side];
        const updateNnueSelection = (nextSelection: NnueSelection) => {
            if (side === "sente") {
                onSenteNnueSelectionChange(nextSelection);
            } else {
                onGoteNnueSelectionChange(nextSelection);
            }
        };
        if (value === "human") {
            // 人間プレイヤーに変更したときは時間無制限にする
            handleTimeEnabledChange(side, false);
            onSidesChange({
                ...sides,
                [side]: {
                    role: "human",
                    engineId: undefined,
                    skillLevel: undefined,
                },
            });
        } else if (value === "material") {
            // AIプレイヤーに変更したときは時間制限を有効にする
            handleTimeEnabledChange(side, true);
            updateNnueSelection(NONE_NNUE_SELECTION);
            onSidesChange({
                ...sides,
                [side]: {
                    role: "engine",
                    engineId: internalEngineId,
                    skillLevel: currentSetting.skillLevel,
                },
            });
        } else if (value.startsWith("preset:")) {
            // AIプレイヤーに変更したときは時間制限を有効にする
            handleTimeEnabledChange(side, true);
            const presetKey = value.slice("preset:".length);
            updateNnueSelection({ presetKey, nnueId: null });
            onSidesChange({
                ...sides,
                [side]: {
                    role: "engine",
                    engineId: internalEngineId,
                    skillLevel: currentSetting.skillLevel,
                },
            });
        } else if (value.startsWith("nnue:")) {
            // AIプレイヤーに変更したときは時間制限を有効にする
            handleTimeEnabledChange(side, true);
            const nnueId = value.slice("nnue:".length);
            updateNnueSelection({ presetKey: null, nnueId });
            onSidesChange({
                ...sides,
                [side]: {
                    role: "engine",
                    engineId: internalEngineId,
                    skillLevel: currentSetting.skillLevel,
                },
            });
        } else if (value.startsWith("ext:")) {
            // 外部エンジンに変更
            handleTimeEnabledChange(side, true);
            const engineId = value.slice("ext:".length);
            onSidesChange({
                ...sides,
                [side]: {
                    role: "engine",
                    engineId,
                    skillLevel: undefined,
                },
            });
        }
    };

    const handleSkillLevelChange = (side: SideKey, skillLevel: SkillLevelSettings | undefined) => {
        onSidesChange({
            ...sides,
            [side]: { ...sides[side], skillLevel },
        });
    };

    const handleTimeChange = (side: SideKey, field: "mainMs" | "byoyomiMs", inputValue: string) => {
        const parsed = Number(inputValue);
        if (Number.isNaN(parsed) || parsed < 0) return;
        const MAX_SECONDS = 86400;
        const clampedSeconds = Math.min(Math.floor(parsed), MAX_SECONDS);
        onTimeSettingsChange({
            ...timeSettings,
            [side]: {
                ...timeSettings[side],
                [field]: clampedSeconds * 1000,
            },
        });
    };

    const handleTimeEnabledChange = (side: SideKey, enabled: boolean) => {
        onTimeSettingsChange({
            ...timeSettings,
            [side]: {
                ...timeSettings[side],
                enabled,
            },
        });
    };

    const sideColumn = (side: SideKey, hasBorder: boolean) => {
        const setting = sides[side];
        const selectorValue = getSelectorValue(side, setting);
        const nnueSelection = side === "sente" ? senteNnueSelection : goteNnueSelection;
        const missing = /^(preset|nnue):/.test(selectorValue)
            ? missingNnueSelectionOption(nnueSelection, {
                  presetKeys: presets.map((preset) => preset.config.presetKey),
                  nnueList,
                  isPresetsLoading,
              })
            : null;

        return (
            <div
                className={`flex flex-col gap-2 ${hasBorder ? "border-r-2 border-wafuu-sumi/20 pr-3" : "pl-3"}`}
            >
                <div className={labelClassName}>
                    <span>{t("match.matchSettings.playerLabel")}</span>
                    <Select
                        value={selectorValue}
                        onValueChange={(value) => handlePlayerChange(side, value)}
                        disabled={settingsLocked}
                    >
                        <SelectTrigger
                            title={
                                settingsLocked
                                    ? t("match.matchSettings.lockedInGameLabel")
                                    : undefined
                            }
                        >
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {missing && (
                                <SelectItem value={missing.value}>
                                    <span className="flex items-center gap-1.5">
                                        <PlayerIcon
                                            side="sente"
                                            isAI
                                            presetKey={nnueSelection.presetKey}
                                            showBorder={false}
                                            size="xs"
                                        />
                                        {missing.label}
                                    </span>
                                </SelectItem>
                            )}
                            <SelectItem value="human">
                                {t("match.matchSettings.humanOption")}
                            </SelectItem>
                            {/* プリセット NNUE（未ダウンロードでも選択可能） */}
                            {presets.map((preset) => (
                                <SelectItem
                                    key={preset.config.presetKey}
                                    value={`preset:${preset.config.presetKey}`}
                                >
                                    <span className="flex items-center gap-1.5">
                                        <PlayerIcon
                                            side="sente"
                                            isAI
                                            presetKey={preset.config.presetKey}
                                            showBorder={false}
                                            size="xs"
                                        />
                                        {preset.config.displayName}
                                    </span>
                                </SelectItem>
                            ))}
                            {/* カスタム NNUE（ダウンロード済み） */}
                            {customNnueList.map((nnue) => (
                                <SelectItem key={nnue.id} value={`nnue:${nnue.id}`}>
                                    <span className="flex items-center gap-1.5">
                                        <PlayerIcon
                                            side="sente"
                                            isAI
                                            presetKey={null}
                                            showBorder={false}
                                            size="xs"
                                        />
                                        {nnue.displayName}
                                    </span>
                                </SelectItem>
                            ))}
                            <SelectItem value="material">
                                <span className="flex items-center gap-1.5">
                                    <PlayerIcon
                                        side="sente"
                                        isAI
                                        presetKey={null}
                                        showBorder={false}
                                        size="xs"
                                    />
                                    {t("match.batchAnalysis.lightweightAiOption")}
                                </span>
                            </SelectItem>
                            {/* 外部エンジン */}
                            {externalEngines.map((engine) => (
                                <SelectItem key={engine.id} value={`ext:${engine.id}`}>
                                    <span className="flex items-center gap-1.5">
                                        <PlayerIcon
                                            side="sente"
                                            isAI
                                            presetKey={null}
                                            showBorder={false}
                                            size="xs"
                                        />
                                        {engine.label}
                                    </span>
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                {/* レイアウトシフト防止のため固定高さを確保 */}
                <div className="min-h-[4rem] flex items-center">
                    {setting.role === "engine" ? (
                        <SkillLevelSelector
                            value={setting.skillLevel}
                            onChange={(skillLevel) => handleSkillLevelChange(side, skillLevel)}
                            disabled={settingsLocked}
                        />
                    ) : (
                        <div className="flex items-center justify-between gap-2 w-full">
                            <span className="text-xs text-wafuu-sumi-light">
                                {t("match.matchSettings.timeLimitLabel")}
                            </span>
                            <Switch
                                checked={timeSettings[side].enabled}
                                onCheckedChange={(enabled) =>
                                    handleTimeEnabledChange(side, enabled)
                                }
                                disabled={settingsLocked}
                            />
                        </div>
                    )}
                </div>
                {isDevMode && (
                    <div className={labelClassName}>
                        <span>{t("match.matchSettings.threadsLabel")}</span>
                        <NativeSelect
                            value={String(
                                clampThreads(
                                    engineThreads[side],
                                    threadCapOf(engineOptions, [sides[side].engineId]),
                                ),
                            )}
                            disabled={settingsLocked}
                            onChange={(e) =>
                                onEngineThreadsChange({
                                    ...engineThreads,
                                    [side]: Number(e.target.value),
                                })
                            }
                        >
                            {threadOptionsFor(side).map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                </option>
                            ))}
                        </NativeSelect>
                        <span className="text-xs text-wafuu-sumi-light">
                            {t("match.matchSettings.autoThreadsNote")}
                        </span>
                    </div>
                )}
                <div className={labelClassName}>
                    <span>{t("match.matchSettings.mainTimeSecondsLabel")}</span>
                    <Input
                        type="number"
                        min={0}
                        max={86400}
                        value={Math.floor(timeSettings[side].mainMs / 1000)}
                        disabled={settingsLocked || !timeSettings[side].enabled}
                        title={
                            settingsLocked
                                ? t("match.matchSettings.lockedInGameLabel")
                                : !timeSettings[side].enabled
                                  ? t("match.matchSettings.enableTimeLimitMessage")
                                  : undefined
                        }
                        className={inputClassName}
                        onChange={(e) => handleTimeChange(side, "mainMs", e.target.value)}
                    />
                </div>
                <div className={labelClassName}>
                    <span>{t("match.matchSettings.byoyomiSecondsLabel")}</span>
                    <Input
                        type="number"
                        min={0}
                        max={86400}
                        value={Math.floor(timeSettings[side].byoyomiMs / 1000)}
                        disabled={settingsLocked || !timeSettings[side].enabled}
                        title={
                            settingsLocked
                                ? t("match.matchSettings.lockedInGameLabel")
                                : !timeSettings[side].enabled
                                  ? t("match.matchSettings.enableTimeLimitMessage")
                                  : undefined
                        }
                        className={inputClassName}
                        onChange={(e) => handleTimeChange(side, "byoyomiMs", e.target.value)}
                    />
                </div>
            </div>
        );
    };

    return (
        <div className="w-96 max-h-[calc(100dvh-5rem)] self-center overflow-y-auto bg-wafuu-washi-warm border border-border rounded-xl p-4 flex flex-col gap-6">
            {/* 対局設定 */}
            <div className={sectionClassName}>
                {/* 先手/後手ラベル + 入替ボタン */}
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1 mb-1">
                    <div className="text-xs font-semibold text-wafuu-shu text-center">
                        {t("match.matchSettings.markedSenteHeading")}
                    </div>
                    <button
                        type="button"
                        onClick={() => {
                            onSidesChange({ sente: sides.gote, gote: sides.sente });
                            onTimeSettingsChange({
                                sente: timeSettings.gote,
                                gote: timeSettings.sente,
                            });
                            onSenteNnueSelectionChange(goteNnueSelection);
                            onGoteNnueSelectionChange(senteNnueSelection);
                            onPassRightsSettingsChange({
                                ...passRightsSettings,
                                senteInitialCount: passRightsSettings.goteInitialCount,
                                goteInitialCount: passRightsSettings.senteInitialCount,
                            });
                        }}
                        disabled={settingsLocked}
                        title={
                            settingsLocked
                                ? t("match.matchSettings.lockedInGameLabel")
                                : t("match.matchSettings.swapSidesButton")
                        }
                        className="px-1.5 py-0.5 text-sm text-wafuu-sumi-light hover:text-wafuu-kincha hover:bg-wafuu-kincha/10 rounded transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        ⇄
                    </button>
                    <div className="text-xs font-semibold text-wafuu-ai text-center">
                        {t("match.matchSettings.markedGoteHeading")}
                    </div>
                </div>
                {/* 先手/後手設定 */}
                <div className="grid grid-cols-2">
                    {sideColumn("sente", true)}
                    {sideColumn("gote", false)}
                </div>

                {/* 変則ルール */}
                <button
                    type="button"
                    onClick={onOpenPassRightsSettings}
                    disabled={settingsLocked}
                    title={
                        settingsLocked
                            ? t("match.matchSettings.lockedInGameLabel")
                            : t("match.matchSettings.openVariantRulesButton")
                    }
                    className="w-full text-left px-3 py-2 rounded-lg text-sm text-wafuu-sumi bg-wafuu-washi border-2 border-border shadow-sm hover:shadow-md hover:-translate-y-0.5 hover:border-wafuu-kincha transition-all disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:shadow-sm disabled:hover:translate-y-0 disabled:hover:border-border flex items-center gap-2"
                >
                    <span>🎲</span>
                    <span>
                        {t("match.matchSettings.variantRulesButton")}
                        {passRightsSettings.enabled && (
                            <span className="ml-2 text-xs text-wafuu-sumi-light">
                                {t("match.matchSettings.passRightsSummary", {
                                    sente: passRightsSettings.senteInitialCount,
                                    gote: passRightsSettings.goteInitialCount,
                                })}
                            </span>
                        )}
                    </span>
                </button>

                {onAnalysisEngineIdChange && availableEngines.length > 1 && (
                    <div className={labelClassName}>
                        <span>{t("match.matchSettings.analysisEngineHeading")}</span>
                        <NativeSelect
                            value={analysisEngineId ?? internalEngineId}
                            disabled={settingsLocked}
                            onChange={(e) => onAnalysisEngineIdChange(e.target.value)}
                        >
                            {availableEngines.map((engine) => (
                                <option key={engine.id} value={engine.id}>
                                    {engine.label}
                                </option>
                            ))}
                        </NativeSelect>
                    </div>
                )}
            </div>

            {/* NNUE 管理 */}
            <button
                type="button"
                onClick={onOpenNnueManager}
                className="w-full text-left px-3 py-2 rounded-lg text-sm text-wafuu-sumi bg-wafuu-washi border-2 border-border shadow-sm hover:shadow-md hover:-translate-y-0.5 hover:border-wafuu-kincha transition-all flex items-center gap-2"
            >
                <span>📁</span>
                <span>{t("match.matchSettings.modelHeading")}</span>
            </button>

            {/* 外部エンジン管理（available な場合のみ） */}
            {onOpenEngineManager && (
                <button
                    type="button"
                    onClick={onOpenEngineManager}
                    className="w-full text-left px-3 py-2 rounded-lg text-sm text-wafuu-sumi bg-wafuu-washi border-2 border-border shadow-sm hover:shadow-md hover:-translate-y-0.5 hover:border-wafuu-kincha transition-all flex items-center gap-2"
                >
                    <span>⚙️</span>
                    <span>{t("match.matchSettings.manageEnginesButton")}</span>
                </button>
            )}

            <ActiveEngineSettingsButtons
                sides={sides}
                analysisEngineId={analysisEngineId}
                engineOptions={engineOptions}
                onOpenEngineSettings={onOpenEngineSettings}
            />

            {/* 表示設定 */}
            <div className="overflow-hidden rounded-lg border-2 border-border bg-wafuu-washi shadow-sm">
                <button
                    type="button"
                    onClick={onDisplaySettingsToggle ?? onOpenDisplaySettings}
                    aria-expanded={displaySettingsOpen}
                    aria-controls="board-display-settings"
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-wafuu-sumi transition-colors hover:bg-border focus-visible:focus-ring-inset"
                >
                    <span aria-hidden="true">👁️</span>
                    <span className="flex-1">{t("match.displaySettings.heading")}</span>
                    <ChevronIcon expanded={displaySettingsOpen} />
                </button>
                {displaySettingsPanel}
            </div>
        </div>
    );
}
