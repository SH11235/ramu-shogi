import { t } from "@shogi/i18n";
import { Button, ChoiceGroup, SECTION_TITLE_CLASS } from "@shogi/ui";
import { type ReactElement, useEffect, useRef, useState } from "react";
import type { LogStream } from "./api";
import { useToolsRuntime } from "./client";
import { createLogReader, EMPTY_LOG, type LogReader, type LogView } from "./logReader";
import { subscribe } from "./subscription";

const POLL_MS = 2000;
const BOTTOM_SLACK_PX = 24;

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
    onRevealLog: (stream: LogStream) => void;
}): ReactElement {
    const { client } = useToolsRuntime();
    const [picked, setPicked] = useState<LogStream | null>(null);
    // 利用者が選ぶまでは、状態に合うほうを出す (失敗したらエラー出力に替わる)。
    const stream = picked ?? initialStream;
    const [stored, setStored] = useState<{ stream: LogStream; view: LogView }>({
        stream,
        view: EMPTY_LOG,
    });
    const [following, setFollowing] = useState(true);
    const box = useRef<HTMLPreElement>(null);
    const reader = useRef<LogReader | null>(null);
    const state = stored.stream === stream ? stored.view : EMPTY_LOG;

    useEffect(() => {
        const created = createLogReader({
            client,
            jobId,
            stream,
            onChange: (view) => setStored({ stream, view }),
        });
        reader.current = created;
        created.read();
        const unsubscribe = subscribe(client, () =>
            client.onJobUpdated((updated) => {
                if (updated.job_id === jobId) created.read();
            }),
        );
        return () => {
            unsubscribe();
            created.dispose();
            reader.current = null;
        };
    }, [client, jobId, stream]);

    useEffect(() => {
        if (!live) {
            // 終わった直後に、最後に書かれた分を読み足す。
            reader.current?.read();
            return;
        }
        const timer = setInterval(() => reader.current?.read(), POLL_MS);
        return () => clearInterval(timer);
    }, [live]);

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
                        setPicked(next);
                        setFollowing(true);
                    }}
                />
                <span className="flex-1" />
                {!following && (
                    <Button variant="ghost" size="sm" onClick={() => setFollowing(true)}>
                        {t("desktop.toolsJob.logFollowButton")}
                    </Button>
                )}
                <Button variant="ghost" size="sm" onClick={() => onRevealLog(stream)}>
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
                        {t(
                            live
                                ? "desktop.toolsJob.logEmptyMessage"
                                : "desktop.toolsJob.logNoneMessage",
                        )}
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
                        className="tool-log max-h-60 overflow-y-auto overflow-x-hidden pr-2 whitespace-pre-wrap wrap-anywhere font-mono text-xs leading-normal text-wafuu-sumi"
                    >
                        {state.text}
                    </pre>
                )}
            </div>
        </section>
    );
}
