import { useEffect, useState } from "react";
import type { JobDetail } from "./api";
import { useToolsRuntime } from "./client";
import { errorText } from "./errorText";
import { subscribe } from "./subscription";

interface JobDetailState {
    job: JobDetail | null;
    error: string | null;
}

/** ジョブ 1 件を読み、更新の知らせのたびに読み直す。 */
export function useJobDetail(jobId: string): JobDetailState {
    const { client } = useToolsRuntime();
    const [state, setState] = useState<JobDetailState>({ job: null, error: null });

    useEffect(() => {
        let latest = 0;
        let active = true;
        const load = () => {
            const ticket = ++latest;
            client.getJob(jobId).then(
                (job) => {
                    if (active && ticket === latest) setState({ job, error: null });
                },
                (error: unknown) => {
                    if (active && ticket === latest) {
                        setState((current) => ({ job: current.job, error: errorText(error) }));
                    }
                },
            );
        };
        load();
        const unsubscribe = subscribe(client, async () => {
            const unlisten = await client.onJobUpdated((updated) => {
                if (updated.job_id === jobId) load();
            });
            // 購読が成り立つ前に終わったジョブは、終わりの知らせをもう送らないので、ここで読み直す。
            if (active) load();
            return unlisten;
        });
        return () => {
            active = false;
            unsubscribe();
        };
    }, [client, jobId]);

    return state;
}

/** 経過の表示のために、今の時刻を一定の間隔で取り直す。 */
export function useNow(intervalMs = 30_000): Date {
    const { now } = useToolsRuntime();
    const [value, setValue] = useState(() => now());
    useEffect(() => {
        const timer = setInterval(() => setValue(now()), intervalMs);
        return () => clearInterval(timer);
    }, [now, intervalMs]);
    return value;
}
