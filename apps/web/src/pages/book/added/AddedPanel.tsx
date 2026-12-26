import type { AddedStep, BookLine } from "@shogi/book-client";
import { formatNumber, t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import { type ReactNode, useEffect, useEffectEvent, useState } from "react";
import { confirmDialog } from "../../../components/AppDialogs";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { useAddedFile } from "../export/useAddedFile";
import { VirtualRows } from "../moves/VirtualRows";
import { pickWithInput } from "../open/pickFile";
import { lineEnd } from "../view";
import { useBookViewer } from "../viewer/context";
import { Panel } from "../viewer/Panel";
import { AddedMenu } from "./AddedMenu";
import { AddedRow, entryHeight } from "./AddedRow";
import { addedEntries, needsBackup } from "./entries";
import { useAdditionEdits } from "./useAdditionEdits";

function Note({ alert, children }: { alert?: boolean; children: ReactNode }) {
    return (
        <div
            role={alert ? "alert" : undefined}
            className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-2 py-1"
        >
            {children}
        </div>
    );
}

/** 足した手の一覧。 */
export function AddedPanel({ analysis }: { analysis: AnalysisSwitch }) {
    const { book, state, view, layout, actions } = useBookViewer();
    const { additions, writable } = state;
    const { groups, moves, values, changedPositions, saved } = additions;
    const edits = useAdditionEdits();
    const added = useAddedFile(book);
    const [openedAt] = useState(() => Date.now());
    const [height, setHeight] = useState(0);
    const phone = layout.kind === "phone";
    const locked = !writable || edits.busy;

    const announce = useEffectEvent((result: "saved" | "failed") => {
        actions.notify({
            message:
                result === "saved"
                    ? t("bookPage.export.saved")
                    : t("bookPage.export.failure.notSaved"),
        });
    });
    useEffect(() => {
        if (added.result) announce(added.result);
    }, [added.result]);

    async function load() {
        const file = await pickWithInput(".db");
        if (file) await edits.importFile(file);
    }
    async function clear() {
        const confirmed = await confirmDialog({
            title: t("bookPage.added.confirmClear", { n: formatNumber(moves) }),
            actionLabel: t("bookPage.added.undo"),
            cancelLabel: t("bookPage.open.cancel"),
        });
        if (confirmed) await edits.clear();
    }
    function open({ sfen, ply }: AddedStep, line: BookLine | null) {
        const target = line ?? { start: sfen, startPly: ply, moves: [] };
        const onLine =
            view.line.start === target.start &&
            view.line.startPly === target.startPly &&
            lineEnd(target) <= lineEnd(view.line) &&
            target.moves.every((move, i) => move === view.line.moves[i]);
        if (onLine) actions.goTo(ply);
        else actions.open(target, "book", { ply });
        if (phone) actions.setPanel("moves");
    }

    const summary =
        values === "skipped"
            ? t("bookPage.added.skipped")
            : changedPositions !== null
              ? t("bookPage.added.changed", { n: formatNumber(changedPositions) })
              : null;
    const saveButton = (
        <Button variant="outline" className="px-3" onClick={() => void added.save()}>
            {t("bookPage.export.saveAdded")}
        </Button>
    );

    return (
        <Panel
            title={
                <>
                    {t("bookPage.added.title", { n: formatNumber(moves) })}
                    {!phone && summary && (
                        <span className="ml-3 font-sans text-xs font-normal text-wafuu-sumi-light">
                            {summary}
                        </span>
                    )}
                </>
            }
            actions={
                <>
                    {moves > 0 && (
                        <Button
                            variant="outline"
                            className="px-3"
                            onClick={() => actions.setPanel("export")}
                        >
                            {t("bookPage.export.title")}
                        </Button>
                    )}
                    <AddedMenu
                        items={[
                            {
                                label: t("bookPage.export.saveAdded"),
                                disabled: !writable || moves === 0,
                                onSelect: () => void added.save(),
                            },
                            {
                                label: t("bookPage.added.import"),
                                disabled: locked,
                                onSelect: () => void load(),
                            },
                            {
                                label: t("bookPage.added.clear"),
                                disabled: locked || moves === 0,
                                onSelect: () => void clear(),
                            },
                        ]}
                    />
                </>
            }
            onClose={() => actions.setPanel("moves")}
            scroll={false}
            fixed={
                <>
                    {phone && summary && (
                        <p className="shrink-0 border-b border-border px-2 py-1.5 text-xs text-wafuu-sumi-light">
                            {summary}
                        </p>
                    )}
                    {!writable && <Note>{t("bookPage.analyze.readOnly")}</Note>}
                    {!saved ? (
                        <Note alert>
                            <span className="text-destructive">
                                {t("bookPage.added.notStored")}
                            </span>
                            {saveButton}
                        </Note>
                    ) : (
                        needsBackup(additions, openedAt) && <Note>{saveButton}</Note>
                    )}
                </>
            }
        >
            {moves === 0 ? (
                <div className="flex flex-col items-start gap-3 px-2 py-3">
                    <p className="text-wafuu-sumi-light">{t("bookPage.export.addedNone")}</p>
                    <Button variant="outline" onClick={analysis.start}>
                        {t("bookPage.viewer.analyze")}
                    </Button>
                </div>
            ) : (
                <div
                    className="min-h-0 flex-1"
                    ref={(element) => {
                        if (!element) return;
                        const observer = new ResizeObserver(() => setHeight(element.clientHeight));
                        observer.observe(element);
                        return () => observer.disconnect();
                    }}
                >
                    <VirtualRows
                        rows={addedEntries(groups).map((entry) => ({
                            key:
                                entry.kind === "loaded"
                                    ? `${entry.group.id} ${entry.step.sfen} ${entry.step.usi}`
                                    : entry.group.id,
                            height: entryHeight(entry),
                            node: () => (
                                <AddedRow
                                    entry={entry}
                                    locked={locked}
                                    onOpen={open}
                                    onUndo={(id) => void edits.remove(id)}
                                />
                            ),
                        }))}
                        height={height}
                        top={0}
                        anchor=""
                        contain={layout.pageHeight === layout.h}
                    />
                </div>
            )}
        </Panel>
    );
}
