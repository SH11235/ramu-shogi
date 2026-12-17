import type { EngineEvent, EngineInfoEvent } from "@shogi/engine-client";
import { toEngineCommandError } from "@shogi/engine-client";
import type { listen as tauriListen, UnlistenFn } from "@tauri-apps/api/event";
import { normalizeEngineEvent } from "./engine-event";

export const FOREGROUND_EVENT = "engine://foreground-search";

type Frame = {
    requestId: string;
    epoch: string;
    sequence: number;
} & (
    | { type: "replaced" }
    | { type: "started"; event: EngineInfoEvent }
    | { type: "event"; event: EngineEvent }
);

type FrameHandler = (frame: Frame) => void;
type Listen = typeof tauriListen;

type Broker = {
    attach(requestId: string, handler: FrameHandler): () => void;
    ready(): Promise<void>;
    dispose(): void;
};

export function createForegroundBroker(listen: Listen, webviewLabel: () => string): Broker {
    const handlers = new Map<string, FrameHandler>();
    let acquisition: Promise<void> | undefined;
    let unlisten: UnlistenFn | undefined;
    let disposed = false;

    function release(off: UnlistenFn) {
        void Promise.resolve()
            .then(off)
            .catch(() => undefined);
    }

    return {
        attach(requestId, handler) {
            handlers.set(requestId, handler);
            return () => {
                handlers.delete(requestId);
            };
        },
        ready() {
            if (disposed) return Promise.reject(new Error("Foreground event broker disposed"));
            acquisition ??= Promise.resolve()
                .then(() =>
                    listen<Frame>(
                        FOREGROUND_EVENT,
                        ({ payload }) => {
                            if (!disposed && payload && typeof payload.requestId === "string") {
                                handlers.get(payload.requestId)?.(payload);
                            }
                        },
                        { target: { kind: "Webview", label: webviewLabel() } },
                    ),
                )
                .then((off) => {
                    if (disposed) release(off);
                    else unlisten = off;
                });
            return acquisition;
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            handlers.clear();
            if (unlisten) release(unlisten);
            unlisten = undefined;
        },
    };
}

type Progress = { sequence: number; event: EngineInfoEvent };
const MAX_REORDER = 128;
const MAX_BUFFERED_ROWS = 256;

type Request = {
    id: string;
    ordinal: number;
    epoch?: bigint;
    pending: boolean;
    terminal?: EngineEvent;
    counters?: Progress;
    rows: Map<string, Progress>;
    latestByStream: Map<string, number>;
    latestCounterFrame: number;
    sawTelemetry: boolean;
    settled: boolean;
    earlyTerminals: Map<bigint, Frame>;
    queued: Map<string, Frame>;
    off(): void;
    deliver(event: EngineEvent): void;
};

function readEpoch(value: unknown) {
    return typeof value === "string" && /^[1-9][0-9]{0,19}$/.test(value)
        ? BigInt(value)
        : undefined;
}

function parseRejection(reason: unknown) {
    if (typeof reason !== "object" || reason === null || !("error" in reason)) return;
    if ("phase" in reason && reason.phase === "preAdmission") {
        return { error: reason.error } as const;
    }
    if ("phase" in reason && reason.phase === "afterReplacement" && "epoch" in reason) {
        const epoch = readEpoch(reason.epoch);
        if (epoch !== undefined) return { error: reason.error, epoch } as const;
    }
}

export function createForegroundLifecycle(broker: Broker) {
    const requests = new Map<string, Request>();
    let ordinal = 0;
    let generation = 0;
    let watermark = 0n;
    let active: Request | undefined;

    const remove = (request: Request) => {
        requests.delete(request.id);
        request.off();
        request.queued.clear();
        request.earlyTerminals.clear();
        if (active === request) active = undefined;
    };

    const reset = () => {
        generation++;
        for (const request of requests.values()) remove(request);
    };

    const gated = (request: Request) =>
        Array.from(requests.values()).some(
            (replacement) => replacement.pending && replacement.ordinal > request.ordinal,
        );

    const flush = () => {
        if (!active || gated(active)) return;
        const current = active;
        const terminal = current.terminal;
        const progress = Array.from(current.rows.values());
        if (current.counters) progress.push(current.counters);
        progress.sort((a, b) => a.sequence - b.sequence);
        current.rows.clear();
        current.counters = undefined;
        if (terminal) {
            current.settled = true;
            remove(current);
        }
        const before = generation;
        for (const { event } of progress) {
            if (generation !== before) return;
            current.deliver(event);
        }
        if (terminal && generation === before) current.deliver(terminal);
    };

    const streamFor = (event: EngineInfoEvent) => {
        const pv =
            event.pv !== undefined || event.scoreCp !== undefined || event.scoreMate !== undefined;
        const move = event.currMove !== undefined || event.currMoveNumber !== undefined;
        if (!pv && !move) return "counters";
        const row = event.multipv ?? 1;
        if (!Number.isSafeInteger(row) || row < 1 || row > MAX_BUFFERED_ROWS) return;
        return `${pv ? "pv" : "move"}:${row}`;
    };

    const bufferProgress = (
        request: Request,
        stream: string,
        event: EngineInfoEvent,
        sequence: number,
    ) => {
        if (stream === "counters") {
            request.counters = { event: { ...request.counters?.event, ...event }, sequence };
        } else {
            request.rows.set(stream, { event, sequence });
        }
    };

    const withoutSharedCounters = (event: EngineInfoEvent): EngineInfoEvent => {
        const { nodes: _nodes, nps: _nps, timeMs: _timeMs, hashfull: _hashfull, ...row } = event;
        return row;
    };

    const telemetry = (request: Request, info: EngineInfoEvent, sequence: number) => {
        const stream = streamFor(info);
        if (!stream || sequence <= (request.latestByStream.get(stream) ?? -1)) return;
        request.latestByStream.set(stream, sequence);
        request.sawTelemetry = true;
        const hasCounters =
            info.nodes !== undefined ||
            info.nps !== undefined ||
            info.timeMs !== undefined ||
            info.hashfull !== undefined;
        const oldCounters = hasCounters && sequence <= request.latestCounterFrame;
        if (hasCounters && !oldCounters) request.latestCounterFrame = sequence;
        if (stream === "counters" && oldCounters) return;
        // Keep a new row even when its attached aggregate counters were superseded.
        const event = oldCounters ? withoutSharedCounters(info) : info;
        if (gated(request)) bufferProgress(request, stream, event, sequence);
        else request.deliver(event);
    };

    const replace = (request: Request, epoch: bigint) => {
        if (request.epoch !== undefined) return request.epoch === epoch && active === request;
        request.epoch = epoch;
        request.pending = false;
        if (epoch <= watermark) {
            remove(request);
            return false;
        }
        watermark = epoch;
        if (active) remove(active);
        active = request;
        return true;
    };

    const accept = (request: Request, frame: Frame) => {
        if (active !== request || request.terminal || frame.type === "replaced") return;
        const event = normalizeEngineEvent(frame.event);
        if (event.type === "bestmove" || event.type === "error") {
            request.terminal = event;
            flush();
        } else if (frame.type === "started") {
            // Delayed startup cannot reset an already visible search to depth/nodes zero.
            if (!request.sawTelemetry && !request.latestByStream.has("startup")) {
                request.latestByStream.set("startup", frame.sequence);
                if (gated(request)) bufferProgress(request, "startup", event, frame.sequence);
                else request.deliver(event);
            }
        } else {
            telemetry(request, event, frame.sequence);
        }
    };

    const receive = (request: Request, frame: Frame) => {
        if (!Number.isSafeInteger(frame.sequence) || frame.sequence < 0) return;
        const epoch = readEpoch(frame.epoch);
        if (epoch === undefined || (request.epoch !== undefined && request.epoch !== epoch)) return;
        if (frame.type === "replaced") {
            if (frame.sequence !== 0 || request.epoch !== undefined || !replace(request, epoch))
                return;
            const early = Array.from(request.queued.values()).filter(
                (packet) => packet.epoch === frame.epoch,
            );
            const terminal = request.earlyTerminals.get(epoch);
            request.queued.clear();
            request.earlyTerminals.clear();
            if (terminal) early.push(terminal);
            early.sort((a, b) => a.sequence - b.sequence);
            for (const packet of early) accept(request, packet);
            return;
        }
        if (frame.sequence === 0) return;
        if (request.epoch === epoch) {
            accept(request, frame);
            return;
        }
        // The RPC and events can cross. Only buffer before authoritative native control.
        if (
            frame.type === "event" &&
            (frame.event.type === "bestmove" || frame.event.type === "error")
        ) {
            if (request.earlyTerminals.has(epoch) || request.earlyTerminals.size < MAX_REORDER) {
                const prior = request.earlyTerminals.get(epoch);
                if (!prior || frame.sequence < prior.sequence)
                    request.earlyTerminals.set(epoch, frame);
            }
        } else {
            const key = `${frame.epoch}:${frame.sequence}`;
            if (request.queued.has(key)) return;
            if (request.queued.size === MAX_REORDER) {
                const first = request.queued.keys().next();
                if (!first.done) request.queued.delete(first.value);
            }
            request.queued.set(key, frame);
        }
    };

    return {
        reset,
        async search(
            run: (requestId: string) => Promise<{ epoch: string }>,
            deliver: (event: EngineEvent) => void,
        ) {
            const initial = generation;
            const abort = () => new DOMException("Native search was cancelled", "AbortError");
            try {
                await broker.ready();
            } catch (error) {
                if (generation !== initial) throw abort();
                throw error;
            }
            if (generation !== initial) throw abort();

            const id = crypto.randomUUID();
            const request: Request = {
                id,
                ordinal: ++ordinal,
                pending: true,
                settled: false,
                latestCounterFrame: -1,
                sawTelemetry: false,
                latestByStream: new Map(),
                rows: new Map(),
                earlyTerminals: new Map(),
                deliver,
                queued: new Map(),
                off: broker.attach(id, (frame) => receive(request, frame)),
            };
            requests.set(id, request);
            try {
                const receipt = await run(id);
                if (generation !== initial) throw abort();
                // Treat the verified receipt as a duplicate control frame, not a separate admission.
                // If a terminal frame already retired this request, never attach it again.
                if (requests.has(id)) {
                    if (readEpoch(receipt?.epoch) === undefined) {
                        throw new Error("Invalid foreground search receipt");
                    }
                    receive(request, {
                        requestId: id,
                        sequence: 0,
                        type: "replaced",
                        epoch: receipt.epoch,
                    });
                }
            } catch (reason) {
                if (generation !== initial) throw abort();
                const rejection = parseRejection(reason);
                if (!rejection) {
                    // A response may fail after the event stream already established an older
                    // request's epoch. It cannot invalidate a subsequent admitted search.
                    if (
                        request.settled ||
                        (request.epoch !== undefined && request.epoch < watermark)
                    ) {
                        remove(request);
                        flush();
                    } else {
                        reset();
                    }
                    throw toEngineCommandError(reason);
                }
                if ("epoch" in rejection && rejection.epoch !== undefined) {
                    replace(request, rejection.epoch);
                }
                remove(request);
                flush();
                throw toEngineCommandError(rejection.error);
            }
        },
    };
}
