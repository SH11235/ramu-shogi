import { type SimpleMessageId, t } from "@shogi/i18n";
import { Button, ListRow, ListRows, NativeSelect, SECTION_TITLE_CLASS } from "@shogi/ui";
import { type ReactElement, useState } from "react";
import type { JobArtifact } from "./api";
import type { NextUse } from "./dataModel";
import { isActiveKind, type JobKind } from "./jobState";
import { PathText } from "./PathText";
import { toolActionName } from "./toolCatalog";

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

/** これより多い成果物は、先頭だけを並べて残りを畳む (ログを画面の外へ押し出さない)。 */
const COLLAPSE_OVER = 10;
const COLLAPSED_SHOWN = 3;
/** 次の加工のうち、ボタンで並べる数。残りは「ほかの加工」にまとめる。 */
const NEXT_BUTTONS = 2;

/** 成果物の一覧。役割の名前とパス、書き込みの状態、場所を開く操作を 1 行にする。 */
export function JobArtifacts({
    artifacts,
    kind,
    emptyMessage,
    nextUses,
    onReveal,
    onUseNext,
}: {
    artifacts: JobArtifact[];
    kind: JobKind;
    /** 成果物が無いときの 1 行。 */
    emptyMessage: string;
    /** 出力を入力にできる次の加工 (勧める順)。無ければ空。 */
    nextUses: readonly NextUse[];
    onReveal: (artifact: JobArtifact) => void;
    onUseNext: (use: NextUse) => void;
}): ReactElement {
    const [expanded, setExpanded] = useState(false);
    const collapsed = artifacts.length > COLLAPSE_OVER && !expanded;
    const shown = collapsed ? artifacts.slice(0, COLLAPSED_SHOWN) : artifacts;
    const buttons = nextUses.slice(0, NEXT_BUTTONS);
    const others = nextUses.slice(NEXT_BUTTONS);
    return (
        <section className="flex flex-col gap-2">
            <h2 className={SECTION_TITLE_CLASS}>{t("desktop.toolsJob.artifactsTitle")}</h2>
            {artifacts.length === 0 ? (
                <p className="border-t border-border pt-3 text-sm text-wafuu-sumi-light">
                    {emptyMessage}
                </p>
            ) : (
                <ListRows>
                    {shown.map((artifact) => {
                        const role = artifactRoleLabel(artifact.role);
                        const status = artifactStatus(artifact, kind);
                        return (
                            <ListRow
                                key={`${artifact.role}:${artifact.path}`}
                                trailing={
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
            {artifacts.length > COLLAPSE_OVER && (
                <div>
                    <Button variant="ghost" size="sm" onClick={() => setExpanded(!expanded)}>
                        {expanded
                            ? t("desktop.toolsJob.artifactsCollapseButton")
                            : t("desktop.toolsJob.artifactsExpandButton", {
                                  count: artifacts.length,
                              })}
                    </Button>
                </div>
            )}
            {nextUses.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="text-xs text-wafuu-sumi-light">
                        {t("desktop.toolsData.nextUseLabel")}
                    </span>
                    {buttons.map((use) => (
                        <Button
                            key={use.toolName}
                            variant="outline"
                            size="sm"
                            onClick={() => onUseNext(use)}
                        >
                            {toolActionName(use.toolName)}
                        </Button>
                    ))}
                    {others.length > 0 && (
                        <NativeSelect
                            value=""
                            aria-label={t("desktop.toolsData.nextUseOtherLabel")}
                            onChange={(event) => {
                                const use = others.find(
                                    (item) => item.toolName === event.target.value,
                                );
                                if (use) onUseNext(use);
                            }}
                            className="h-9 bg-background py-0 text-sm"
                            wrapperClassName="w-44 shrink-0"
                        >
                            <option value="">{t("desktop.toolsData.nextUseOtherLabel")}</option>
                            {others.map((use) => (
                                <option key={use.toolName} value={use.toolName}>
                                    {toolActionName(use.toolName)}
                                </option>
                            ))}
                        </NativeSelect>
                    )}
                </div>
            )}
        </section>
    );
}
