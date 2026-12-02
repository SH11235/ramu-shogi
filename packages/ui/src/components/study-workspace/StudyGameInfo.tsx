/**
 * 研究ノートの対局情報（棋戦・日時・結果・持ち時間・エンジンの条件など、meta の項目）。
 * 項目が無ければ何も出さない。長い値（USI オプションの一覧など）があるので、畳んで置く。
 */

import type { StudyOrigin } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import type { ReactElement } from "react";
import { studyMetaEntries } from "./studyView";

interface StudyGameInfoProps {
    meta: Record<string, string>;
    originKind: StudyOrigin["kind"];
    className?: string;
}

export function StudyGameInfo({
    meta,
    originKind,
    className,
}: StudyGameInfoProps): ReactElement | null {
    const entries = studyMetaEntries(meta, originKind);
    if (entries.length === 0) return null;
    return (
        <details className={cn("min-w-0", className)}>
            <summary className="shrink-0 cursor-pointer select-none hover:text-foreground">
                対局情報
            </summary>
            <dl className="flex max-h-40 w-fit max-w-full flex-wrap gap-x-5 gap-y-1.5 overflow-y-auto rounded-md border border-border bg-background px-3 py-2 text-foreground">
                {entries.map((entry) => (
                    <div key={entry.key} className="flex min-w-0 max-w-full items-baseline gap-2">
                        <dt className="whitespace-nowrap text-muted-foreground">{entry.label}</dt>
                        <dd className="min-w-0 [overflow-wrap:anywhere]">{entry.value}</dd>
                    </div>
                ))}
            </dl>
        </details>
    );
}
