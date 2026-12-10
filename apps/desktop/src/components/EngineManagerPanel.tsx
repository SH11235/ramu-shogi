import type {
    EngineRegistration,
    EngineRegistryService,
    OptionValue,
    PreviewSessionService,
    PreviewSessionStatus,
} from "@shogi/engine-tauri";
import { t } from "@shogi/i18n";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@shogi/ui/components/alert-dialog";
import { Button } from "@shogi/ui/components/button";
import { Input } from "@shogi/ui/components/input";
import { open } from "@tauri-apps/plugin-dialog";
import type { ReactElement } from "react";
import { useEffect, useRef, useState } from "react";
import { UsiOptionForm } from "./UsiOptionForm";

type RegistrationState = "idle" | "probing" | "saving" | "error";

interface EngineManagerPanelProps {
    registryService: EngineRegistryService;
    previewSessionService: PreviewSessionService;
    onOpenNnueLibrary: () => void;
    onEnginesChange?: (engines: EngineRegistration[]) => void;
}

function deriveDisplayName(path: string, probedName: string): string {
    if (probedName) {
        return probedName;
    }
    const basename = path.split(/[/\\]/).pop();
    return basename && basename.length > 0 ? basename : t("desktop.engineManager.unknownFileName");
}

function PreviewStatusBadge({ status }: { status: PreviewSessionStatus }): ReactElement | null {
    switch (status.state) {
        case "idle":
            return null;
        case "starting":
            return (
                <span className="text-xs text-wafuu-kincha animate-pulse">
                    {t("desktop.engineManager.startingStatus")}
                </span>
            );
        case "ready":
            return (
                <span className="text-xs text-status-success">
                    {t("desktop.engineManager.connectedStatus")}
                </span>
            );
        case "error":
            return (
                <span className="text-xs text-destructive">
                    {t("desktop.engineManager.errorStatus", { detail: status.error })}
                </span>
            );
    }
}

export function EngineManagerPanel({
    registryService,
    previewSessionService,
    onOpenNnueLibrary,
    onEnginesChange,
}: EngineManagerPanelProps): ReactElement {
    const [engines, setEngines] = useState<EngineRegistration[]>([]);
    const [state, setState] = useState<RegistrationState>("idle");
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [listError, setListError] = useState<string | null>(null);
    const [selectedEngine, setSelectedEngine] = useState<EngineRegistration | null>(null);
    const [optionValues, setOptionValues] = useState<OptionValue[] | null>(null);
    const [previewStatus, setPreviewStatus] = useState<PreviewSessionStatus>({ state: "idle" });
    const serviceRef = useRef(previewSessionService);
    // 非同期結果のstaleness guard: 選択中のengine.idを追跡
    const selectedEngineIdRef = useRef<string | null>(null);
    const [editName, setEditName] = useState("");
    const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
    // debounce用: option名ごとにタイマーを管理
    const debounceTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

    // Cleanup preview session and debounce timers on unmount
    useEffect(() => {
        const svc = serviceRef.current;
        const timers = debounceTimers.current;
        return () => {
            void svc.dispose();
            for (const timer of timers.values()) {
                clearTimeout(timer);
            }
            timers.clear();
        };
    }, []);

    // Load engines on mount
    useEffect(() => {
        registryService
            .list()
            .then((list) => {
                setListError(null);
                setEngines(list);
                onEnginesChange?.(list);
            })
            .catch((e: unknown) => {
                setListError(e instanceof Error ? e.message : String(e));
            });
    }, [registryService, onEnginesChange]);

    const refreshEngines = async () => {
        try {
            const list = await registryService.list();
            setListError(null);
            setEngines(list);
            onEnginesChange?.(list);
        } catch (e) {
            setListError(e instanceof Error ? e.message : String(e));
        }
    };

    const handleRegister = async () => {
        setErrorMessage(null);
        try {
            const path = await open({
                title: t("desktop.engineManager.filePickerTitle"),
                multiple: false,
                directory: false,
            });
            if (!path) return;
            if (/\.nnue$/i.test(path)) {
                throw new Error(t("desktop.engineManager.nnueFileError"));
            }
            setState("probing");
            const probeResult = await registryService.probe(path).catch((error: unknown) => {
                if (!/\.bin$/i.test(path)) throw error;
                const detail = error instanceof Error ? error.message : String(error);
                throw new Error(t("desktop.engineManager.binFileError", { detail }));
            });
            const displayName = deriveDisplayName(path, probeResult.name);

            setState("saving");
            const registration: EngineRegistration = {
                id: crypto.randomUUID(),
                path,
                displayName,
                author: probeResult.author,
                options: probeResult.options,
            };
            await registryService.save(registration);
            await refreshEngines();
            setState("idle");
        } catch (e) {
            setState("error");
            setErrorMessage(e instanceof Error ? e.message : String(e));
        }
    };

    const handleDeleteConfirmed = async (id: string) => {
        setErrorMessage(null);
        try {
            await registryService.delete(id);
        } catch (e) {
            setDeleteTarget(null);
            setErrorMessage(e instanceof Error ? e.message : String(e));
            return;
        }
        if (selectedEngine?.id === id) {
            await previewSessionService.dispose();
            setPreviewStatus({ state: "idle" });
            setSelectedEngine(null);
            setOptionValues(null);
        }
        setDeleteTarget(null);
        await refreshEngines();
    };

    const handleSelectEngine = async (engine: EngineRegistration) => {
        const engineId = engine.id;
        selectedEngineIdRef.current = engineId;
        // エンジン切替時に古い debounce timer をクリア
        for (const timer of debounceTimers.current.values()) {
            clearTimeout(timer);
        }
        debounceTimers.current.clear();
        setSelectedEngine(engine);
        setOptionValues(null);
        setPreviewStatus({ state: "idle" });
        setErrorMessage(null);
        setEditName(engine.displayName);

        let opts: OptionValue[];
        try {
            opts = await registryService.loadOptions(engineId);
        } catch (error) {
            if (selectedEngineIdRef.current === engineId) {
                setErrorMessage(
                    t("desktop.engineManager.loadOptionsError", {
                        detail: error instanceof Error ? error.message : String(error),
                    }),
                );
            }
            return;
        }
        // Staleness check: 別エンジンが選択されていたら無視
        if (selectedEngineIdRef.current !== engineId) return;
        setOptionValues(opts);

        // Start preview session
        setPreviewStatus({ state: "starting", registrationId: engineId });
        try {
            await previewSessionService.start(engineId);
            if (selectedEngineIdRef.current !== engineId) return;
            setPreviewStatus(previewSessionService.getStatus());
        } catch {
            if (selectedEngineIdRef.current !== engineId) return;
            setPreviewStatus(previewSessionService.getStatus());
        }
    };

    const handleRetryPreview = async () => {
        if (!selectedEngine) return;
        setPreviewStatus({ state: "starting", registrationId: selectedEngine.id });
        try {
            await previewSessionService.start(selectedEngine.id);
            setPreviewStatus(previewSessionService.getStatus());
        } catch {
            setPreviewStatus(previewSessionService.getStatus());
        }
    };

    const handleOptionChange = (name: string, value: string | number | boolean) => {
        if (!selectedEngine || !optionValues) return;
        const newValues = [...optionValues];
        const idx = newValues.findIndex((v) => v.name === name);
        if (idx >= 0) {
            newValues[idx] = { name, value };
        } else {
            newValues.push({ name, value });
        }
        setOptionValues(newValues);
        void registryService.saveOptions(selectedEngine.id, newValues).catch((error: unknown) => {
            setErrorMessage(
                t("desktop.engineManager.saveOptionsError", {
                    detail: error instanceof Error ? error.message : String(error),
                }),
            );
        });

        // Debounced live apply to preview session (best-effort)
        const existing = debounceTimers.current.get(name);
        if (existing) clearTimeout(existing);
        const timer = setTimeout(() => {
            debounceTimers.current.delete(name);
            const preview = previewSessionService.getStatus();
            if (preview.state === "ready" && preview.registrationId === selectedEngine.id) {
                previewSessionService.setOption(name, value).catch(() => {
                    setPreviewStatus(previewSessionService.getStatus());
                });
            }
        }, 300);
        debounceTimers.current.set(name, timer);
    };

    const handleButtonClick = async (name: string) => {
        if (previewStatus.state !== "ready") return;
        try {
            await previewSessionService.sendButton(name);
        } catch {
            setPreviewStatus(previewSessionService.getStatus());
        }
    };

    const handleRename = async (engine: EngineRegistration, newName: string) => {
        const updated = { ...engine, displayName: newName };
        setErrorMessage(null);
        try {
            await registryService.save(updated);
        } catch (e) {
            setErrorMessage(e instanceof Error ? e.message : String(e));
            return;
        }
        await refreshEngines();
        if (selectedEngine?.id === engine.id) {
            setSelectedEngine(updated);
        }
    };

    const isPreviewReady = previewStatus.state === "ready";

    return (
        <div className="flex flex-col gap-3">
            <section className="flex flex-col items-start gap-2 border-b border-border pb-4">
                <h3 className="font-semibold text-wafuu-sumi">
                    {t("desktop.engineManager.builtInHeading")}
                </h3>
                <p className="text-sm text-wafuu-sumi-light">
                    {t("desktop.engineManager.builtInDescription")}
                </p>
                <Button variant="outline" size="sm" onClick={onOpenNnueLibrary}>
                    {t("desktop.engineManager.openLibraryButton")}
                </Button>
            </section>
            <div className="flex flex-col items-start gap-2">
                <h3 className="font-semibold text-wafuu-sumi">
                    {t("desktop.engineManager.externalHeading")}
                </h3>
                <p className="text-sm text-wafuu-sumi-light">
                    {t("desktop.engineManager.externalDescription")}
                </p>
                <Button
                    variant="outline"
                    size="sm"
                    onClick={handleRegister}
                    disabled={state === "probing" || state === "saving"}
                >
                    {state === "probing"
                        ? t("desktop.engineManager.validatingStatus")
                        : state === "saving"
                          ? t("desktop.engineManager.savingStatus")
                          : t("desktop.engineManager.registerButton")}
                </Button>
            </div>

            {errorMessage && (
                <div
                    role="alert"
                    className="text-xs text-destructive bg-destructive/10 p-2 rounded"
                >
                    {errorMessage}
                </div>
            )}
            {listError && (
                <div
                    role="alert"
                    className="text-xs text-destructive bg-destructive/10 p-2 rounded"
                >
                    {listError}
                </div>
            )}

            {/* Engine list */}
            <div className="flex flex-col gap-1">
                {listError ? null : engines.length === 0 ? (
                    <div className="text-xs text-wafuu-sumi-light py-2">
                        {t("desktop.engineManager.noEnginesMessage")}
                    </div>
                ) : (
                    <>
                        <p className="text-xs text-wafuu-sumi-light">
                            {t("desktop.engineManager.openSettingsDescription")}
                        </p>
                        {engines.map((engine) => (
                            <div
                                key={engine.id}
                                className={`flex items-center justify-between gap-2 p-2 rounded text-sm transition-colors ${
                                    selectedEngine?.id === engine.id
                                        ? "bg-wafuu-kincha/10 border border-wafuu-kincha"
                                        : "hover:bg-wafuu-washi border border-transparent"
                                }`}
                            >
                                <button
                                    type="button"
                                    onClick={() => handleSelectEngine(engine)}
                                    className="flex flex-col min-w-0 text-left cursor-pointer flex-1"
                                >
                                    <span className="truncate font-medium">
                                        {engine.displayName}
                                    </span>
                                    <span className="text-xs text-wafuu-sumi-light truncate">
                                        {engine.author}
                                    </span>
                                </button>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => setDeleteTarget(engine.id)}
                                    className="text-destructive hover:text-destructive shrink-0"
                                >
                                    {t("common.deleteButton")}
                                </Button>
                            </div>
                        ))}
                    </>
                )}
            </div>

            {/* Options for selected engine */}
            {selectedEngine && (
                <div className="border-t border-border pt-3 flex flex-col gap-2">
                    <div className="flex items-center gap-2">
                        <Input
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            onBlur={() => {
                                if (editName !== selectedEngine.displayName) {
                                    handleRename(selectedEngine, editName);
                                }
                            }}
                            onKeyDown={(e) => {
                                if (e.key === "Enter" && editName !== selectedEngine.displayName) {
                                    handleRename(selectedEngine, editName);
                                }
                            }}
                            className="text-sm font-semibold border border-border bg-wafuu-washi"
                        />
                    </div>
                    <div className="flex items-center gap-2">
                        <span className="text-xs text-wafuu-sumi-light">
                            {isPreviewReady
                                ? t("desktop.engineManager.liveOptionsHeading")
                                : t("desktop.engineManager.nextStartOptionsHeading")}
                        </span>
                        <PreviewStatusBadge status={previewStatus} />
                        {previewStatus.state === "error" && (
                            <Button variant="outline" size="sm" onClick={handleRetryPreview}>
                                {t("desktop.engineManager.restartButton")}
                            </Button>
                        )}
                    </div>
                    {optionValues && (
                        <UsiOptionForm
                            options={selectedEngine.options}
                            values={optionValues}
                            onOptionChange={handleOptionChange}
                            onButtonClick={isPreviewReady ? handleButtonClick : undefined}
                            onResetAll={async () => {
                                const defaults: OptionValue[] = selectedEngine.options
                                    .filter((o) => o.type !== "button")
                                    .map((o) => ({ name: o.name, value: o.default }));
                                setOptionValues(defaults);
                                await registryService.saveOptions(selectedEngine.id, defaults);
                            }}
                        />
                    )}
                </div>
            )}

            {/* 削除確認ダイアログ */}
            <AlertDialog
                open={deleteTarget !== null}
                onOpenChange={(open) => {
                    if (!open) setDeleteTarget(null);
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {t("desktop.engineManager.deleteTitle")}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            {t("desktop.engineManager.deleteDescription")}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t("common.dismissButton")}</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={() => {
                                if (deleteTarget) handleDeleteConfirmed(deleteTarget);
                            }}
                        >
                            {t("common.deleteButton")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
