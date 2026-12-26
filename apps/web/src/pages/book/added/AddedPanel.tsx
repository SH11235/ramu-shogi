import type { AddedStep, BookLine } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import { type ReactNode, useState } from "react";
import { confirmDialog } from "../../../components/AppDialogs";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { unitPx } from "../layout";
import { VirtualRows } from "../moves/VirtualRows";
import { pickWithInput } from "../open/pickFile";
import { lineEnd } from "../view";
import { useBookViewer } from "../viewer/context";
import { Panel } from "../viewer/Panel";
import { AddedMenu } from "./AddedMenu";
import { AddedRow, entryHeight } from "./AddedRow";
import { addedEntries, losesAdditions, needsBackup, usedMoves } from "./entries";
import { type Removed, useAdditionEdits } from "./useAdditionEdits";
import { useSaveAdded } from "./useSaveAdded";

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
    const { state, view, layout, actions } = useBookViewer();
    const { additions, writable } = state;
    const { groups, moves, values, changedPositions } = additions;
    const edits = useAdditionEdits();
    const save = useSaveAdded();
    const [openedAt] = useState(() => Date.now());
    const [height, setHeight] = useState(0);
    /** この欄で取り消したもの。後のものから元に戻せる。 */
    const [removed, setRemoved] = useState<Removed[]>([]);
    const [said, setSaid] = useState("");
    const phone = layout.kind === "phone";
    const locked = !writable || edits.busy;

    async function load() {
        const file = await pickWithInput(".db");
        if (file) await edits.importFile(file);
    }
    async function undo(work: Promise<Removed | null>) {
        const undone = await work;
        if (!undone) return;
        setRemoved((all) => [...all, undone]);
        setSaid(undone.message);
    }
    async function restore() {
        const last = removed[removed.length - 1];
        if (await edits.restore(last)) setRemoved(removed.slice(0, -1));
        setSaid("");
    }
    async function clear() {
        const confirmed = await confirmDialog({
            title: t("bookPage.added.confirmClear", { n: moves }),
            actionLabel: t("bookPage.added.undo"),
            cancelLabel: t("bookPage.open.cancel"),
        });
        if (confirmed) await undo(edits.clear());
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
              ? t("bookPage.added.changed", { n: changedPositions })
              : null;
    const restoreButton = removed.length > 0 && (
        <Button
            variant="ghost"
            className="shrink-0 px-2 font-normal"
            disabled={locked}
            onClick={() => void restore()}
        >
            {t("bookPage.added.restore")}
        </Button>
    );
    const { usedValue } = usedMoves(groups);
    const saveButton = (
        <Button variant="outline" className="px-3" onClick={() => void save()}>
            {t("bookPage.export.saveAdded")}
        </Button>
    );

    return (
        <Panel
            title={
                <>
                    {moves > 0
                        ? t("bookPage.added.title", { n: moves })
                        : t("bookPage.viewer.added")}
                    {!phone && summary && (
                        <span className="ml-2 font-sans text-xs font-normal text-wafuu-sumi-light">
                            {` ${summary}`}
                        </span>
                    )}
                </>
            }
            actions={
                <>
                    {!phone && restoreButton}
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
                                onSelect: () => void save(),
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
                    <p role="status" className="sr-only">
                        {said}
                    </p>
                    {/* 数え直している間も空けておき、続けて取り消すときに行を動かさない。 */}
                    {phone && (moves > 0 || restoreButton) && (
                        <div className="flex h-10 shrink-0 items-center justify-between border-b border-border px-2">
                            <span className="text-xs text-wafuu-sumi-light">{summary}</span>
                            {restoreButton}
                        </div>
                    )}
                    {!writable && <Note>{t("bookPage.analyze.readOnly")}</Note>}
                    {losesAdditions(additions) ? (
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
                    {/* 盤の列にも同じボタンがある。スマホではこの欄が隠している。 */}
                    {phone && (
                        <Button variant="outline" onClick={analysis.start}>
                            {t("bookPage.viewer.analyze")}
                        </Button>
                    )}
                </div>
            ) : (
                <div
                    className="min-h-0 flex-1"
                    ref={(element) => {
                        if (!element) return;
                        const observer = new ResizeObserver(() =>
                            setHeight(element.clientHeight / unitPx()),
                        );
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
                                    usedValue={usedValue}
                                    locked={locked}
                                    onOpen={open}
                                    onUndo={(id) => void undo(edits.remove(id))}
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
