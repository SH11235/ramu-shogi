import { describe, expect, it, vi } from "vitest";
import shuffleDescribe from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/shuffle_psv.describe.json";
import shuffleCompleted from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/shuffle_psv.status.completed.json";
import shuffleFailed from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/shuffle_psv.status.failed.json";
import shuffleValidateOk from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/shuffle_psv.validate.ok.json";
import shuffleParseError from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/shuffle_psv.validate.parse_error.json";
import tournamentDescribe from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/tournament.describe.json";
import tournamentRunning from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/tournament.status.running.json";
import tournamentStopping from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/tournament.status.stopping.json";
import tournamentValidateOk from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/tournament.validate.ok.json";
import {
    closeRequests,
    engineChoices,
    errorCodes,
    errors,
    jobDetails,
    jobPages,
    jobStates,
    jobsStarted,
    jobUpdates,
    logChunks,
    matchSummaries,
    nnuePaths,
    platforms,
    restartPlans,
    settings,
    toolSummaries,
    validateReports,
    valueErrorReasons,
    valueErrors,
} from "../../src-tauri/tests/fixtures/toolsContract";
import {
    CLOSE_REQUESTED_EVENT,
    type CloseRequested,
    createToolsApi,
    isToolsCommandError,
    JOB_UPDATED_EVENT,
    type JobState,
    type ToolDescribe,
    type ToolStatus,
    type ToolsErrorCode,
    type Validation,
    valuesErrorOf,
} from "./api";

function setup(result: unknown = undefined) {
    const invoke = vi.fn(async () => result);
    const handlers = new Map<string, (event: { payload: unknown }) => void>();
    const unlisten = vi.fn();
    const listen = vi.fn(async (event: string, handler: (event: { payload: never }) => void) => {
        handlers.set(event, handler as (event: { payload: unknown }) => void);
        return unlisten;
    });
    const api = createToolsApi({ invoke: invoke as never, listen: listen as never });
    return { api, invoke, handlers, unlisten };
}

describe("tools api", () => {
    it("Rust が返す状態とエラーのコードを全部知っている", () => {
        const states: Record<JobState, true> = {
            launching: true,
            running: true,
            stopping: true,
            finished: true,
            orphaned: true,
            interrupted: true,
            unknown: true,
        };
        expect([...jobStates].sort()).toEqual(Object.keys(states).sort());

        const codes: Record<ToolsErrorCode, true> = {
            toolNotFound: true,
            toolUnavailable: true,
            invalidValues: true,
            validationFailed: true,
            validationUnavailable: true,
            overwriteNotConfirmed: true,
            outputConflict: true,
            outputInAppData: true,
            outputNotSpecified: true,
            nnueNotFound: true,
            runnerUnavailable: true,
            jobNotFound: true,
            jobActive: true,
            resumeUnavailable: true,
            pathNotInJob: true,
            jobsStillRunning: true,
            jobRecordUnreadable: true,
            notAMatchJob: true,
            stopFailed: true,
            appClosing: true,
            io: true,
        };
        expect([...errorCodes].sort()).toEqual(Object.keys(codes).sort());
    });

    it("Rust の試験が生成した見本が、どの型にも 1 件以上ある", () => {
        // 見本は型検査のために読み込む。中身が型に合うかは tsc が確かめる。
        const samples = [
            closeRequests,
            engineChoices,
            errors,
            jobDetails,
            jobPages,
            jobsStarted,
            jobUpdates,
            logChunks,
            matchSummaries,
            nnuePaths,
            platforms,
            restartPlans,
            settings,
            toolSummaries,
            validateReports,
            valueErrorReasons,
            valueErrors,
        ];
        for (const sample of samples) {
            expect(sample.length).toBeGreaterThan(0);
        }
    });

    it("rshogi のツールが実際に出した JSON が、ツール側の型に合う", () => {
        const describes: ToolDescribe[] = [shuffleDescribe, tournamentDescribe];
        const statuses: ToolStatus[] = [
            shuffleCompleted,
            shuffleFailed,
            tournamentRunning,
            tournamentStopping,
        ];
        const validations: Validation[] = [
            shuffleValidateOk,
            shuffleParseError,
            tournamentValidateOk,
        ];
        expect(describes.map((describe) => describe.tool)).toEqual(["shuffle_psv", "tournament"]);
        expect(statuses.map((status) => status.state)).toContain("stopping");
        expect(validations.map((validation) => validation.ok)).toEqual([true, false, true]);
    });

    it("command の名前と、最上位だけ camelCase の引数で呼ぶ", async () => {
        const { api, invoke } = setup();
        await api.startJob({
            toolId: "bundled:shuffle_psv",
            values: { chunk_size: "1000", force: true },
            title: "t",
            confirmedOverwrites: ["/out.psv"],
            uses: { nnueIds: ["n"] },
            parentJobId: null,
        });
        expect(invoke).toHaveBeenLastCalledWith("tools_job_start", {
            toolId: "bundled:shuffle_psv",
            values: { chunk_size: "1000", force: true },
            title: "t",
            confirmedOverwrites: ["/out.psv"],
            uses: { nnueIds: ["n"] },
            parentJobId: null,
        });

        await api.readLog("j", "stderr", { generation: 1, offset: 2 }, 4096);
        expect(invoke).toHaveBeenLastCalledWith("tools_job_log", {
            jobId: "j",
            stream: "stderr",
            cursor: { generation: 1, offset: 2 },
            maxBytes: 4096,
        });

        await api.revealPath("j", "job_dir", null);
        expect(invoke).toHaveBeenLastCalledWith("tools_reveal_path", {
            jobId: "j",
            target: "job_dir",
            path: null,
        });

        await api.setSettings({ external_tools_dir: null, prefer_external: [], on_close: "ask" });
        expect(invoke).toHaveBeenLastCalledWith("tools_settings_set", {
            settings: { external_tools_dir: null, prefer_external: [], on_close: "ask" },
        });
    });

    it("返った値をそのまま渡す", async () => {
        const { api } = setup(jobDetails[0]);
        const job = await api.getJob("j");
        expect(job.state).toBe("stopping");
        expect(job.runner_state?.stop).toBe("graceful");
    });

    it("コード付きの失敗を Error にして投げ直す", async () => {
        const invoke = vi.fn(async () => {
            throw errors[1];
        });
        const api = createToolsApi({ invoke: invoke as never });
        const failure = await api.removeJob("j").catch((reason: unknown) => reason);
        expect(isToolsCommandError(failure)).toBe(true);
        expect(failure).toMatchObject({ code: "outputConflict", detail: "/o" });

        const plain = vi.fn(async () => {
            throw "plain text";
        });
        await expect(createToolsApi({ invoke: plain as never }).listTools()).rejects.toBe(
            "plain text",
        );
    });

    it("invalidValues の失敗から引数と理由を取り出す", async () => {
        const invoke = vi.fn(async () => {
            throw { code: "invalidValues", message: "m", detail: JSON.stringify(valueErrors[0]) };
        });
        const failure = await createToolsApi({ invoke: invoke as never })
            .validate("t", {})
            .catch((reason: unknown) => reason);
        expect(valuesErrorOf(failure)).toEqual({ arg: "a", reason: "wrong_type", message: "m" });
        expect(valuesErrorOf(new Error("other"))).toBeUndefined();
    });

    it("イベントの payload を渡す", async () => {
        const { api, handlers } = setup();
        const updated = vi.fn();
        await api.onJobUpdated(updated);
        handlers.get(JOB_UPDATED_EVENT)?.({ payload: { job_id: "j" } });
        expect(updated).toHaveBeenCalledWith({ job_id: "j" });
    });

    it("閉じる前の確認を聞いている間だけ、聞いていることを知らせる", async () => {
        const { api, invoke, handlers, unlisten } = setup();
        const requested = vi.fn<(request: CloseRequested) => void>();
        const stop = await api.onCloseRequested(requested);
        expect(invoke).toHaveBeenLastCalledWith("tools_close_handler_ready", { ready: true });

        handlers.get(CLOSE_REQUESTED_EVENT)?.({ payload: closeRequests[0] });
        expect(requested).toHaveBeenCalledWith(closeRequests[0]);

        stop();
        expect(unlisten).toHaveBeenCalled();
        expect(invoke).toHaveBeenLastCalledWith("tools_close_handler_ready", { ready: false });
    });
});
