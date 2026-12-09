import type { StudyOrigin } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { studyMetaEntries } from "./studyView";

const SUMMARY_KEYS = new Set([
    "event",
    "playedAt",
    "finishedAt",
    "venue",
    "result",
    "termination",
    "timeControl",
]);

interface StudyGameInfoProps {
    meta: Record<string, string>;
    originKind: StudyOrigin["kind"];
}

export function StudyGameInfo({ meta, originKind }: StudyGameInfoProps): ReactElement | null {
    const entries = studyMetaEntries(meta, originKind);
    if (entries.length === 0) return null;
    const facts = entries.filter((entry) => SUMMARY_KEYS.has(entry.key));
    const details = entries.filter((entry) => !SUMMARY_KEYS.has(entry.key));
    const fields = (items: typeof entries, label: string) => (
        <dl
            aria-label={label}
            className="flex max-h-40 min-w-0 max-w-full flex-wrap items-baseline gap-x-4 gap-y-1 overflow-y-auto text-xs"
        >
            {items.map(({ key, label, value }) => (
                <div key={key} className="flex min-w-0 max-w-full items-baseline gap-1.5">
                    <dt className="max-w-[50%] text-wafuu-sumi-light [overflow-wrap:anywhere]">
                        {label}
                    </dt>
                    <dd className="min-w-0 text-wafuu-sumi [overflow-wrap:anywhere]">{value}</dd>
                </div>
            ))}
        </dl>
    );
    return (
        <>
            {facts.length > 0 && fields(facts, t("study.gameInfo.factsLabel"))}
            {details.length > 0 && (
                <details className="min-w-0 max-w-full open:basis-full">
                    <summary className="w-fit cursor-pointer hover:text-wafuu-sumi">
                        {t("study.gameInfo.detailsHeading")}
                    </summary>
                    {fields(details, t("study.gameInfo.detailsLabel"))}
                </details>
            )}
        </>
    );
}
