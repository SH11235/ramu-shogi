import { detectParallelism } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import type {
    EngineClient,
    EngineEvent,
    SearchHandle,
    SearchLimits,
    ThreadInfo,
} from "@shogi/engine-client";
import { formatDateTime, formatNumber, type SimpleMessageId, t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { useEffect, useReducer, useRef, useState } from "react";
import { Button } from "./button";
import { Card, cardVariants } from "./card";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "./dialog";
import { formatEngineErrorEvent, formatEngineOperationError } from "./engineOperationMessage";
import { Input } from "./input";
import { NativeSelect } from "./native-select";
import { formatMateScore } from "./shogi-match/utils/kifFormat";
import { buildThreadOptions } from "./shogi-match/utils/threadOptions";

type PanelStatus = "idle" | "init" | "ready" | "searching" | "stopping" | "error";

type EngineLogEntry = {
    id: number;
    text: string;
    event: EngineEvent;
    timestamp: Date;
};

type LimitsFormState = {
    depth: string;
    nodes: string;
    byoyomi: string;
    movetime: string;
    ponder: boolean;
};

type UsiOptionType = "spin" | "check";

type UsiOptionDefinition = {
    name: string;
    type: UsiOptionType;
    defaultValue: number | boolean;
    min?: number;
    max?: number;
    note?: SimpleMessageId;
};

type EnginePosition = {
    label?: string;
    sfen: string;
    moves?: string[];
};

interface EngineControlPanelProps {
    engine: EngineClient;
    position?: EnginePosition;
    triggerLabel?: string;
    maxLogs?: number;
}

const DEFAULT_LIMITS: LimitsFormState = {
    depth: "",
    nodes: "",
    byoyomi: "10000",
    movetime: "",
    ponder: false,
};
const DEFAULT_MAX_LOGS = 60;

const LIMIT_INPUT_IDS = {
    depth: "engine-limit-depth",
    byoyomi: "engine-limit-byoyomi",
    nodes: "engine-limit-nodes",
    movetime: "engine-limit-movetime",
    ponder: "engine-limit-ponder",
} as const;

const USI_OPTIONS: UsiOptionDefinition[] = [
    {
        name: "Threads",
        type: "spin",
        defaultValue: 1,
        min: 1,
        max: 4,
        note: "engine.controls.threadsOptionHint",
    },
    { name: "USI_Hash", type: "spin", defaultValue: 256, min: 1, max: 4096 },
    { name: "USI_Ponder", type: "check", defaultValue: false },
    { name: "Stochastic_Ponder", type: "check", defaultValue: false },
    { name: "MultiPV", type: "spin", defaultValue: 1, min: 1, max: 500 },
    { name: "NetworkDelay", type: "spin", defaultValue: 120, min: 0, max: 10000 },
    { name: "NetworkDelay2", type: "spin", defaultValue: 1120, min: 0, max: 10000 },
    { name: "MinimumThinkingTime", type: "spin", defaultValue: 2000, min: 1000, max: 100000 },
    { name: "SlowMover", type: "spin", defaultValue: 100, min: 1, max: 1000 },
    { name: "MaxMovesToDraw", type: "spin", defaultValue: 100000, min: 0, max: 100000 },
    { name: "Skill Level", type: "spin", defaultValue: 20, min: 0, max: 20 },
    { name: "UCI_LimitStrength", type: "check", defaultValue: false },
    { name: "UCI_Elo", type: "spin", defaultValue: 0, min: 0, max: 4000 },
];

const OPTION_DEFAULTS: Record<string, string> = Object.fromEntries(
    USI_OPTIONS.map((opt) => [opt.name, String(opt.defaultValue)]),
);
const THREAD_OPTIONS = buildThreadOptions();

const surfaceClassName = cn(cardVariants({ elevation: "floating" }), "p-4 text-wafuu-sumi");
const gridClassName = "grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(160px,1fr))]";
const labelClassName = "text-xs text-wafuu-sumi-light";
const inputClassName = "bg-background";

const parseMovesText = (text: string): string[] =>
    text
        .split(/\s+/)
        .map((value) => value.trim())
        .filter((value) => value.length > 0);

function formatEvent(event: EngineEvent): string {
    if (event.type === "bestmove") {
        return event.ponder
            ? `bestmove ${event.move} (ponder ${event.ponder})`
            : `bestmove ${event.move}`;
    }
    if (event.type === "info") {
        const score =
            formatMateScore(event.scoreMate) ||
            (event.scoreCp !== undefined ? `cp ${event.scoreCp}` : "");
        const pv = event.pv && event.pv.length > 0 ? ` pv ${event.pv.join(" ")}` : "";
        return [
            `info depth ${event.depth ?? "-"}`,
            event.nodes !== undefined ? `nodes ${event.nodes}` : null,
            event.nps !== undefined ? `nps ${event.nps}` : null,
            score ? `score ${score}` : null,
            pv ? pv : null,
        ]
            .filter(Boolean)
            .join(" ");
    }
    return `error ${formatEngineErrorEvent(event)}`;
}

function parseNumber(value: string): number | undefined {
    const num = Number.parseInt(value, 10);
    return Number.isFinite(num) ? num : undefined;
}

function buildLimits(state: LimitsFormState): SearchLimits {
    const limits: SearchLimits = {};
    const depth = parseNumber(state.depth);
    if (depth !== undefined) limits.maxDepth = depth;

    const nodes = parseNumber(state.nodes);
    if (nodes !== undefined) limits.nodes = nodes;

    const byoyomi = parseNumber(state.byoyomi);
    if (byoyomi !== undefined) limits.byoyomiMs = byoyomi;

    const movetime = parseNumber(state.movetime);
    if (movetime !== undefined) limits.movetimeMs = movetime;

    return limits;
}

function nextLogId(): number {
    return Date.now() + Math.random();
}

// ---- useReducer 用の型・初期値・reducer ----

type EngineControlState = {
    status: PanelStatus;
    initialized: boolean;
    busy: boolean;
    logs: EngineLogEntry[];
    bestmove: string | null;
    latestNps: number | null;
    threadInfo: ThreadInfo | null;
    limits: LimitsFormState;
    positionSfen: string;
    positionMoves: string;
    threadSetting: number;
};

type EngineControlAction =
    | { type: "ENGINE_EVENT"; event: EngineEvent; maxLogs: number }
    | { type: "INIT_START" }
    | { type: "INIT_DONE" }
    | { type: "SEARCH_START" }
    | { type: "STOP_START" }
    | { type: "STOP_DONE" }
    | { type: "SET_BUSY"; busy: boolean }
    | { type: "SET_THREAD_INFO"; threadInfo: ThreadInfo | null }
    | { type: "SET_LIMITS"; limits: LimitsFormState }
    | { type: "SET_POSITION"; sfen: string; moves: string }
    | { type: "SET_THREAD_SETTING"; value: number }
    | { type: "PUSH_UI_ERROR"; message: string; maxLogs: number }
    | { type: "CLEAR_LOGS" };

function engineControlReducer(
    state: EngineControlState,
    action: EngineControlAction,
): EngineControlState {
    switch (action.type) {
        case "ENGINE_EVENT": {
            const entry: EngineLogEntry = {
                id: nextLogId(),
                text: formatEvent(action.event),
                event: action.event,
                timestamp: new Date(),
            };
            const next = [entry, ...state.logs];
            const trimmed = next.length > action.maxLogs ? next.slice(0, action.maxLogs) : next;
            const event = action.event;
            if (event.type === "bestmove") {
                return {
                    ...state,
                    logs: trimmed,
                    bestmove: event.move,
                    status: "idle",
                };
            }
            if (event.type === "info" && event.nps !== undefined) {
                return { ...state, logs: trimmed, latestNps: event.nps };
            }
            if (event.type === "error") {
                return { ...state, logs: trimmed, status: "error" };
            }
            return { ...state, logs: trimmed };
        }
        case "INIT_START":
            return { ...state, status: "init" };
        case "INIT_DONE":
            return { ...state, initialized: true, status: "ready" };
        case "SEARCH_START":
            return { ...state, status: "searching" };
        case "STOP_START":
            return { ...state, status: "stopping", busy: true };
        case "STOP_DONE":
            return { ...state, status: "idle", busy: false };
        case "SET_BUSY":
            return { ...state, busy: action.busy };
        case "SET_THREAD_INFO":
            return { ...state, threadInfo: action.threadInfo };
        case "SET_LIMITS":
            return { ...state, limits: action.limits };
        case "SET_POSITION":
            return { ...state, positionSfen: action.sfen, positionMoves: action.moves };
        case "SET_THREAD_SETTING":
            return { ...state, threadSetting: action.value };
        case "PUSH_UI_ERROR": {
            const entry: EngineLogEntry = {
                id: nextLogId(),
                text: `ui error: ${action.message}`,
                event: { type: "error", message: action.message },
                timestamp: new Date(),
            };
            const next = [entry, ...state.logs];
            const trimmed = next.length > action.maxLogs ? next.slice(0, action.maxLogs) : next;
            return { ...state, logs: trimmed, status: "error" };
        }
        case "CLEAR_LOGS":
            return { ...state, logs: [] };
    }
}

function makeInitialState(position: { sfen: string; moves?: string[] }): EngineControlState {
    return {
        status: "idle",
        initialized: false,
        busy: false,
        logs: [],
        bestmove: null,
        latestNps: null,
        threadInfo: null,
        limits: DEFAULT_LIMITS,
        positionSfen: position.sfen,
        positionMoves: position.moves?.join(" ") ?? "",
        threadSetting: 0,
    };
}

function normalizeOptionId(name: string): string {
    return `usi-option-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
}

export function EngineControlPanel({
    engine,
    position = { label: t("engine.controls.defaultPositionLabel"), sfen: "startpos" },
    triggerLabel = t("engine.controls.triggerButton"),
    maxLogs = DEFAULT_MAX_LOGS,
}: EngineControlPanelProps): ReactElement {
    const [open, setOpen] = useState(false);
    const [customOption, setCustomOption] = useState({ name: "", value: "" });
    const [optionValues, setOptionValues] = useState<Record<string, string>>(OPTION_DEFAULTS);

    const [state, dispatch] = useReducer(engineControlReducer, position, makeInitialState);
    const {
        status,
        initialized,
        busy,
        logs,
        bestmove,
        latestNps,
        threadInfo,
        limits,
        positionSfen,
        positionMoves,
        threadSetting,
    } = state;

    const initializedPositionRef = useRef(false);
    const handleRef = useRef<SearchHandle | null>(null);
    const lastAppliedThreadsRef = useRef<number | null>(null);

    const updateThreadInfo = () => {
        if (engine.getThreadInfo) {
            dispatch({ type: "SET_THREAD_INFO", threadInfo: engine.getThreadInfo() });
        }
    };

    useEffect(() => {
        // Update thread info on mount and when engine changes
        if (engine.getThreadInfo) {
            dispatch({ type: "SET_THREAD_INFO", threadInfo: engine.getThreadInfo() });
        }
    }, [engine]);

    useEffect(() => {
        if (initializedPositionRef.current) return;
        dispatch({
            type: "SET_POSITION",
            sfen: position.sfen,
            moves: position.moves?.join(" ") ?? "",
        });
        initializedPositionRef.current = true;
    }, [position.moves, position.sfen]);

    useEffect(() => {
        const unsubscribe = engine.subscribe((event) => {
            dispatch({ type: "ENGINE_EVENT", event, maxLogs });
            if (event.type === "bestmove") {
                handleRef.current = null;
            }
        });

        return () => {
            const handle = handleRef.current;
            if (handle) {
                handle.cancel().catch(() => undefined);
                handleRef.current = null;
            }
            unsubscribe();
        };
    }, [engine, maxLogs]);

    const pushUiError = (message: string) => {
        dispatch({ type: "PUSH_UI_ERROR", message, maxLogs });
    };

    const ensureInitialized = async (force?: boolean) => {
        if (initialized && !force) return;
        dispatch({ type: "INIT_START" });
        if (force && engine.reset) {
            await engine.reset();
        }
        // 0 (自動) は「自動（推奨: N）」ラベルどおり推奨値で初期化する
        const initThreads =
            threadSetting > 0 ? threadSetting : detectParallelism().recommendedWorkers;
        await engine.init({ threads: initThreads });
        const resolvedSfen = positionSfen.trim() || "startpos";
        await engine.loadPosition(resolvedSfen, parseMovesText(positionMoves));
        dispatch({ type: "INIT_DONE" });
        lastAppliedThreadsRef.current = initThreads;
        // Update thread info after init
        updateThreadInfo();
    };

    const applyOptions = async (): Promise<boolean> => {
        let hadError = false;
        for (const opt of USI_OPTIONS) {
            const raw = optionValues[opt.name];
            if (raw === undefined || raw === "") continue;
            if (opt.type === "check") {
                const boolValue = raw === "true" || raw === "1" || raw === "on" || raw === "yes";
                await engine.setOption(opt.name, boolValue);
                continue;
            }
            const numValue = parseNumber(raw);
            if (numValue === undefined) {
                pushUiError(
                    t("engine.controls.invalidOptionNumberError", { optionName: opt.name }),
                );
                hadError = true;
                continue;
            }
            await engine.setOption(opt.name, numValue);
        }

        if (customOption.name.trim() && customOption.value.trim()) {
            const valueText = customOption.value.trim();
            const numValue = parseNumber(valueText);
            const normalizedValue =
                valueText === "true" || valueText === "false"
                    ? valueText === "true"
                    : numValue !== undefined
                      ? numValue
                      : valueText;
            await engine.setOption(customOption.name.trim(), normalizedValue);
        }

        return !hadError;
    };

    const handleInitClick = async () => {
        if (busy) return;
        dispatch({ type: "SET_BUSY", busy: true });
        try {
            const handle = handleRef.current;
            if (handle) {
                await handle.cancel().catch(() => undefined);
                handleRef.current = null;
            }
            await ensureInitialized(true);
        } catch (error) {
            pushUiError(formatEngineOperationError(error));
        } finally {
            dispatch({ type: "SET_BUSY", busy: false });
        }
    };

    const handleStart = async () => {
        if (busy || status === "searching") return;
        dispatch({ type: "SET_BUSY", busy: true });
        try {
            const requestedThreads =
                threadSetting > 0 ? threadSetting : detectParallelism().recommendedWorkers;
            if (initialized && lastAppliedThreadsRef.current !== requestedThreads) {
                const handle = handleRef.current;
                if (handle) {
                    await handle.cancel().catch(() => undefined);
                    handleRef.current = null;
                }
                await ensureInitialized(true);
            } else {
                await ensureInitialized();
            }
            const resolvedSfen = positionSfen.trim() || "startpos";
            await engine.loadPosition(resolvedSfen, parseMovesText(positionMoves));
            const ok = await applyOptions();
            if (!ok) {
                return;
            }
            const searchLimits = buildLimits(limits);
            dispatch({ type: "SEARCH_START" });
            const handle = await engine.search({ limits: searchLimits, ponder: limits.ponder });
            handleRef.current = handle;
        } catch (error) {
            pushUiError(formatEngineOperationError(error));
        } finally {
            dispatch({ type: "SET_BUSY", busy: false });
        }
    };

    const handleStop = async () => {
        if (busy) return;
        dispatch({ type: "STOP_START" });
        try {
            const handle = handleRef.current;
            if (handle) {
                await handle.cancel().catch(() => undefined);
                handleRef.current = null;
            }
            await engine.stop();
            dispatch({ type: "STOP_DONE" });
        } catch (error) {
            pushUiError(formatEngineOperationError(error));
        } finally {
            dispatch({ type: "SET_BUSY", busy: false });
        }
    };

    const resetLogs = () => dispatch({ type: "CLEAR_LOGS" });

    const handleApplyCurrentPosition = () => {
        dispatch({
            type: "SET_POSITION",
            sfen: position.sfen,
            moves: position.moves?.join(" ") ?? "",
        });
    };

    const statusLabel =
        status === "idle"
            ? t("engine.controls.idleLabel")
            : status === "init"
              ? t("engine.controls.initializingLabel")
              : status === "ready"
                ? t("engine.controls.readyLabel")
                : status === "searching"
                  ? t("engine.controls.searchingLabel")
                  : status === "stopping"
                    ? t("engine.controls.stoppingLabel")
                    : t("engine.controls.errorLabel");

    return (
        <div className="flex flex-col gap-2">
            <div className={cn(surfaceClassName, "flex items-center justify-between gap-3")}>
                <div>
                    <div className="mb-1 font-semibold">{t("engine.controls.summaryTitle")}</div>
                    <div className="text-sm text-wafuu-sumi-light">
                        {bestmove
                            ? t("engine.controls.statusWithBestMoveLabel", {
                                  status: statusLabel,
                                  bestmove,
                              })
                            : t("engine.controls.statusLabel", { status: statusLabel })}
                    </div>
                </div>
                <Dialog open={open} onOpenChange={setOpen}>
                    <DialogTrigger asChild>
                        <Button
                            type="button"
                            className="h-10 rounded-md bg-gradient-to-r from-primary to-accent px-3.5 text-primary-foreground"
                        >
                            {triggerLabel}
                        </Button>
                    </DialogTrigger>
                    <DialogContent className="w-[min(1040px,calc(100%-24px))]">
                        <DialogHeader>
                            <DialogTitle>{t("engine.controls.dialogTitle")}</DialogTitle>
                            <DialogDescription>
                                {t("engine.controls.dialogDescription")}
                            </DialogDescription>
                        </DialogHeader>

                        <div className="flex flex-col gap-4">
                            <section className={cn(surfaceClassName, "p-3")}>
                                <div className="flex justify-between gap-3">
                                    <div>
                                        <div className="font-semibold">
                                            {t("engine.controls.setupHeading")}
                                        </div>
                                        <div className="text-sm text-wafuu-sumi-light">
                                            {t("engine.controls.statusLabel", {
                                                status: statusLabel,
                                            })}
                                        </div>
                                        <div className="text-xs text-wafuu-sumi-light">
                                            {t("engine.controls.positionLabel", {
                                                position: position.label ?? position.sfen,
                                            })}
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <Button
                                            type="button"
                                            onClick={handleInitClick}
                                            disabled={busy || status === "init"}
                                            className="px-3"
                                        >
                                            init
                                        </Button>
                                        <Button
                                            type="button"
                                            onClick={resetLogs}
                                            disabled={logs.length === 0}
                                            variant="secondary"
                                            className="px-3"
                                        >
                                            {t("engine.controls.clearLogButton")}
                                        </Button>
                                    </div>
                                </div>
                            </section>

                            <section className={cn(surfaceClassName, "p-3")}>
                                <div className="mb-2 flex items-center justify-between gap-3">
                                    <div className="font-semibold">
                                        {t("engine.controls.benchmarkHeading")}
                                    </div>
                                    <Button
                                        type="button"
                                        onClick={updateThreadInfo}
                                        variant="secondary"
                                        className="px-3"
                                    >
                                        {t("engine.controls.refreshThreadsButton")}
                                    </Button>
                                </div>
                                <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(220px,1fr))]">
                                    <label
                                        htmlFor="engine-panel-threads"
                                        className="flex flex-col gap-1"
                                    >
                                        <span className={labelClassName}>
                                            {t("engine.controls.threadCountLabel")}
                                        </span>
                                        <NativeSelect
                                            id="engine-panel-threads"
                                            value={String(threadSetting)}
                                            onChange={(e) =>
                                                dispatch({
                                                    type: "SET_THREAD_SETTING",
                                                    value: Math.max(0, Number(e.target.value)),
                                                })
                                            }
                                            className="text-sm"
                                        >
                                            {THREAD_OPTIONS.map((opt) => (
                                                <option key={opt.value} value={opt.value}>
                                                    {opt.label}
                                                </option>
                                            ))}
                                        </NativeSelect>
                                    </label>
                                    <label
                                        htmlFor="engine-panel-sfen"
                                        className="flex flex-col gap-1"
                                    >
                                        <span className={labelClassName}>SFEN</span>
                                        <Input
                                            id="engine-panel-sfen"
                                            value={positionSfen}
                                            onChange={(e) =>
                                                dispatch({
                                                    type: "SET_POSITION",
                                                    sfen: e.target.value,
                                                    moves: positionMoves,
                                                })
                                            }
                                            className={inputClassName}
                                        />
                                    </label>
                                    <label
                                        htmlFor="engine-panel-moves"
                                        className="flex flex-col gap-1"
                                    >
                                        <span className={labelClassName}>
                                            {t("engine.controls.movesInputLabel")}
                                        </span>
                                        <Input
                                            id="engine-panel-moves"
                                            value={positionMoves}
                                            onChange={(e) =>
                                                dispatch({
                                                    type: "SET_POSITION",
                                                    sfen: positionSfen,
                                                    moves: e.target.value,
                                                })
                                            }
                                            className={inputClassName}
                                        />
                                    </label>
                                </div>
                                <div className="mt-3 flex items-center gap-2">
                                    <Button
                                        type="button"
                                        onClick={handleApplyCurrentPosition}
                                        variant="secondary"
                                        className="px-3"
                                    >
                                        {t("engine.controls.setCurrentPositionButton")}
                                    </Button>
                                    <span className="text-xs text-wafuu-sumi-light">
                                        {t("engine.controls.threadsInitHint")}
                                    </span>
                                </div>
                                <div className="mt-2 text-xs text-wafuu-sumi-light">
                                    {t("engine.controls.threadSettingsLabel", {
                                        selected:
                                            threadSetting > 0
                                                ? formatNumber(threadSetting)
                                                : t("engine.controls.automaticThreadsLabel"),
                                        active: threadInfo
                                            ? formatNumber(threadInfo.activeThreads)
                                            : "-",
                                    })}
                                </div>
                            </section>

                            <section className={cn(surfaceClassName, "p-3 bg-muted")}>
                                <div className="mb-2 font-semibold">
                                    {t("engine.controls.debugHeading")}
                                </div>
                                <div className="grid gap-2 text-xs [grid-template-columns:repeat(auto-fit,minmax(140px,1fr))]">
                                    <Card variant="inset" className="p-2">
                                        <div className={labelClassName}>
                                            {t("engine.controls.activeThreadsLabel")}
                                        </div>
                                        <div
                                            className={cn(
                                                "text-base font-semibold",
                                                threadInfo && threadInfo.activeThreads > 1
                                                    ? "text-status-success"
                                                    : "text-wafuu-sumi",
                                            )}
                                        >
                                            {threadInfo?.activeThreads ?? "-"}
                                        </div>
                                    </Card>
                                    <Card variant="inset" className="p-2">
                                        <div className={labelClassName}>
                                            {t("engine.controls.maxThreadsLabel")}
                                        </div>
                                        <div className="text-base font-semibold">
                                            {threadInfo?.maxThreads ?? "-"}
                                        </div>
                                    </Card>
                                    <Card variant="inset" className="p-2">
                                        <div className={labelClassName}>
                                            {t("engine.controls.hardwareConcurrencyLabel")}
                                        </div>
                                        <div className="text-base font-semibold">
                                            {threadInfo?.hardwareConcurrency ?? "-"}
                                        </div>
                                    </Card>
                                    <Card variant="inset" className="p-2">
                                        <div className={labelClassName}>
                                            {t("engine.controls.threadSupportLabel")}
                                        </div>
                                        <div
                                            className={cn(
                                                "text-sm font-semibold",
                                                threadInfo?.threadedAvailable
                                                    ? "text-status-success"
                                                    : "text-destructive",
                                            )}
                                        >
                                            {threadInfo?.threadedAvailable ? "Yes" : "No"}
                                        </div>
                                    </Card>
                                    <Card variant="inset" className="p-2">
                                        <div className={labelClassName}>
                                            {t("engine.controls.latestNpsLabel")}
                                        </div>
                                        <div className="text-base font-semibold">
                                            {latestNps !== null ? formatNumber(latestNps) : "-"}
                                        </div>
                                    </Card>
                                    <Card variant="inset" className="p-2">
                                        <div className={labelClassName}>crossOriginIsolated</div>
                                        <div
                                            className={cn(
                                                "text-sm font-semibold",
                                                typeof self.crossOriginIsolated !== "undefined" &&
                                                    self.crossOriginIsolated
                                                    ? "text-status-success"
                                                    : "text-destructive",
                                            )}
                                        >
                                            {typeof self.crossOriginIsolated !== "undefined"
                                                ? self.crossOriginIsolated
                                                    ? "true"
                                                    : "false"
                                                : "N/A"}
                                        </div>
                                    </Card>
                                </div>
                                <div className="mt-2 text-xs text-wafuu-sumi-light">
                                    {t("engine.controls.threadSupportHint")}
                                </div>
                            </section>

                            <section className={surfaceClassName}>
                                <div className="mb-2 font-semibold">
                                    {t("engine.controls.searchParamsHeading")}
                                </div>
                                <div className={gridClassName}>
                                    <label
                                        htmlFor={LIMIT_INPUT_IDS.depth}
                                        className="flex flex-col gap-1"
                                    >
                                        <span className={labelClassName}>depth</span>
                                        <Input
                                            id={LIMIT_INPUT_IDS.depth}
                                            type="number"
                                            min={1}
                                            value={limits.depth}
                                            onChange={(e) =>
                                                dispatch({
                                                    type: "SET_LIMITS",
                                                    limits: { ...limits, depth: e.target.value },
                                                })
                                            }
                                            placeholder={t("engine.controls.depthPlaceholder")}
                                            className={inputClassName}
                                        />
                                    </label>
                                    <label
                                        htmlFor={LIMIT_INPUT_IDS.byoyomi}
                                        className="flex flex-col gap-1"
                                    >
                                        <span className={labelClassName}>byoyomi (ms)</span>
                                        <Input
                                            id={LIMIT_INPUT_IDS.byoyomi}
                                            type="number"
                                            min={0}
                                            value={limits.byoyomi}
                                            onChange={(e) =>
                                                dispatch({
                                                    type: "SET_LIMITS",
                                                    limits: { ...limits, byoyomi: e.target.value },
                                                })
                                            }
                                            placeholder={t("engine.controls.moveTimePlaceholder")}
                                            className={inputClassName}
                                        />
                                    </label>
                                    <label
                                        htmlFor={LIMIT_INPUT_IDS.nodes}
                                        className="flex flex-col gap-1"
                                    >
                                        <span className={labelClassName}>nodes</span>
                                        <Input
                                            id={LIMIT_INPUT_IDS.nodes}
                                            type="number"
                                            min={0}
                                            value={limits.nodes}
                                            onChange={(e) =>
                                                dispatch({
                                                    type: "SET_LIMITS",
                                                    limits: { ...limits, nodes: e.target.value },
                                                })
                                            }
                                            placeholder={t("engine.controls.nodesPlaceholder")}
                                            className={inputClassName}
                                        />
                                    </label>
                                    <label
                                        htmlFor={LIMIT_INPUT_IDS.movetime}
                                        className="flex flex-col gap-1"
                                    >
                                        <span className={labelClassName}>movetime (ms)</span>
                                        <Input
                                            id={LIMIT_INPUT_IDS.movetime}
                                            type="number"
                                            min={0}
                                            value={limits.movetime}
                                            onChange={(e) =>
                                                dispatch({
                                                    type: "SET_LIMITS",
                                                    limits: {
                                                        ...limits,
                                                        movetime: e.target.value,
                                                    },
                                                })
                                            }
                                            placeholder={t("engine.controls.multiPvPlaceholder")}
                                            className={inputClassName}
                                        />
                                    </label>
                                </div>
                                <label
                                    htmlFor={LIMIT_INPUT_IDS.ponder}
                                    className="mt-2 flex items-center gap-2"
                                >
                                    <input
                                        id={LIMIT_INPUT_IDS.ponder}
                                        type="checkbox"
                                        checked={limits.ponder}
                                        onChange={(e) =>
                                            dispatch({
                                                type: "SET_LIMITS",
                                                limits: { ...limits, ponder: e.target.checked },
                                            })
                                        }
                                    />
                                    <span className="text-sm">
                                        {t("engine.controls.enablePonderLabel")}
                                    </span>
                                </label>
                            </section>

                            <section className={surfaceClassName}>
                                <div className="mb-2 font-semibold">
                                    {t("engine.controls.optionsHeading")}
                                </div>
                                <div className={gridClassName}>
                                    {USI_OPTIONS.map((opt) => (
                                        <div key={opt.name} className="flex flex-col gap-1">
                                            <label
                                                htmlFor={normalizeOptionId(opt.name)}
                                                className="text-sm font-semibold"
                                            >
                                                {opt.name}
                                            </label>
                                            <span className={labelClassName}>
                                                default {String(opt.defaultValue)}
                                                {opt.min !== undefined ? ` | min ${opt.min}` : ""}{" "}
                                                {opt.max !== undefined ? `| max ${opt.max}` : ""}
                                            </span>
                                            {opt.type === "check" ? (
                                                <div className="flex items-center gap-2">
                                                    <input
                                                        id={normalizeOptionId(opt.name)}
                                                        type="checkbox"
                                                        checked={optionValues[opt.name] === "true"}
                                                        onChange={(e) =>
                                                            setOptionValues({
                                                                ...optionValues,
                                                                [opt.name]: e.target.checked
                                                                    ? "true"
                                                                    : "false",
                                                            })
                                                        }
                                                    />
                                                    <span className="text-sm">ON / OFF</span>
                                                </div>
                                            ) : (
                                                <Input
                                                    id={normalizeOptionId(opt.name)}
                                                    type="number"
                                                    value={optionValues[opt.name] ?? ""}
                                                    min={opt.min}
                                                    max={opt.max}
                                                    onChange={(e) =>
                                                        setOptionValues({
                                                            ...optionValues,
                                                            [opt.name]: e.target.value,
                                                        })
                                                    }
                                                    className={inputClassName}
                                                />
                                            )}
                                            {opt.note ? (
                                                <span className={labelClassName}>
                                                    {t(opt.note)}
                                                </span>
                                            ) : null}
                                        </div>
                                    ))}
                                </div>
                                <div className="mt-3 font-semibold">
                                    {t("engine.controls.customOptionHeading")}
                                </div>
                                <div className="mt-1.5 grid gap-2 [grid-template-columns:1.2fr_1fr]">
                                    <Input
                                        placeholder="name"
                                        value={customOption.name}
                                        onChange={(e) =>
                                            setCustomOption({
                                                ...customOption,
                                                name: e.target.value,
                                            })
                                        }
                                        className={inputClassName}
                                    />
                                    <Input
                                        placeholder="value"
                                        value={customOption.value}
                                        onChange={(e) =>
                                            setCustomOption({
                                                ...customOption,
                                                value: e.target.value,
                                            })
                                        }
                                        className={inputClassName}
                                    />
                                </div>
                                <div className="mt-1 text-xs text-wafuu-sumi-light">
                                    {t("engine.controls.customOptionHint")}
                                </div>
                            </section>

                            <section className={cn(surfaceClassName, "flex justify-end gap-2")}>
                                <Button
                                    type="button"
                                    onClick={handleStart}
                                    disabled={status === "searching" || busy}
                                    className="min-w-[140px] px-3.5"
                                >
                                    {status === "searching"
                                        ? t("engine.controls.searchProgressMessage")
                                        : "search / start"}
                                </Button>
                                <Button
                                    type="button"
                                    onClick={handleStop}
                                    disabled={busy || status === "idle"}
                                    variant="secondary"
                                    className="min-w-[120px] px-3"
                                >
                                    stop
                                </Button>
                            </section>

                            <section
                                className={cn(surfaceClassName, "max-h-[280px] overflow-auto")}
                            >
                                <div className="flex items-center justify-between">
                                    <div className="font-semibold">
                                        {t("engine.controls.logHeading")}
                                    </div>
                                    <span className="text-xs text-wafuu-sumi-light">
                                        {t("engine.controls.logCapacityLabel", { count: maxLogs })}
                                    </span>
                                </div>
                                <ul className="mt-2.5 flex flex-col gap-1.5">
                                    {logs.map((log) => (
                                        <li
                                            key={log.id}
                                            className="rounded-md border border-border bg-muted px-2.5 py-2"
                                        >
                                            <div className="mb-0.5 text-xs text-wafuu-sumi-light">
                                                {formatDateTime(log.timestamp, {
                                                    hour: "numeric",
                                                    minute: "numeric",
                                                    second: "numeric",
                                                })}
                                            </div>
                                            <div className="font-mono text-sm">{log.text}</div>
                                        </li>
                                    ))}
                                </ul>
                            </section>
                        </div>
                    </DialogContent>
                </Dialog>
            </div>
        </div>
    );
}
