import { act, render } from "@testing-library/react";
import { type ReactElement, StrictMode } from "react";
import { describe, expect, it, vi } from "vitest";
import { ToolsRuntimeProvider } from "./client";
import { createTestRuntime, testDescription, testJob } from "./testSupport";
import {
    settledBreakdown,
    summarizeSettled,
    type ToolsOverview,
    useToolsOverview,
} from "./useToolsOverview";

describe("summarizeSettled", () => {
    it("止めたジョブと強制停止を、失敗・中断に数えない", () => {
        const summary = summarizeSettled([
            testJob({ job_id: "a", state: "finished", outcome: "completed" }),
            testJob({ job_id: "b", state: "finished", outcome: "stopped" }),
            testJob({ job_id: "c", state: "finished", outcome: "killed" }),
            testJob({ job_id: "d", state: "finished", outcome: "failed" }),
            testJob({ job_id: "e", state: "interrupted" }),
        ]);
        expect(summary).toEqual({ count: 5, completed: 1, failed: 1, stopped: 2, interrupted: 1 });
        expect(settledBreakdown(summary)).toBe("完了 1、失敗 1、止めた 2、中断 1");
        expect(
            settledBreakdown(
                summarizeSettled([testJob({ job_id: "b", state: "finished", outcome: "stopped" })]),
            ),
        ).toBe("止めた 1");
    });
});

function Probe({ onOverview }: { onOverview?: (overview: ToolsOverview) => void }): ReactElement {
    const overview = useToolsOverview();
    onOverview?.(overview);
    return <span />;
}

describe("開いている間に終わったジョブの知らせ", () => {
    it("詳細で見た後に古い未読の情報が届いても印を戻さない", async () => {
        const test = createTestRuntime({
            descriptions: {},
            jobs: [
                {
                    detail: testJob({
                        job_id: "a",
                        state: "finished",
                        outcome: "completed",
                        seen: false,
                    }),
                    stdout: "",
                    stderr: "",
                    speed: 0,
                },
            ],
        });
        let overview: ToolsOverview | undefined;
        render(
            <ToolsRuntimeProvider value={test.runtime}>
                <Probe
                    onOverview={(value) => {
                        overview = value;
                    }}
                />
            </ToolsRuntimeProvider>,
        );
        await act(async () => {});
        await act(async () => overview?.markSeen(["a"]));
        await act(async () => {
            const job = test.fake.job("a");
            if (job) job.detail.seen = false;
            overview?.refresh();
            test.fake.notifyUpdated("a");
        });
        expect(overview?.jobs[0].seen).toBe(true);
    });

    it("動いていたジョブが終わったときに、1 回だけ知らせる", async () => {
        const test = createTestRuntime({
            descriptions: { shuffle_psv: testDescription("shuffle_psv", []) },
            jobs: [
                {
                    detail: testJob({ job_id: "a", title: "シャッフル", state: "running" }),
                    stdout: "",
                    stderr: "",
                    speed: 0,
                },
                {
                    detail: testJob({ job_id: "old", state: "finished", outcome: "completed" }),
                    stdout: "",
                    stderr: "",
                    speed: 0,
                },
            ],
        });
        render(
            <StrictMode>
                <ToolsRuntimeProvider value={test.runtime}>
                    <Probe />
                </ToolsRuntimeProvider>
            </StrictMode>,
        );
        await act(async () => {});
        await act(async () => {
            await test.runtime.client.stopJob("a", "force");
        });
        await act(async () => {
            test.fake.notifyUpdated("a");
            test.fake.notifyUpdated("old");
        });
        await act(async () => {});
        expect(test.notices).toEqual([{ title: "シャッフル", body: "止めた" }]);
    });

    it("終わりの知らせの後に届いた古い一覧で、終わったジョブを実行中に戻さない", async () => {
        let hold = false;
        const gates: (() => void)[] = [];
        const test = createTestRuntime({
            descriptions: { shuffle_psv: testDescription("shuffle_psv", []) },
            jobs: [
                {
                    detail: testJob({ job_id: "a", state: "running" }),
                    stdout: "",
                    stderr: "",
                    speed: 0,
                },
            ],
            delays: {
                listJobs: () =>
                    hold ? new Promise<void>((resolve) => gates.push(resolve)) : Promise.resolve(),
            },
        });
        let overview: ToolsOverview | null = null;
        render(
            <ToolsRuntimeProvider value={test.runtime}>
                <Probe
                    onOverview={(value) => {
                        overview = value;
                    }}
                />
            </ToolsRuntimeProvider>,
        );
        await act(async () => {});
        const state = () => (overview as ToolsOverview | null)?.jobs[0]?.state;
        expect(state()).toBe("running");

        hold = true;
        await act(async () => {
            (overview as ToolsOverview | null)?.refresh();
        });
        await act(async () => {
            await test.runtime.client.stopJob("a", "force");
            test.fake.notifyUpdated("a");
        });
        await act(async () => {});
        expect(state()).toBe("finished");

        await act(async () => {
            for (const release of gates) release();
        });
        await act(async () => {});
        expect(state()).toBe("finished");
    });
});

describe("ジョブの一覧の続き", () => {
    it("読み込み中の連打で二重に頼まず、読み直せたら失敗の表示を消す", async () => {
        const test = createTestRuntime({ descriptions: {}, jobs: [] });
        const page = (jobId: string, hasMore: boolean) => ({
            jobs: [testJob({ job_id: jobId, state: "finished", outcome: "completed" })],
            has_more: hasMore,
        });
        const more = vi.fn<() => Promise<ReturnType<typeof page>>>();
        test.runtime.client.listJobs = (_limit, before) =>
            before === null ? Promise.resolve(page("a", true)) : more();
        let overview: ToolsOverview | undefined;
        render(
            <ToolsRuntimeProvider value={test.runtime}>
                <Probe
                    onOverview={(value) => {
                        overview = value;
                    }}
                />
            </ToolsRuntimeProvider>,
        );
        await act(async () => {});

        let fail = (_error: Error) => {};
        more.mockReturnValueOnce(
            new Promise((_, reject) => {
                fail = reject;
            }),
        );
        act(() => {
            overview?.loadMore();
            overview?.loadMore();
        });
        expect(more).toHaveBeenCalledTimes(1);
        expect(overview?.isLoadingMore).toBe(true);
        await act(async () => fail(new Error("offline")));
        expect(overview?.error).not.toBeNull();
        expect(overview?.isLoadingMore).toBe(false);

        more.mockResolvedValueOnce(page("b", false));
        await act(async () => overview?.loadMore());
        expect(overview?.jobs.map((job) => job.job_id)).toEqual(["a", "b"]);
        expect(overview?.error).toBeNull();
        expect(overview?.hasMore).toBe(false);
    });
});
