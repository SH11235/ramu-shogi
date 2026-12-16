import type { NnueMeta } from "@shogi/app-core";
import type { ArgSpec, JobDetail, ToolDescribe } from "./api";
import type { ArgUi, ArgValueSpec, ToolsHost, ToolsRuntime } from "./client";
import {
    createFakeToolsClient,
    type FakeTools,
    type FakeToolsOptions,
    fakeRequest,
} from "./fakeClient";
import type { SavedEngineOptions } from "./matchModel";

const TEST_NOW = new Date(2026, 11, 16, 13, 43, 0);

type ArgOverrides = Partial<Omit<ArgSpec, "value" | "ui">> & {
    value?: Partial<ArgValueSpec>;
    ui?: Partial<ArgUi>;
};

export function testArg(id: string, overrides: ArgOverrides = {}): ArgSpec {
    const { value, ui, ...rest } = overrides;
    return {
        id,
        long: id.replaceAll("_", "-"),
        short: null,
        positional: false,
        index: null,
        help: `help of ${id}`,
        long_help: null,
        required: false,
        default: null,
        conflicts_with: [],
        requires: [],
        required_unless: [],
        hidden: false,
        available: true,
        unavailable_reason: null,
        ...rest,
        value: {
            kind: "string",
            min_values: 1,
            max_values: 1,
            repeatable: false,
            default_missing: null,
            delimiter: null,
            possible_values: [],
            range: null,
            ...value,
        },
        ui: {
            role: "plain",
            file_kinds: [],
            format_hint: null,
            unit: null,
            section: "advanced",
            dangers: [],
            gui: "allowed",
            ...ui,
        },
    };
}

export function testDescription(
    tool: string,
    args: ArgSpec[],
    resumeArgs: string[] = [],
): ToolDescribe {
    return {
        schema: 1,
        tool,
        package_version: "0.1.0",
        build: { commit: null, features: [] },
        capabilities: {
            validate_only: true,
            job_status_file: true,
            job_stop_file: true,
            resume: { mode: resumeArgs.length > 0 ? "flag" : "none", args: resumeArgs },
        },
        command: {
            name: tool,
            about: null,
            long_about: null,
            args,
            subcommands: [],
            subcommand_required: false,
        },
    };
}

export function testJob(overrides: Partial<JobDetail> & { job_id: string }): JobDetail {
    return {
        title: overrides.job_id,
        tool_id: "bundled:shuffle_psv",
        tool_name: "shuffle_psv",
        state: "running",
        outcome: null,
        error: null,
        progress: null,
        phase: null,
        current: null,
        created_at: TEST_NOW.toISOString(),
        started_at: TEST_NOW.toISOString(),
        finished_at: null,
        seen: true,
        resumable: false,
        request: fakeRequest({ job_id: overrides.job_id }),
        runner_state: null,
        status: null,
        result: null,
        artifacts: [],
        log_sizes: { stdout: 0, stderr: 0 },
        ...overrides,
    };
}

export interface TestRuntime {
    runtime: ToolsRuntime;
    fake: FakeTools;
    /** OS の通知として出した知らせ。 */
    notices: { title: string; body: string }[];
}

export function testNnue(id: string, overrides: Partial<NnueMeta> = {}): NnueMeta {
    return {
        id,
        displayName: `${id}.nnue`,
        originalFileName: `${id}.nnue`,
        size: 1000,
        contentHashSha256: id,
        source: "user-uploaded",
        createdAt: 0,
        verified: true,
        ...overrides,
    };
}

export function createTestRuntime(
    options: Omit<FakeToolsOptions, "now"> & {
        nnues?: NnueMeta[];
        engineOptions?: Record<string, SavedEngineOptions>;
    },
    pickedPath: string | null = null,
): TestRuntime {
    const fake = createFakeToolsClient({ now: TEST_NOW, ...options });
    const notices: TestRuntime["notices"] = [];
    const host: ToolsHost = {
        pickPath: async () => pickedPath,
        pickFiles: async () => (pickedPath === null ? [] : [pickedPath]),
        listNnues: async () => options.nnues ?? [],
        engineOptions: async (engineId) => {
            const saved = options.engineOptions?.[engineId];
            if (!saved) throw new Error(`engine is not registered: ${engineId}`);
            return saved;
        },
        notify: (notice) => notices.push(notice),
    };
    return { runtime: { client: fake.client, host, now: () => TEST_NOW }, fake, notices };
}
