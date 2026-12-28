import { shifts } from "./gold";
import type { ReviewTask } from "./recognize";
import type { BoardReading } from "./types";

// Only send isolated candidate cells on explicit request. Commit changes atomically.
export async function runReview(
    reading: BoardReading,
    { steps: createSteps, cells }: ReviewTask,
    remote = false,
) {
    try {
        const steps = createSteps();
        let step = steps.next();
        if (step.done || step.value.indices.length > 3) return;
        reading.review = "available";
        if (!remote) return;
        const signal = AbortSignal.timeout(1500);
        while (!step.done) {
            const { indices, shifted } = step.value;
            const crops = indices.map((i) => cells.subarray(i * 3072, (i + 1) * 3072));
            const batch = shifted ? shifts(crops[0]) : undefined;
            const inputs = batch
                ? Array.from({ length: 4 }, (_, i) => batch.subarray(i * 3072, (i + 1) * 3072))
                : crops;
            // One pair per request keeps the CPU budget independent of the number of doubts.
            const pairs = await Promise.all(inputs.map((input) => predict(input, signal)));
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
        reading.review = "completed";
    } catch {
        reading.review = "failed";
    }
}

async function predict(input: Float32Array, signal: AbortSignal) {
    const body = Uint8Array.from(input, (x) => Math.round(x * 255));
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
    const length = 58;
    if (!response.ok || response.headers.get("content-type") !== "application/octet-stream")
        throw Error();
    const scores = new Float32Array(await response.arrayBuffer());
    if (scores.length !== length || scores.some((x) => !(x >= 0 && x <= 1))) throw Error();
    for (let i = 0; i < length; i += 29) {
        let sum = 0;
        for (let j = 0; j < 29; j++) sum += scores[i + j];
        if (Math.abs(sum - 1) > 0.0001) throw Error();
    }
    return scores;
}
