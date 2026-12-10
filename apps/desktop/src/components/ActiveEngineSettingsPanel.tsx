import type {
    EngineRegistration,
    EngineRegistryService,
    EngineSessionService,
    OptionValue,
} from "@shogi/engine-tauri";
import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/components/button";
import { DialogClose } from "@shogi/ui/components/dialog";
import { engineErrorText } from "@shogi/ui/components/engineOperationMessage";
import { Sheet, SheetContent, SheetTitle } from "@shogi/ui/components/sheet";
import type { ReactElement } from "react";
import { useEffect, useRef, useState } from "react";
import { UsiOptionForm } from "./UsiOptionForm";

interface ActiveEngineSettingsPanelProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    engine: {
        registration: EngineRegistration;
        sessionId: string;
        label: string;
    } | null;
    registryService: EngineRegistryService;
    sessionService: EngineSessionService;
}

export function ActiveEngineSettingsPanel({
    open,
    onOpenChange,
    engine,
    registryService,
    sessionService,
}: ActiveEngineSettingsPanelProps): ReactElement | null {
    const opener = useRef<HTMLElement | null>(null);
    const [savedValues, setSavedValues] = useState<OptionValue[]>([]);
    const [currentValues, setCurrentValues] = useState<OptionValue[]>([]);
    const [applyError, setApplyError] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(false);

    // debounce用: option名ごとにタイマーを管理
    const debounceTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

    // Load saved options when engine changes
    useEffect(() => {
        // engine変更時に即座にstateをリセット＋stale timerをクリア
        setSavedValues([]);
        setCurrentValues([]);
        setApplyError(null);
        for (const timer of debounceTimers.current.values()) {
            clearTimeout(timer);
        }
        debounceTimers.current.clear();

        if (!engine) {
            setIsLoading(false);
            return;
        }

        let stale = false;
        setIsLoading(true);

        registryService
            .loadOptions(engine.registration.id)
            .then((opts) => {
                if (stale) return;
                setSavedValues(opts);
                setCurrentValues(opts);
            })
            .catch((e) => {
                if (stale) return;
                console.error("Failed to load engine options:", e);
            })
            .finally(() => {
                if (stale) return;
                setIsLoading(false);
            });

        return () => {
            stale = true;
        };
    }, [engine, registryService]);

    // Cleanup debounce timers on unmount
    useEffect(() => {
        const timers = debounceTimers.current;
        return () => {
            for (const timer of timers.values()) {
                clearTimeout(timer);
            }
            timers.clear();
        };
    }, []);

    if (!engine) return null;

    const { registration, sessionId, label } = engine;

    const sendSetOption = async (name: string, value: string | number | boolean) => {
        try {
            await sessionService.setOption(sessionId, name, value);
        } catch (e) {
            setApplyError(
                t("desktop.activeEngineSettings.applyError", {
                    detail: engineErrorText(e),
                }),
            );
        }
    };

    const handleOptionChange = (name: string, value: string | number | boolean) => {
        setApplyError(null);
        setCurrentValues((previous) => [
            ...previous.filter((item) => item.name !== name),
            { name, value },
        ]);

        // Debounced live apply（string/spin型はキーストロークごとにIPCが飛ぶのを防止）
        const existing = debounceTimers.current.get(name);
        if (existing) clearTimeout(existing);
        const timer = setTimeout(() => {
            debounceTimers.current.delete(name);
            void sendSetOption(name, value);
        }, 300);
        debounceTimers.current.set(name, timer);
    };

    const handleButtonClick = async (name: string) => {
        setApplyError(null);
        try {
            await sessionService.sendButton(sessionId, name);
        } catch (e) {
            setApplyError(
                t("desktop.activeEngineSettings.commandError", {
                    detail: engineErrorText(e),
                }),
            );
        }
    };

    const handleSaveAsDefault = async () => {
        await registryService.saveOptions(registration.id, currentValues);
        setSavedValues([...currentValues]);
    };

    // 対称な差分チェック
    const hasDiff =
        currentValues.some((cv) => {
            const sv = savedValues.find((s) => s.name === cv.name);
            return !sv || String(cv.value) !== String(sv.value);
        }) || savedValues.some((sv) => !currentValues.find((cv) => cv.name === sv.name));

    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent
                side="right"
                onOpenAutoFocus={() => {
                    opener.current =
                        document.activeElement instanceof HTMLElement
                            ? document.activeElement
                            : null;
                }}
                onCloseAutoFocus={(event) => {
                    if (opener.current?.isConnected) {
                        event.preventDefault();
                        opener.current.focus();
                    }
                }}
                className="flex w-96 max-w-full flex-col gap-0 bg-wafuu-washi-warm p-0"
            >
                <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border p-4">
                    <SheetTitle className="text-sm font-semibold text-wafuu-sumi">
                        {label}
                    </SheetTitle>
                    <DialogClose className="shrink-0 text-xs text-wafuu-sumi-light hover:text-wafuu-sumi">
                        {t("common.closeButton")}
                    </DialogClose>
                </header>

                <div className="p-4 overflow-y-auto flex-1 flex flex-col gap-3">
                    {applyError && (
                        <div className="text-xs text-destructive bg-destructive/10 p-2 rounded">
                            {applyError}
                        </div>
                    )}

                    <div className="text-xs text-wafuu-sumi-light">
                        {isLoading
                            ? t("desktop.activeEngineSettings.loadingMessage")
                            : t("desktop.activeEngineSettings.immediateChangesDescription")}
                    </div>

                    {!isLoading && (
                        <>
                            <UsiOptionForm
                                options={registration.options}
                                values={currentValues}
                                onOptionChange={handleOptionChange}
                                onButtonClick={handleButtonClick}
                            />

                            <div className="border-t border-border pt-3 flex items-center gap-2">
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={handleSaveAsDefault}
                                    disabled={!hasDiff}
                                >
                                    {t("desktop.activeEngineSettings.saveDefaultButton")}
                                </Button>
                                {hasDiff && (
                                    <span className="text-xs text-wafuu-shu">
                                        {t("desktop.activeEngineSettings.unsavedMessage")}
                                    </span>
                                )}
                            </div>
                        </>
                    )}
                </div>
            </SheetContent>
        </Sheet>
    );
}
