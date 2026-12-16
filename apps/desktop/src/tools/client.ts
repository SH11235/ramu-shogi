import type { NnueMeta } from "@shogi/app-core";
import { createContext, useContext } from "react";
import type { SavedEngineOptions } from "./matchModel";
import type {
    CloseRequest,
    EngineChoice,
    JobDetail,
    JobSummary,
    LogChunk,
    LogCursor,
    LogStream,
    MatchSummary,
    NnuePaths,
    RestartPlan,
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

/** 成果物はパス、ログはログのファイル名 (`stdout.log` など) で指す。ジョブのディレクトリはジョブだけで決まる。 */
export type RevealPathRequest =
    | { jobId: string; target: "artifact" | "log"; path: string }
    | { jobId: string; target: "job_dir"; path: null };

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
    tools_reveal_path(args: RevealPathRequest): Promise<void>;
    tools_engine_choices(): Promise<EngineChoice[]>;
    tools_nnue_paths(args: { nnueId: string }): Promise<NnuePaths>;
    /**
     * 対局評価のジョブの出力先を `analyze_selfplay` で集計した結果。
     * 利用者に別のジョブを意識させないように、Rust 側がその場で集計して返す。
     */
    tools_match_summary(args: { jobId: string }): Promise<MatchSummary>;
    tools_settings_get(): Promise<ToolsSettings>;
    tools_settings_set(args: { settings: ToolsSettings }): Promise<ToolsSettings>;
    tools_platform(): Promise<ToolsPlatform>;
    /** `tools://job-updated` の購読。返り値を呼ぶと解除する。 */
    onJobUpdated(listener: (jobId: string) => void): () => void;
    /**
     * 実行中のジョブがあるまま閉じようとしたときの知らせ (`tools://close-requested`)。
     * 購読している間だけ、アプリは閉じる要求を止めて確認を待つ。ウィンドウを閉じる要求そのものは Rust 側が受ける。
     */
    onCloseRequested(listener: (request: CloseRequest) => void): () => void;
    /** 実行中の全部のジョブに停止を頼み、頼んだジョブの id を返す。 */
    tools_close_stop_all(args: { mode: "graceful" | "force" }): Promise<string[]>;
    /** 確認の後でウィンドウを閉じる。動かしたまま閉じられない OS では、実行中のジョブが残っていると失敗する。 */
    tools_close_proceed(): Promise<void>;
}

export interface PathPickRequest {
    kind: "open_file" | "open_dir" | "save_file";
    extensions: string[];
    currentPath: string | null;
}

/** ファイル選択と OS の通知。Tauri の API を部品から直接呼ばず、ここを通す。 */
export interface ToolsHost {
    pickPath(request: PathPickRequest): Promise<string | null>;
    /** Desktop が管理する評価関数の一覧。 */
    listNnues(): Promise<NnueMeta[]>;
    /** 登録済みの外部エンジンの保存済みオプション。登録が無ければ失敗する。 */
    engineOptions(engineId: string): Promise<SavedEngineOptions>;
    /** アプリを開いている間に終わったジョブを OS の通知で知らせる。出せない環境では何もしない。 */
    notify(notice: { title: string; body: string }): void;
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
