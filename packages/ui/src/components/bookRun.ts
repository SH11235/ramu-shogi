import type { StudyLayerRef, StudyPlayer } from "@shogi/app-core";
import type { EngineClient, EngineInfoEvent } from "@shogi/engine-client";

export interface BookRun {
    push(info: EngineInfoEvent): void;
    finish(
        completion: "completed" | "aborted",
        bestmove?: string,
        totals?: { nodes: number; timeMs: number },
    ): void;
}

export type StartBookRun = (
    client: EngineClient,
    layer: StudyLayerRef,
    node: string,
    side: StudyPlayer,
    time: number | null,
) => BookRun | undefined;
