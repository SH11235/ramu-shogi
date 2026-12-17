import type { ToolsClient } from "./client";

/**
 * 同じツールで最後に実行したジョブの出力先。出力先の提案にだけ使うので、
 * 一覧や記録が読めなくても設定画面は開けるよう、失敗は「前の出力先なし」として扱う。
 */
export async function previousOutDir(
    client: Pick<ToolsClient, "listJobs" | "getJob">,
    toolName: string,
): Promise<string | undefined> {
    try {
        const page = await client.listJobs(50, null);
        const previous = page.jobs.find((job) => job.tool_name === toolName);
        if (!previous) return undefined;
        const out = (await client.getJob(previous.job_id)).request.values.out_dir;
        return typeof out === "string" ? out : undefined;
    } catch {
        return undefined;
    }
}
