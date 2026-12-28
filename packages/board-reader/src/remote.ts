import { shifts } from "./gold";
import type { ReviewTask } from "./recognize";
import type { BoardReading } from "./types";
import { hasManyDoubts } from "./verification";

// Only send isolated candidate cells on explicit request. Commit changes atomically.
export async function runReview(
    reading: BoardReading,
    { steps: createSteps, cells }: ReviewTask,
    remote = false,
) {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        const steps = createSteps();
        let step = steps.next();
        if (step.done || step.value.indices.length > 3) return;
        reading.review = "available";
        if (!remote) return;
        const deadline = performance.now() + 1500;
        timer = setTimeout(() => controller.abort(), 1500);
        // Share the retry budget across all cells and follow-up checks for this image.
        const budget = { remaining: 3, deadline, signal: controller.signal };
        while (!step.done) {
            const { indices, shifted } = step.value;
            const crops = indices.map((i) => cells.subarray(i * 3072, (i + 1) * 3072));
            const batch = shifted ? shifts(crops[0]) : undefined;
            const inputs = batch
                ? Array.from({ length: 4 }, (_, i) => batch.subarray(i * 3072, (i + 1) * 3072))
                : crops;
            // One pair per request keeps the CPU budget independent of the number of doubts.
            const pairs = await Promise.all(inputs.map((input) => predict(input, budget)));
            const scores = new Float32Array(pairs.length * 58);
            pairs.forEach((pair, i) => {
                scores.set(pair.subarray(0, 29), 58 * i);
                // Rotating a translated crop reverses the translation. The offsets
                // are ordered +x,-x,+y,-y, so swap the reversed rows within each axis.
                scores.set(pair.subarray(29), 58 * (shifted ? i ^ 1 : i) + 29);
            });
            step = steps.next(scores);
        }
        reading.squares = step.value;
        if (hasManyDoubts(reading.squares)) reading.needsCheck = true;
        reading.review = "completed";
    } catch {
        reading.review = "failed";
    } finally {
        clearTimeout(timer);
        controller.abort();
    }
}

interface Budget {
    remaining: number;
    deadline: number;
    signal: AbortSignal;
}

async function predict(input: Float32Array, budget: Budget) {
    const body = Uint8Array.from(input, (x) => Math.round(x * 255));
    const { signal, deadline } = budget;
    for (let attempt = 0; ; attempt++) {
        if (signal.aborted || performance.now() >= deadline) throw Error();
        try {
            const response = await fetch("/api/board-review/v1/pair", {
                method: "POST",
                headers: { "Content-Type": "application/octet-stream" },
                body,
                credentials: "omit",
                referrerPolicy: "no-referrer",
                redirect: "error",
                cache: "no-store",
                signal,
            });
            if (response.ok) {
                if (response.headers.get("content-type") !== "application/octet-stream")
                    throw Error();
                const buffer = await response.arrayBuffer();
                if (signal.aborted || performance.now() >= deadline) throw Error();
                return validate(buffer);
            }
            // Rate limits, disabled deployments and explicit cooldowns must not be retried.
            if (
                ![408, 500, 502, 503, 504].includes(response.status) ||
                response.headers.has("retry-after")
            )
                throw Error();
            void response.body?.cancel().catch(() => {});
        } catch (error) {
            // Fetch and interrupted response streams report network failures as TypeError.
            if (!(error instanceof TypeError) || signal.aborted) throw error;
        }
        const delay = 50 * 2 ** attempt * (1 + Math.random());
        if (signal.aborted || !budget.remaining || performance.now() + delay >= deadline)
            throw Error();
        budget.remaining--;
        await pause(delay, signal);
    }
}

function pause(ms: number, signal: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
            signal.removeEventListener("abort", cancel);
            resolve();
        }, ms);
        function cancel() {
            clearTimeout(timer);
            reject(signal.reason);
        }
        signal.addEventListener("abort", cancel, { once: true });
    });
}

function validate(buffer: ArrayBuffer) {
    const length = 58;
    const scores = new Float32Array(buffer);
    if (scores.length !== length || scores.some((x) => !(x >= 0 && x <= 1))) throw Error();
    for (let i = 0; i < length; i += 29) {
        let sum = 0;
        for (let j = 0; j < 29; j++) sum += scores[i + j];
        if (Math.abs(sum - 1) > 0.0001) throw Error();
    }
    return scores;
}
