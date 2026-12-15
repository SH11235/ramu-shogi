import { createContext, useContext } from "react";
import type {
    EngineChoice,
    JobDetail,
    JobSummary,
    LogChunk,
    LogCursor,
    LogStream,
    RestartPlan,
    RevealTarget,
    ToolDescription,
    ToolSummary,
    ToolsPlatform,
    ToolsSettings,
    ToolValues,
    ValidateResponse,
} from "./types";

export interface JobStartRequest {
    toolId: string;
    values: ToolValues;
    title: string;
    confirmedOverwrites: string[];
    uses: { nnueIds: string[] };
    parentJobId: string | null;
}

/** 画面が Rust 側に頼むこと。関数の名前は Tauri の command と 1 対 1 に対応させる。 */
export interface ToolsClient {
    tools_list(): Promise<ToolSummary[]>;
    tools_describe(args: { toolId: string }): Promise<ToolDescription>;
    tools_validate(args: { toolId: string; values: ToolValues }): Promise<ValidateResponse>;
    tools_job_start(args: JobStartRequest): Promise<{ job_id: string }>;
    tools_job_restart_plan(args: { jobId: string }): Promise<RestartPlan>;
    tools_job_list(args: {
        limit: number;
        before: string | null;
    }): Promise<{ jobs: JobSummary[]; has_more: boolean }>;
    tools_job_get(args: { jobId: string }): Promise<JobDetail>;
    tools_job_log(args: {
        jobId: string;
        stream: LogStream;
        cursor: LogCursor | null;
        maxBytes: number;
    }): Promise<LogChunk>;
    tools_job_stop(args: { jobId: string; mode: "graceful" | "force" }): Promise<void>;
    tools_job_mark_seen(args: { jobIds: string[] }): Promise<void>;
    tools_job_remove(args: { jobId: string }): Promise<void>;
    tools_reveal_path(args: { jobId: string; target: RevealTarget; path: string }): Promise<void>;
    tools_engine_choices(): Promise<EngineChoice[]>;
    tools_settings_get(): Promise<ToolsSettings>;
    tools_settings_set(settings: ToolsSettings): Promise<ToolsSettings>;
    tools_platform(): Promise<ToolsPlatform>;
    /** `tools://job-updated` の購読。返り値を呼ぶと解除する。 */
    onJobUpdated(listener: (jobId: string) => void): () => void;
}

export interface PathPickRequest {
    kind: "open_file" | "open_dir" | "save_file";
    extensions: string[];
    currentPath: string | null;
}

/** ウィンドウとファイル選択。Tauri の API を部品から直接呼ばず、ここを通す。 */
export interface ToolsHost {
    pickPath(request: PathPickRequest): Promise<string | null>;
    /** ウィンドウを閉じる要求を受け取る。受け取っている間、ウィンドウは勝手には閉じない。 */
    onCloseRequested(listener: () => void): () => void;
    closeWindow(): Promise<void>;
}

export interface ToolsRuntime {
    client: ToolsClient;
    host: ToolsHost;
    /** 経過と「今日」の基準にする今の時刻。 */
    now: () => Date;
}

const ToolsRuntimeContext = createContext<ToolsRuntime | null>(null);

export const ToolsRuntimeProvider = ToolsRuntimeContext.Provider;

export function useToolsRuntime(): ToolsRuntime {
    const runtime = useContext(ToolsRuntimeContext);
    if (!runtime) throw new Error("ToolsRuntimeProvider is missing");
    return runtime;
}
