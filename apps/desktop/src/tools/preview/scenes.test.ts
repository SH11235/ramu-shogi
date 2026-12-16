import { describe, expect, it } from "vitest";
import type { ToolDescribe } from "../api";
import fixtures from "./describeFixtures.json";
import { PREVIEW_SCENES } from "./scenes";

const descriptions = fixtures as unknown as Record<string, ToolDescribe>;

const unknownIds = (
    tool: string,
    values: Record<string, unknown>,
    extra: Record<string, ToolDescribe> = {},
): string[] => {
    const description = extra[tool] ?? descriptions[tool];
    const real = new Set(description?.command.args.map((arg) => arg.id) ?? []);
    return Object.keys(values).filter((id) => !real.has(id));
};

describe("見本の場面", () => {
    it.each(Object.keys(PREVIEW_SCENES))(
        "%s: 設定の値は、実物の引数定義にある id だけを使う",
        (name) => {
            const scene = PREVIEW_SCENES[name];
            if (scene.view.mode === "tool-form") {
                const tool = scene.view.toolId.replace(/^[a-z]+:/, "");
                expect(unknownIds(tool, scene.view.values, scene.descriptions)).toEqual([]);
            }
            for (const job of scene.fake.jobs ?? []) {
                expect(unknownIds(job.detail.tool_name, job.detail.request.values)).toEqual([]);
            }
        },
    );

    it("SPRT で決着したジョブは、進みの LLR・集計の LLR・組の数の辻褄が合う", () => {
        const jobs = PREVIEW_SCENES["job-match-sprt"].fake.jobs ?? [];
        for (const job of jobs) {
            const analysis = job.matchSummary?.analysis as
                | {
                      engines: { games: number }[];
                      sprt?: { pairs: number; stopped_at?: { llr: number; pairs: number } };
                  }
                | null
                | undefined;
            const stopped = analysis?.sprt?.stopped_at;
            if (!analysis || !stopped) continue;
            const metrics = job.detail.status?.metrics ?? {};
            expect(metrics.sprt_llr).toBe(stopped.llr);
            expect(Math.abs(stopped.llr)).toBeGreaterThanOrEqual(2.94);
            expect(stopped.pairs * 2).toBe(job.detail.progress?.completed);
            expect(analysis.engines[0].games).toBe(job.detail.progress?.completed);
        }
    });

    it("集計の対局者ごとの勝敗は、組ごとの勝敗の合計と合う", () => {
        const jobs = PREVIEW_SCENES["job-match-three"].fake.jobs ?? [];
        for (const job of jobs) {
            const analysis = job.matchSummary?.analysis as
                | {
                      engines: { id: string; wins: number; losses: number; draws: number }[];
                      head_to_head: {
                          engine_a: string;
                          engine_b: string;
                          a_wins: number;
                          b_wins: number;
                          draws: number;
                      }[];
                  }
                | null
                | undefined;
            if (!analysis) continue;
            for (const engine of analysis.engines) {
                const sum = { wins: 0, losses: 0, draws: 0 };
                for (const pair of analysis.head_to_head) {
                    if (pair.engine_a !== engine.id && pair.engine_b !== engine.id) continue;
                    const first = pair.engine_a === engine.id;
                    sum.wins += first ? pair.a_wins : pair.b_wins;
                    sum.losses += first ? pair.b_wins : pair.a_wins;
                    sum.draws += pair.draws;
                }
                expect([engine.id, engine.wins, engine.losses, engine.draws]).toEqual([
                    engine.id,
                    sum.wins,
                    sum.losses,
                    sum.draws,
                ]);
            }
        }
    });
});
