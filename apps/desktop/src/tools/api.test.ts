import { describe, expect, it, vi } from "vitest";
import analyzeSelfplayDescribe from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/analyze_selfplay.describe.json";
import analyzeSelfplayStatusCompleted from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/analyze_selfplay.status.completed.json";
import analyzeSelfplayStatusStopped from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/analyze_selfplay.status.stopped.json";
import analyzeSelfplayValidateInputNotFound from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/analyze_selfplay.validate.input_not_found.json";
import analyzeSelfplayValidateOk from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/analyze_selfplay.validate.ok.json";
import filterTeacherDataDescribe from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/filter_teacher_data.describe.json";
import filterTeacherDataStatusCompleted from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/filter_teacher_data.status.completed.json";
import filterTeacherDataStatusStopped from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/filter_teacher_data.status.stopped.json";
import filterTeacherDataStatusStoppedMidway from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/filter_teacher_data.status.stopped_midway.json";
import filterTeacherDataValidateMissing from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/filter_teacher_data.validate.missing.json";
import filterTeacherDataValidateOk from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/filter_teacher_data.validate.ok.json";
import gensfenDescribe from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/gensfen.describe.json";
import gensfenStatusCompleted from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/gensfen.status.completed.json";
import gensfenStatusFailed from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/gensfen.status.failed.json";
import gensfenStatusResumedCompleted from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/gensfen.status.resumed_completed.json";
import gensfenStatusResumedRunning from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/gensfen.status.resumed_running.json";
import gensfenStatusRunning from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/gensfen.status.running.json";
import gensfenStatusStopped from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/gensfen.status.stopped.json";
import gensfenStatusStopping from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/gensfen.status.stopping.json";
import gensfenValidateOk from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/gensfen.validate.ok.json";
import gensfenValidateResumeMissing from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/gensfen.validate.resume_missing.json";
import gensfenValidateUsiConflict from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/gensfen.validate.usi_conflict.json";
import mergePsvDescribe from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/merge_psv.describe.json";
import mergePsvStatusCompleted from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/merge_psv.status.completed.json";
import mergePsvStatusStopped from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/merge_psv.status.stopped.json";
import mergePsvValidateInputNotFound from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/merge_psv.validate.input_not_found.json";
import mergePsvValidateOk from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/merge_psv.validate.ok.json";
import preprocessPsvDescribe from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/preprocess_psv.describe.json";
import preprocessPsvStatusCompleted from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/preprocess_psv.status.completed.json";
import preprocessPsvStatusStopped from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/preprocess_psv.status.stopped.json";
import preprocessPsvStatusStoppedMidway from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/preprocess_psv.status.stopped_midway.json";
import preprocessPsvValidateMissing from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/preprocess_psv.validate.missing.json";
import preprocessPsvValidateOk from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/preprocess_psv.validate.ok.json";
import psvDedupDescribe from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/psv_dedup.describe.json";
import psvDedupStatusCompleted from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/psv_dedup.status.completed.json";
import psvDedupStatusStopped from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/psv_dedup.status.stopped.json";
import psvDedupValidateInputNotFound from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/psv_dedup.validate.input_not_found.json";
import psvDedupValidateOk from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/psv_dedup.validate.ok.json";
import psvProfileDescribe from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/psv_profile.describe.json";
import psvProfileStatusCompleted from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/psv_profile.status.completed.json";
import psvProfileStatusStopped from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/psv_profile.status.stopped.json";
import psvProfileValidateInputNotFound from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/psv_profile.validate.input_not_found.json";
import psvProfileValidateOk from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/psv_profile.validate.ok.json";
import rescorePsvDescribe from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/rescore_psv.describe.json";
import rescorePsvStatusCompleted from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/rescore_psv.status.completed.json";
import rescorePsvStatusFailed from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/rescore_psv.status.failed.json";
import rescorePsvStatusRunning from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/rescore_psv.status.running.json";
import rescorePsvStatusStopped from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/rescore_psv.status.stopped.json";
import rescorePsvValidateConflict from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/rescore_psv.validate.conflict.json";
import rescorePsvValidateInputNotFound from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/rescore_psv.validate.input_not_found.json";
import rescorePsvValidateOk from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/rescore_psv.validate.ok.json";
import rescorePsvValidateParseError from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/rescore_psv.validate.parse_error.json";
import shuffleDescribe from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/shuffle_psv.describe.json";
import shuffleCompleted from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/shuffle_psv.status.completed.json";
import shuffleFailed from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/shuffle_psv.status.failed.json";
import shufflePsvStatusStopped from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/shuffle_psv.status.stopped.json";
import shufflePsvValidateInputNotFound from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/shuffle_psv.validate.input_not_found.json";
import shufflePsvValidateJobPathConflict from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/shuffle_psv.validate.job_path_conflict.json";
import shuffleValidateOk from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/shuffle_psv.validate.ok.json";
import shuffleParseError from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/shuffle_psv.validate.parse_error.json";
import splitPsvDescribe from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/split_psv.describe.json";
import splitPsvStatusCompleted from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/split_psv.status.completed.json";
import splitPsvStatusStopped from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/split_psv.status.stopped.json";
import splitPsvStatusStoppedMidway from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/split_psv.status.stopped_midway.json";
import splitPsvValidateMissing from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/split_psv.validate.missing.json";
import splitPsvValidateOk from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/split_psv.validate.ok.json";
import tournamentDescribe from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/tournament.describe.json";
import tournamentStatusCompleted from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/tournament.status.completed.json";
import tournamentStatusCompletedWithResults from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/tournament.status.completed_with_results.json";
import tournamentRunning from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/tournament.status.running.json";
import tournamentStatusRunningWithResults from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/tournament.status.running_with_results.json";
import tournamentStatusStopped from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/tournament.status.stopped.json";
import tournamentStatusStoppedInPreflight from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/tournament.status.stopped_in_preflight.json";
import tournamentStopping from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/tournament.status.stopping.json";
import tournamentValidateNoTimeControl from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/tournament.validate.no_time_control.json";
import tournamentValidateOk from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/tournament.validate.ok.json";
import tournamentValidateParseConflict from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/tournament.validate.parse_conflict.json";
import validatePsvDescribe from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/validate_psv.describe.json";
import validatePsvStatusCompleted from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/validate_psv.status.completed.json";
import validatePsvStatusStopped from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/validate_psv.status.stopped.json";
import validatePsvValidateInputNotFound from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/validate_psv.validate.input_not_found.json";
import validatePsvValidateOk from "../../src-tauri/crates/tools-runner/tests/fixtures/rshogi/validate_psv.validate.ok.json";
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
        const describes: ToolDescribe[] = [
            analyzeSelfplayDescribe,
            filterTeacherDataDescribe,
            gensfenDescribe,
            mergePsvDescribe,
            preprocessPsvDescribe,
            psvDedupDescribe,
            psvProfileDescribe,
            rescorePsvDescribe,
            shuffleDescribe,
            splitPsvDescribe,
            tournamentDescribe,
            validatePsvDescribe,
        ];
        const statuses: ToolStatus[] = [
            analyzeSelfplayStatusCompleted,
            analyzeSelfplayStatusStopped,
            filterTeacherDataStatusCompleted,
            filterTeacherDataStatusStopped,
            filterTeacherDataStatusStoppedMidway,
            gensfenStatusCompleted,
            gensfenStatusFailed,
            gensfenStatusResumedCompleted,
            gensfenStatusResumedRunning,
            gensfenStatusRunning,
            gensfenStatusStopped,
            gensfenStatusStopping,
            mergePsvStatusCompleted,
            mergePsvStatusStopped,
            preprocessPsvStatusCompleted,
            preprocessPsvStatusStopped,
            preprocessPsvStatusStoppedMidway,
            psvDedupStatusCompleted,
            psvDedupStatusStopped,
            psvProfileStatusCompleted,
            psvProfileStatusStopped,
            rescorePsvStatusCompleted,
            rescorePsvStatusFailed,
            rescorePsvStatusRunning,
            rescorePsvStatusStopped,
            shuffleCompleted,
            shuffleFailed,
            shufflePsvStatusStopped,
            splitPsvStatusCompleted,
            splitPsvStatusStopped,
            splitPsvStatusStoppedMidway,
            tournamentStatusCompleted,
            tournamentStatusCompletedWithResults,
            tournamentRunning,
            tournamentStatusRunningWithResults,
            tournamentStatusStopped,
            tournamentStatusStoppedInPreflight,
            tournamentStopping,
            validatePsvStatusCompleted,
            validatePsvStatusStopped,
        ];
        const validations: Validation[] = [
            analyzeSelfplayValidateInputNotFound,
            analyzeSelfplayValidateOk,
            filterTeacherDataValidateMissing,
            filterTeacherDataValidateOk,
            gensfenValidateOk,
            gensfenValidateResumeMissing,
            gensfenValidateUsiConflict,
            mergePsvValidateInputNotFound,
            mergePsvValidateOk,
            preprocessPsvValidateMissing,
            preprocessPsvValidateOk,
            psvDedupValidateInputNotFound,
            psvDedupValidateOk,
            psvProfileValidateInputNotFound,
            psvProfileValidateOk,
            rescorePsvValidateConflict,
            rescorePsvValidateInputNotFound,
            rescorePsvValidateOk,
            rescorePsvValidateParseError,
            shufflePsvValidateInputNotFound,
            shufflePsvValidateJobPathConflict,
            shuffleValidateOk,
            shuffleParseError,
            splitPsvValidateMissing,
            splitPsvValidateOk,
            tournamentValidateNoTimeControl,
            tournamentValidateOk,
            tournamentValidateParseConflict,
            validatePsvValidateInputNotFound,
            validatePsvValidateOk,
        ];
        expect(new Set(describes.map((describe) => describe.tool)).size).toBe(12);
        expect(statuses.map((status) => status.state)).toContain("stopping");
        expect(validations.map((validation) => validation.ok)).toContain(false);
        const unsized = validations.flatMap((validation) =>
            (validation.plan?.inputs ?? []).filter((input) => input.bytes === null),
        );
        expect(unsized.length).toBeGreaterThan(0);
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

        await api.validate("bundled:gensfen", { resume: true });
        expect(invoke).toHaveBeenLastCalledWith("tools_validate", {
            toolId: "bundled:gensfen",
            values: { resume: true },
        });
        await api.validate("bundled:gensfen", { resume: true }, "p");
        expect(invoke).toHaveBeenLastCalledWith("tools_validate", {
            toolId: "bundled:gensfen",
            values: { resume: true },
            parentJobId: "p",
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
