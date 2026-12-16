import { type SimpleMessageId, t } from "@shogi/i18n";
import { Button, ListRow, ListRows, NativeSelect, SECTION_TITLE_CLASS } from "@shogi/ui";
import type { ReactElement } from "react";
import type { JobArtifact } from "./api";
import type { NextUse } from "./dataModel";
import { isActiveKind, type JobKind } from "./jobState";
import { PathText } from "./PathText";
import { toolDisplayName } from "./toolCatalog";

const ROLE_LABELS: Record<string, SimpleMessageId> = {
    output: "desktop.toolsJob.outputRoleLabel",
    game_records: "desktop.toolsJob.gameRecordsRoleLabel",
    report: "desktop.toolsJob.reportRoleLabel",
    log: "desktop.toolsJob.logRoleLabel",
};

export function artifactRoleLabel(role: string): string {
    return t(ROLE_LABELS[role] ?? "desktop.toolsJob.outputRoleLabel");
}

function artifactStatus(artifact: JobArtifact, kind: JobKind): string | null {
    if (artifact.role === "partial") return t("desktop.toolsJob.artifactPartialLabel");
    if (artifact.complete) return null;
    return t(
        isActiveKind(kind)
            ? "desktop.toolsJob.artifactWritingLabel"
            : "desktop.toolsJob.artifactIncompleteLabel",
    );
}

/** 成果物の一覧。役割の名前とパス、書き込みの状態、場所を開く操作を 1 行にする。 */
export function JobArtifacts({
    artifacts,
    kind,
    onReveal,
    nextUsesOf,
    onUseNext,
}: {
    artifacts: JobArtifact[];
    kind: JobKind;
    onReveal: (artifact: JobArtifact) => void;
    /** その成果物を入力にできる加工。無ければ空。 */
    nextUsesOf: (artifact: JobArtifact) => NextUse[];
    onUseNext: (use: NextUse) => void;
}): ReactElement {
    return (
        <section className="flex flex-col gap-2">
            <h2 className={SECTION_TITLE_CLASS}>{t("desktop.toolsJob.artifactsTitle")}</h2>
            {artifacts.length === 0 ? (
                <p className="border-t border-border pt-3 text-sm text-wafuu-sumi-light">
                    {t("desktop.toolsJob.artifactsEmptyMessage")}
                </p>
            ) : (
                <ListRows>
                    {artifacts.map((artifact) => {
                        const role = artifactRoleLabel(artifact.role);
                        const status = artifactStatus(artifact, kind);
                        const uses = nextUsesOf(artifact);
                        return (
                            <ListRow
                                key={`${artifact.role}:${artifact.path}`}
                                trailing={
                                    <>
                                        {uses.length > 0 && (
                                            <NativeSelect
                                                value=""
                                                aria-label={t("desktop.toolsData.nextUseLabel")}
                                                onChange={(event) => {
                                                    const use = uses.find(
                                                        (item) =>
                                                            item.toolName === event.target.value,
                                                    );
                                                    if (use) onUseNext(use);
                                                }}
                                                className="h-9 bg-background py-0 text-sm"
                                                wrapperClassName="w-32 shrink-0"
                                            >
                                                <option value="">
                                                    {t("desktop.toolsData.nextUseOption")}
                                                </option>
                                                {uses.map((use) => (
                                                    <option key={use.toolName} value={use.toolName}>
                                                        {toolDisplayName(use.toolName)}
                                                    </option>
                                                ))}
                                            </NativeSelect>
                                        )}
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            aria-label={t("desktop.toolsJob.revealLabel", {
                                                name: role,
                                            })}
                                            onClick={() => onReveal(artifact)}
                                        >
                                            {t("desktop.toolsJob.revealButton")}
                                        </Button>
                                    </>
                                }
                            >
                                <div className="flex min-w-0 flex-1 items-center gap-3 px-2 py-2">
                                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                                        <span className="truncate text-base font-medium text-wafuu-sumi">
                                            {role}
                                        </span>
                                        <PathText
                                            path={artifact.path}
                                            className="text-wafuu-sumi-light"
                                        />
                                    </div>
                                    {status && (
                                        <span className="shrink-0 text-xs text-wafuu-sumi-light">
                                            {status}
                                        </span>
                                    )}
                                </div>
                            </ListRow>
                        );
                    })}
                </ListRows>
            )}
        </section>
    );
}
