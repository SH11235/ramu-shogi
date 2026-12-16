import type { NnueMeta } from "@shogi/app-core";
import { createContext, useContext } from "react";
import type { ArgSpec, ToolsApi, ToolValues, ValidationPlan } from "./api";
import { normalizeDescribe } from "./describeShape";
import type { SavedEngineOptions } from "./matchModel";

/** 画面が Rust 側に頼むこと。偽物も同じ形を実装する。 */
export type ToolsClient = ToolsApi;

/** Rust 側の command の窓口に、受け取った引数定義の形をそろえる処理をかぶせる。 */
export function createToolsClient(api: ToolsApi): ToolsClient {
    return {
        ...api,
        describeTool: async (toolId) => normalizeDescribe(await api.describeTool(toolId)),
    };
}

export type ToolValue = ToolValues[string];
export type PlanInput = ValidationPlan["inputs"][number];
export type PlanOutput = ValidationPlan["outputs"][number];
export type ArgValueSpec = ArgSpec["value"];
export type ArgUi = ArgSpec["ui"];

export interface PathPickRequest {
    kind: "open_file" | "open_dir" | "save_file";
    extensions: string[];
    currentPath: string | null;
}

/** ファイル選択と OS の通知。Tauri の API を部品から直接呼ばず、ここを通す。 */
export interface ToolsHost {
    pickPath(request: PathPickRequest): Promise<string | null>;
    /** 入力のファイルをまとめて選ぶ。選ばなければ空。 */
    pickFiles(request: { extensions: string[]; currentPath: string | null }): Promise<string[]>;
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
