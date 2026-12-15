import { t } from "@shogi/i18n";
import { Button, ChoiceGroup, SECTION_TITLE_CLASS } from "@shogi/ui";
import { type ReactElement, useEffect, useRef, useState } from "react";
import { useToolsRuntime } from "./client";
import { errorDetail } from "./format";
import type { LogCursor, LogStream } from "./types";

const CHUNK_BYTES = 64 * 1024;
/** 画面に持つ文字数の上限。超えた分は先頭から捨てる (全文はログの場所で読める)。 */
const MAX_BUFFER_CHARS = 256 * 1024;
const POLL_MS = 2000;
const BOTTOM_SLACK_PX = 24;

interface LogState {
    stream: LogStream;
    text: string;
    truncated: boolean;
    error: string | null;
    loaded: boolean;
}

const emptyLog = (stream: LogStream): LogState => ({
    stream,
    text: "",
    truncated: false,
    error: null,
    loaded: false,
});

/**
 * ログの末尾を出す。動いている間は続きを読み足し、末尾を見ているときだけ追従する
 * (上へ戻って読んでいる途中で、勝手に末尾へ飛ばさない)。ジョブごとに key を変えて使う。
 */
export function JobLog({
    jobId,
    live,
    initialStream,
    onRevealLog,
}: {
    jobId: string;
    /** ジョブが動いていて、出力が増える間 true。 */
    live: boolean;
    initialStream: LogStream;
    onRevealLog: () => void;
}): ReactElement {
    const { client } = useToolsRuntime();
    const [stream, setStream] = useState<LogStream>(initialStream);
    const [stored, setStored] = useState<LogState>(() => emptyLog(initialStream));
    const [following, setFollowing] = useState(true);
    const box = useRef<HTMLPreElement>(null);
    const state = stored.stream === stream ? stored : emptyLog(stream);

    useEffect(() => {
        let current = true;
        let busy = false;
        let cursor: LogCursor | null = null;
        const tick = async () => {
            if (busy) return;
            busy = true;
            try {
                const chunk = await client.tools_job_log({
                    jobId,
                    stream,
                    cursor,
                    maxBytes: CHUNK_BYTES,
                });
                if (!current) return;
                cursor = chunk.next_cursor;
                setStored((previous) => {
                    const base = previous.stream === stream ? previous : emptyLog(stream);
                    return {
                        stream,
                        text: (base.text + chunk.text).slice(-MAX_BUFFER_CHARS),
                        truncated: base.truncated || chunk.truncated,
                        error: null,
                        loaded: true,
                    };
                });
            } catch (error) {
                if (!current) return;
                setStored((previous) => ({
                    ...(previous.stream === stream ? previous : emptyLog(stream)),
                    error: errorDetail(error),
                    loaded: true,
                }));
            } finally {
                busy = false;
            }
        };
        void tick();
        const timer = live ? setInterval(tick, POLL_MS) : null;
        const unsubscribe = client.onJobUpdated((updated) => {
            if (updated === jobId) void tick();
        });
        return () => {
            current = false;
            if (timer !== null) clearInterval(timer);
            unsubscribe();
        };
    }, [client, jobId, stream, live]);

    useEffect(() => {
        const element = box.current;
        if (following && element) element.scrollTop = element.scrollHeight;
    });

    return (
        <section className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <h2 className={SECTION_TITLE_CLASS}>{t("desktop.toolsJob.logTitle")}</h2>
                <ChoiceGroup
                    options={[
                        { value: "stdout", label: t("desktop.toolsJob.stdoutButton") },
                        { value: "stderr", label: t("desktop.toolsJob.stderrButton") },
                    ]}
                    value={stream}
                    onChange={(next) => {
                        setStream(next);
                        setFollowing(true);
                    }}
                />
                <span className="flex-1" />
                {!following && (
                    <Button variant="ghost" size="sm" onClick={() => setFollowing(true)}>
                        {t("desktop.toolsJob.logFollowButton")}
                    </Button>
                )}
                <Button variant="ghost" size="sm" onClick={onRevealLog}>
                    {t("desktop.toolsJob.revealLogButton")}
                </Button>
            </div>
            <div className="flex flex-col gap-2 border-t border-border pt-2">
                {state.truncated && (
                    <p className="text-xs text-wafuu-sumi-light">
                        {t("desktop.toolsJob.logTruncatedMessage")}
                    </p>
                )}
                {state.error && (
                    <p className="text-xs text-destructive">
                        {t("desktop.toolsJob.logError", { detail: state.error })}
                    </p>
                )}
                {state.loaded && state.text === "" && !state.error ? (
                    <p className="text-sm text-wafuu-sumi-light">
                        {t("desktop.toolsJob.logEmptyMessage")}
                    </p>
                ) : (
                    <pre
                        ref={box}
                        onScroll={(event) => {
                            const element = event.currentTarget;
                            const atBottom =
                                element.scrollHeight - element.scrollTop - element.clientHeight <=
                                BOTTOM_SLACK_PX;
                            if (atBottom !== following) setFollowing(atBottom);
                        }}
                        className="max-h-96 overflow-auto whitespace-pre font-mono text-xs leading-normal text-wafuu-sumi"
                    >
                        {state.text}
                    </pre>
                )}
            </div>
        </section>
    );
}
