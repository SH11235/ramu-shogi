import { t } from "@shogi/i18n";

/**
 * CSA接続設定パネル
 *
 * サーバー接続情報、エンジン設定、時間設定、対局設定、棋譜保存設定のフォーム。
 * 設定の保存/読み込みは Tauri コマンド経由で行う。
 */

import { engineErrorText } from "@shogi/ui/components/engineOperationMessage";
import { Button } from "@shogi/ui/primitives/button";
import { Input } from "@shogi/ui/primitives/input";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@shogi/ui/primitives/select";
import { Switch } from "@shogi/ui/primitives/switch";
import { invoke } from "@tauri-apps/api/core";
import type { ReactElement } from "react";
import { useEffect, useState } from "react";

import type { CsaConfig } from "./useCsaGame";

// ─── Types ───

interface ExternalEngine {
    id: string;
    displayName: string;
}

interface CsaSettingsPanelProps {
    onStart: (config: CsaConfig) => void;
    lastConfig?: CsaConfig | null;
}

// ─── Default Config ───

function createDefaultConfig(): CsaConfig {
    return {
        server: {
            host: "",
            port: 4081,
            user_id: "",
            password: "",
            floodgate: false,
            tcp_keepalive: true,
        },
        engine: {
            // 内蔵エンジン (rshogi-core 直駆動) と外部 USI エンジンの両方が利用可能。
            // default は外部エンジン (既存 UX を維持)。
            type: "external",
            registration_id: null,
            options: {},
            ponder: false,
            startup_timeout_sec: 30,
        },
        time: {
            margin_ms: 2500,
        },
        game: {
            max_games: 1,
            restart_engine_every_game: false,
        },
        record: {
            save_dir: "",
        },
        reconnect: null,
    };
}

// ─── Component ───

export function CsaSettingsPanel({ onStart, lastConfig }: CsaSettingsPanelProps): ReactElement {
    const [config, setConfig] = useState<CsaConfig>(() => lastConfig ?? createDefaultConfig());
    const [loadingConfig, setLoadingConfig] = useState(!lastConfig);
    const [externalEngines, setExternalEngines] = useState<ExternalEngine[]>([]);
    const [saveMessage, setSaveMessage] = useState<string | null>(null);

    // 設定読み込み + エンジンリスト取得（マウント時）
    useEffect(() => {
        let active = true;
        if (!lastConfig) {
            invoke<unknown>("csa_load_config")
                .then((loaded) => {
                    if (active && loaded && typeof loaded === "object") {
                        setConfig(mergeConfig(createDefaultConfig(), loaded as Partial<CsaConfig>));
                    }
                })
                .catch((e) => {
                    if (!active) return;
                    console.error("CSA設定の読み込みに失敗:", e);
                    setSaveMessage(t("desktop.csaSettings.loadSavedError"));
                })
                .finally(() => {
                    if (active) setLoadingConfig(false);
                });
        }

        invoke<ExternalEngine[]>("usi_engine_list")
            .then(setExternalEngines)
            .catch((e) => {
                console.error("エンジンリスト取得に失敗:", e);
            });
        return () => {
            active = false;
        };
    }, [lastConfig]);

    const updateServer = (patch: Partial<CsaConfig["server"]>) => {
        setConfig((prev) => ({ ...prev, server: { ...prev.server, ...patch } }));
    };

    const updateEngine = (patch: Partial<CsaConfig["engine"]>) => {
        setConfig((prev) => ({ ...prev, engine: { ...prev.engine, ...patch } }));
    };

    const updateTime = (patch: Partial<CsaConfig["time"]>) => {
        setConfig((prev) => ({ ...prev, time: { ...prev.time, ...patch } }));
    };

    const updateGame = (patch: Partial<CsaConfig["game"]>) => {
        setConfig((prev) => ({ ...prev, game: { ...prev.game, ...patch } }));
    };

    const updateRecord = (patch: Partial<CsaConfig["record"]>) => {
        setConfig((prev) => ({ ...prev, record: { ...prev.record, ...patch } }));
    };

    const applyFloodgatePreset = () => {
        updateServer({
            host: "wdoor.c.u-tokyo.ac.jp",
            port: 4081,
            floodgate: true,
        });
    };

    const handleSave = async () => {
        try {
            await invoke("csa_save_config", { config });
            setSaveMessage(t("desktop.csaSettings.savedMessage"));
            setTimeout(() => setSaveMessage(null), 2000);
        } catch (e) {
            setSaveMessage(
                t("desktop.csaSettings.saveError", {
                    detail: engineErrorText(e),
                }),
            );
        }
    };

    const handleStart = () => {
        onStart(config);
    };

    const isValid =
        config.server.host.trim().length > 0 &&
        config.server.port >= 1 &&
        config.server.port <= 65535 &&
        config.server.user_id.length > 0 &&
        config.server.password.length > 0 &&
        (config.engine.type !== "external" || (config.engine.registration_id ?? "").length > 0);

    return (
        <fieldset
            disabled={loadingConfig}
            aria-busy={loadingConfig}
            aria-label={t("desktop.csaSettings.formLabel")}
            className="min-w-0 space-y-5"
        >
            {/* サーバー設定 */}
            <section className="space-y-2">
                <h3 className="text-sm font-semibold text-wafuu-sumi">
                    {t("desktop.csaSettings.serverHeading")}
                </h3>
                <div className="grid grid-cols-2 gap-2">
                    <FieldRow label={t("desktop.csaSettings.hostLabel")} htmlFor="csa-host">
                        <Input
                            id="csa-host"
                            value={config.server.host}
                            onChange={(e) => updateServer({ host: e.target.value })}
                            placeholder={t("desktop.csaSettings.hostPlaceholder")}
                            className="h-8 text-xs"
                        />
                    </FieldRow>
                    <FieldRow label={t("desktop.csaSettings.portLabel")} htmlFor="csa-port">
                        <Input
                            id="csa-port"
                            type="number"
                            value={config.server.port}
                            onChange={(e) => updateServer({ port: Number(e.target.value) })}
                            className="h-8 text-xs"
                        />
                    </FieldRow>
                    <FieldRow label={t("desktop.csaSettings.userIdLabel")} htmlFor="csa-user">
                        <Input
                            id="csa-user"
                            value={config.server.user_id}
                            onChange={(e) => updateServer({ user_id: e.target.value })}
                            className="h-8 text-xs"
                        />
                    </FieldRow>
                    <FieldRow label={t("desktop.csaSettings.passwordLabel")} htmlFor="csa-password">
                        <Input
                            id="csa-password"
                            type="password"
                            value={config.server.password}
                            onChange={(e) => updateServer({ password: e.target.value })}
                            className="h-8 text-xs"
                        />
                    </FieldRow>
                </div>
                <div className="flex items-center gap-3">
                    <Button variant="outline" size="sm" onClick={applyFloodgatePreset}>
                        {t("desktop.csaSettings.floodgatePresetButton")}
                    </Button>
                    <label
                        htmlFor="csa-floodgate"
                        className="flex items-center gap-2 text-xs text-wafuu-sumi-light"
                    >
                        <Switch
                            id="csa-floodgate"
                            checked={config.server.floodgate}
                            onCheckedChange={(checked: boolean) =>
                                updateServer({ floodgate: checked })
                            }
                        />
                        {t("desktop.csaSettings.floodgateModeLabel")}
                    </label>
                </div>
            </section>

            {/* エンジン設定 */}
            <section className="space-y-2">
                <h3 className="text-sm font-semibold text-wafuu-sumi">
                    {t("desktop.csaSettings.engineHeading")}
                </h3>
                <div className="grid grid-cols-2 gap-2">
                    <FieldRow
                        label={t("desktop.csaSettings.engineTypeLabel")}
                        htmlFor="csa-engine-type"
                    >
                        <Select
                            value={config.engine.type}
                            onValueChange={(value: string) =>
                                updateEngine({
                                    type: value as "builtin" | "external",
                                    registration_id:
                                        value === "builtin" ? null : config.engine.registration_id,
                                })
                            }
                        >
                            <SelectTrigger id="csa-engine-type" className="h-8 text-xs">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="builtin">
                                    {t("common.internalEngineLabel")}
                                </SelectItem>
                                <SelectItem value="external">
                                    {t("desktop.csaSettings.externalEngineOption")}
                                </SelectItem>
                            </SelectContent>
                        </Select>
                    </FieldRow>
                    {config.engine.type === "external" && (
                        <FieldRow
                            label={t("desktop.csaSettings.externalEngineLabel")}
                            htmlFor="csa-external-engine"
                        >
                            <Select
                                value={config.engine.registration_id ?? ""}
                                onValueChange={(value: string) =>
                                    updateEngine({ registration_id: value || null })
                                }
                            >
                                <SelectTrigger id="csa-external-engine" className="h-8 text-xs">
                                    <SelectValue
                                        placeholder={t("desktop.csaSettings.enginePlaceholder")}
                                    />
                                </SelectTrigger>
                                <SelectContent>
                                    {externalEngines.map((eng) => (
                                        <SelectItem key={eng.id} value={eng.id}>
                                            {eng.displayName}
                                        </SelectItem>
                                    ))}
                                    {externalEngines.length === 0 && (
                                        <SelectItem value="" disabled>
                                            {t("desktop.csaSettings.noEnginesOption")}
                                        </SelectItem>
                                    )}
                                </SelectContent>
                            </Select>
                        </FieldRow>
                    )}
                </div>
                <label
                    htmlFor="csa-ponder"
                    className="flex items-center gap-2 text-xs text-wafuu-sumi-light"
                >
                    <Switch
                        id="csa-ponder"
                        checked={config.engine.ponder}
                        onCheckedChange={(checked: boolean) => updateEngine({ ponder: checked })}
                    />
                    {t("desktop.csaSettings.ponderLabel")}
                </label>
            </section>

            {/* 時間設定 */}
            <section className="space-y-2">
                <h3 className="text-sm font-semibold text-wafuu-sumi">
                    {t("desktop.csaSettings.timeHeading")}
                </h3>
                <FieldRow label={t("desktop.csaSettings.marginLabel")} htmlFor="csa-margin">
                    <Input
                        id="csa-margin"
                        type="number"
                        value={config.time.margin_ms}
                        onChange={(e) => updateTime({ margin_ms: Number(e.target.value) })}
                        className="h-8 text-xs w-32"
                    />
                </FieldRow>
            </section>

            {/* 対局設定 */}
            <section className="space-y-2">
                <h3 className="text-sm font-semibold text-wafuu-sumi">
                    {t("desktop.csaSettings.gameHeading")}
                </h3>
                <FieldRow label={t("desktop.csaSettings.maxGamesLabel")} htmlFor="csa-max-games">
                    <Input
                        id="csa-max-games"
                        type="number"
                        value={config.game.max_games}
                        onChange={(e) => updateGame({ max_games: Number(e.target.value) })}
                        min={1}
                        className="h-8 text-xs w-32"
                    />
                </FieldRow>
            </section>

            {/* 棋譜保存設定 */}
            <section className="space-y-2">
                <h3 className="text-sm font-semibold text-wafuu-sumi">
                    {t("desktop.csaSettings.recordHeading")}
                </h3>
                <FieldRow
                    label={t("desktop.csaSettings.saveDirectoryLabel")}
                    htmlFor="csa-save-dir"
                >
                    <Input
                        id="csa-save-dir"
                        value={config.record.save_dir}
                        onChange={(e) => updateRecord({ save_dir: e.target.value })}
                        placeholder={t("desktop.csaSettings.saveDirectoryPlaceholder")}
                        className="h-8 text-xs"
                    />
                </FieldRow>
            </section>

            {/* アクションボタン */}
            <div className="flex items-center gap-3 pt-2">
                <Button onClick={handleStart} disabled={!isValid}>
                    {t("desktop.csaSettings.connectButton")}
                </Button>
                <Button variant="outline" onClick={handleSave}>
                    {t("desktop.csaSettings.saveButton")}
                </Button>
                <span role="status" className="text-xs text-wafuu-sumi-light">
                    {loadingConfig ? t("desktop.csaSettings.loadingMessage") : saveMessage}
                </span>
            </div>
        </fieldset>
    );
}

// ─── FieldRow ───

function FieldRow({
    label,
    htmlFor,
    children,
}: {
    label: string;
    htmlFor: string;
    children: ReactElement;
}): ReactElement {
    return (
        <div className="space-y-1">
            <label htmlFor={htmlFor} className="text-xs font-medium text-wafuu-sumi-light block">
                {label}
            </label>
            {children}
        </div>
    );
}

// ─── Helpers ───

/** 保存済み設定をデフォルトにマージする（部分的な保存に対応） */
function mergeConfig(base: CsaConfig, loaded: Partial<CsaConfig>): CsaConfig {
    return {
        server: { ...base.server, ...(loaded.server ?? {}) },
        engine: { ...base.engine, ...(loaded.engine ?? {}) },
        time: { ...base.time, ...(loaded.time ?? {}) },
        game: { ...base.game, ...(loaded.game ?? {}) },
        record: { ...base.record, ...(loaded.record ?? {}) },
        reconnect: loaded.reconnect ?? base.reconnect,
    };
}
