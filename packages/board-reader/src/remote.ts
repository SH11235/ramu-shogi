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
            const body = new Uint8Array(indices.length * 3072);
            indices.forEach((i, n) => {
                for (let j = 0; j < 3072; j++)
                    body[n * 3072 + j] = Math.round(cells[i * 3072 + j] * 255);
            });
            const response = await fetch(`/api/board-review/v1/${shifted ? "shift" : "pair"}`, {
                method: "POST",
                headers: { "Content-Type": "application/octet-stream" },
                body,
                credentials: "omit",
                referrerPolicy: "no-referrer",
                redirect: "error",
                cache: "no-store",
                signal,
            });
            const length = 58 * (shifted ? 4 : indices.length);
            if (!response.ok || response.headers.get("content-type") !== "application/octet-stream")
                throw Error();
            const scores = new Float32Array(await response.arrayBuffer());
            if (scores.length !== length || scores.some((x) => !(x >= 0 && x <= 1))) throw Error();
            for (let i = 0; i < length; i += 29) {
                let sum = 0;
                for (let j = 0; j < 29; j++) sum += scores[i + j];
                if (Math.abs(sum - 1) > 0.0001) throw Error();
            }
            step = steps.next(scores);
        }
        reading.squares = step.value;
        reading.review = "completed";
    } catch {
        reading.review = "failed";
    }
}
