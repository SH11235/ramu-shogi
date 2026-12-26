import { type BookFailure, createAbortError, createBookError } from "./errors";
import type { Input, Item, Kind, Output, Progress, Reply, Request } from "./protocol";

export type WorkerLike = Pick<
    Worker,
    "postMessage" | "terminate" | "onmessage" | "onerror" | "onmessageerror"
>;

export type SetupStep = { [K in Kind]: [kind: K, input: Input<K>] }[Kind];

export interface RequestOptions<K extends Kind> {
    signal?: AbortSignal;
    onItem?: (item: Item<K>) => void;
    onProgress?: (progress: Progress<K>) => void;
    /** Worker が落ちたときに、起こし直してもう一度試すか。省くと試す。 */
    retry?: boolean;
}

export interface HostOptions {
    createWorker: () => WorkerLike;
    /** 起こすたびに、ほかの要求より先に送るもの。 */
    setup?: () => SetupStep[];
    /** 1 つずつ送り、中止は Worker を終わらせる。途中で譲れない長い計算に使う。 */
    serial?: boolean;
}

interface Entry {
    request: Request;
    sent: boolean;
    crashes: number;
    retry: boolean;
    /** 渡し終えた数と、いまの Worker から届いた数。起こし直した後に、渡した分を渡し直さない。 */
    delivered: number;
    received: number;
    item(item: unknown): void;
    progress(progress: unknown): void;
    /** 待っている側に結果を返す。`failure` があれば失敗。 */
    settle(output: unknown, error?: unknown): void;
}

export type Host = ReturnType<typeof createHost>;

/** Worker 1 つを、要求が来たときに起こし、落ちたら起こし直す。 */
export function createHost({ createWorker, setup, serial = false }: HostOptions) {
    const entries = new Map<number, Entry>();
    /** 待っている側がいない要求 (起こしたときと、中身を替えるとき) の種類。 */
    const silent = new Map<number, Kind>();
    let waitingForIdle: (() => void)[] = [];
    let worker: WorkerLike | undefined;
    let lastId = 0;
    let closed = false;

    const requestOf = <K extends Kind>(kind: K, input: Input<K>) =>
        ({ id: ++lastId, kind, input }) as Request;

    function postSilently([kind, input]: SetupStep) {
        const request = requestOf(kind, input);
        silent.set(request.id, kind);
        worker?.postMessage(request);
    }

    function start() {
        const started = createWorker();
        started.onmessage = ({ data }: MessageEvent<Reply>) => {
            if (worker === started) receive(data);
        };
        started.onerror = started.onmessageerror = () => {
            if (worker === started) crash();
        };
        worker = started;
        for (const step of setup?.() ?? []) postSilently(step);
    }

    function terminate() {
        worker?.terminate();
        worker = undefined;
        silent.clear();
        for (const entry of entries.values()) entry.sent = false;
    }

    function pump() {
        if (closed) return;
        for (const entry of entries.values()) {
            if (!entry.sent) {
                if (!worker) start();
                entry.sent = true;
                entry.received = 0;
                worker?.postMessage(entry.request);
            }
            if (serial) return;
        }
    }

    function settle(id: number, output: unknown, error?: unknown) {
        const entry = entries.get(id);
        entries.delete(id);
        entry?.settle(output, error);
        if (entries.size > 0) return;
        for (const resolve of waitingForIdle) resolve();
        waitingForIdle = [];
    }

    function rejectAll(error: unknown) {
        for (const id of [...entries.keys()]) settle(id, undefined, error);
    }

    /** `culprit` は、落ちたときに動いていた要求。分からなければ、送ってあったもの全部を数える。 */
    function crash(culprit?: Entry) {
        const suspects = culprit ? [culprit] : [...entries.values()].filter(({ sent }) => sent);
        terminate();
        for (const entry of suspects) {
            entry.crashes += 1;
            if (entry.crashes > 1 || !entry.retry) {
                settle(entry.request.id, undefined, createBookError("crashed"));
            }
        }
        pump();
    }

    function receiveSilent(id: number, failure: BookFailure | undefined) {
        const kind = silent.get(id);
        silent.delete(id);
        if (!failure) return;
        const { code, ...details } = failure;
        if (code === "crashed") crash();
        else if (kind === "open") {
            terminate();
            rejectAll(createBookError(code, details));
        }
    }

    function receive(reply: Reply) {
        const failure = reply.type === "error" ? reply.failure : undefined;
        const entry = entries.get(reply.id);
        if (!entry) return receiveSilent(reply.id, failure);
        if (failure?.code === "crashed") return crash(entry);
        if (reply.type === "item") {
            entry.received += 1;
            if (entry.received <= entry.delivered) return;
            entry.delivered = entry.received;
            entry.item(reply.item);
        } else if (reply.type === "progress") {
            entry.progress(reply.progress);
        } else {
            if (failure) {
                const { code, ...details } = failure;
                settle(reply.id, undefined, createBookError(code, details));
            } else if (reply.type === "done") settle(reply.id, reply.output);
            pump();
        }
    }

    function request<K extends Kind>(
        kind: K,
        input: Input<K>,
        { signal, onItem, onProgress, retry = true }: RequestOptions<K> = {},
    ): Promise<Output<K>> {
        if (closed) return Promise.reject(createAbortError());
        if (signal?.aborted) return Promise.reject(signal.reason);
        return new Promise((resolve, reject) => {
            const request = requestOf(kind, input);
            const { id } = request;
            function abort() {
                const sent = entries.get(id)?.sent;
                settle(id, undefined, signal?.reason);
                if (sent && serial) terminate();
                else if (sent) worker?.postMessage({ id, kind: "cancel" });
                pump();
            }
            entries.set(id, {
                request,
                sent: false,
                crashes: 0,
                retry,
                delivered: 0,
                received: 0,
                item: (item) => onItem?.(item as Item<K>),
                progress: (progress) => onProgress?.(progress as Progress<K>),
                settle(output, error) {
                    signal?.removeEventListener("abort", abort);
                    if (error === undefined) resolve(output as Output<K>);
                    else reject(error);
                },
            });
            signal?.addEventListener("abort", abort, { once: true });
            pump();
        });
    }

    return {
        request,
        /** 待っている要求が無くなるまで待つ。 */
        async idle() {
            while (entries.size > 0) {
                await new Promise<void>((resolve) => waitingForIdle.push(resolve));
            }
        },
        /** 起きている Worker だけに送る。寝ていれば、起こすときの `setup` が最新のものを渡す。 */
        update(...step: SetupStep) {
            if (worker) postSilently(step);
        },
        /** Worker を作り直し、待っている要求を送り直す。 */
        restart() {
            terminate();
            pump();
        },
        /** 待っている要求が無ければ終わらせて、メモリを返す。 */
        rest() {
            if (entries.size === 0) terminate();
        },
        close() {
            closed = true;
            terminate();
            rejectAll(createAbortError());
        },
    };
}
