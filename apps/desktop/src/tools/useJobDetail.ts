import { useEffect, useState } from "react";
import { useToolsRuntime } from "./client";
import { errorDetail } from "./format";
import type { JobDetail } from "./types";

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
            client.tools_job_get({ jobId }).then(
                (job) => {
                    if (active && ticket === latest) setState({ job, error: null });
                },
                (error: unknown) => {
                    if (active && ticket === latest) {
                        setState((current) => ({ job: current.job, error: errorDetail(error) }));
                    }
                },
            );
        };
        load();
        const unsubscribe = client.onJobUpdated((updated) => {
            if (updated === jobId) load();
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
