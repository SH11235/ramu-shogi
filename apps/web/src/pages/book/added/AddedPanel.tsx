import type { AddedStep, BookLine } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { Button } from "@shogi/ui/primitives/button";
import { type ReactNode, useState } from "react";
import { confirmDialog } from "../../../components/AppDialogs";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { ExportBar } from "../export/ExportBar";
import type { BookExport } from "../export/useBookExport";
import { BOOK_GAP, rem, unitPx } from "../layout";
import { rowsHeight, type VirtualRow, VirtualRows } from "../moves/VirtualRows";
import { pickWithInput } from "../open/pickFile";
import { openingAlong, SAMPLE_ID, SAMPLE_OPENINGS } from "../sample";
import { lineEnd } from "../view";
import { useBookViewer } from "../viewer/context";
import { Panel } from "../viewer/Panel";
import { AddedMenu } from "./AddedMenu";
import { FILE_HEIGHT, FileRow, MoveRow, RemovedRow, ROW_HEIGHT } from "./AddedRow";
import { type AddedEntry, addedEntries, needsBackup } from "./entries";
import { afterName, placeName, stepName } from "./names";
import type { Removal } from "./removals";
import { useAdditionEdits } from "./useAdditionEdits";
import { useSaveAdded } from "./useSaveAdded";

/** 下の操作が長いときにも残す、一覧の高さ。 */
const MIN_LIST_HEIGHT = 2.5 * ROW_HEIGHT;
/** 場所・種類・手・値・ボタンが 1 行に入る、欄の幅。 */
const ONE_LINE_WIDTH = 616;

function Note({ alert, children }: { alert?: boolean; children: ReactNode }) {
    return (
        <div
            role={alert ? "alert" : undefined}
            className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border px-2 py-1 md:px-3"
        >
            {children}
        </div>
    );
}

/** 番号だけでは区別できない、別の局面の手がある所。 */
function sharedPlaces(entries: readonly AddedEntry[], nameOf: (entry: MoveEntry) => string) {
    const positions = new Map<string, string>();
    const shared = new Set<string>();
    for (const entry of entries) {
        if (entry.kind !== "move") continue;
        const name = nameOf(entry);
        const { sfen } = entry.move.step;
        if ((positions.get(name) ?? sfen) !== sfen) shared.add(name);
        positions.set(name, sfen);
    }
    return shared;
}

type MoveEntry = Extract<AddedEntry, { kind: "move" }>;

interface AddedPanelProps {
    analysis: AnalysisSwitch;
    exporting: BookExport;
}

/** 足した手の一覧と、それを入れた新しい定跡の書き出し。 */
export function AddedPanel({ analysis, exporting }: AddedPanelProps) {
    const { book, state, view, layout, line, current, actions } = useBookViewer();
    const { additions, writable } = state;
    const { groups, moves, values } = additions;
    const notation = useMoveDisplayNotation();
    const edits = useAdditionEdits();
    const save = useSaveAdded();
    const [openedAt] = useState(() => Date.now());
    const [height, setHeight] = useState(0);
    const [said, setSaid] = useState("");
    const phone = layout.kind === "phone";
    const width =
        phone || layout.kind === "middle"
            ? layout.movesWidth
            : layout.movesWidth + BOOK_GAP + layout.lineWidth;
    const stacked = width < ONE_LINE_WIDTH;
    const locked = !writable || edits.busy;

    async function load() {
        const file = await pickWithInput(".db");
        if (file) await edits.importFile(file);
    }
    async function undo(work: Promise<Removal | null>) {
        setSaid((await work)?.message ?? "");
    }
    async function clear() {
        const confirmed = await confirmDialog({
            title: t("bookPage.added.confirmClear", { n: moves }),
            actionLabel: t("bookPage.added.undo"),
            cancelLabel: t("bookPage.open.cancel"),
        });
        if (confirmed) await undo(edits.clear());
    }
    /** その手を指した局面へ移る。いまの手順の中なら、手順は替えない。 */
    function open({ sfen, ply, usi }: AddedStep, from: BookLine | null) {
        const base = from ?? { start: sfen, startPly: ply, moves: [] };
        const target = { ...base, moves: [...base.moves, usi] };
        const onLine =
            view.line.start === target.start &&
            view.line.startPly === target.startPly &&
            lineEnd(target) <= lineEnd(view.line) &&
            target.moves.every((move, i) => move === view.line.moves[i]);
        if (onLine) actions.goTo(ply + 1);
        else actions.open(target, "book", { ply: ply + 1 });
        if (phone) actions.setPanel("moves");
    }

    const openingOf = (from: BookLine | null) =>
        book.id === SAMPLE_ID && from ? openingAlong(from) : undefined;
    const entries = addedEntries(groups, edits.removals, (from) => {
        const opening = openingOf(from);
        return opening ? SAMPLE_OPENINGS.indexOf(opening) : SAMPLE_OPENINGS.length;
    });
    const nameOf = ({ move, line: from }: MoveEntry) => placeName(move.step, openingOf(from));
    const shared = sharedPlaces(entries, nameOf);
    const before = line[line.indexOf(current) - 1];

    const nodeOf = (entry: AddedEntry) => {
        if (entry.kind === "removed") {
            return (
                <RemovedRow
                    message={entry.removal.message}
                    locked={locked}
                    onRestore={() => {
                        setSaid("");
                        void edits.restore(entry.removal);
                    }}
                />
            );
        }
        const onUndo = () => void undo(edits.remove(entry.group.id));
        if (entry.kind === "file") {
            const { count } = entry;
            return <FileRow count={count} undo={entry.undo} locked={locked} onUndo={onUndo} />;
        }
        const { step, status } = entry.move;
        const place = nameOf(entry);
        return (
            <MoveRow
                place={place}
                after={shared.has(place) ? afterName(entry.line, notation) : null}
                move={stepName(step, notation)}
                shown={status ?? (values === "pending" ? "pending" : "unchecked")}
                skipped={values === "skipped"}
                current={before?.sfen === step.sfen && current.move === step.usi}
                undo={entry.undo}
                locked={locked}
                stacked={stacked}
                onOpen={() => open(step, entry.line)}
                onUndo={onUndo}
            />
        );
    };
    const rows: VirtualRow[] = entries.map((entry) => ({
        key: entry.key,
        height: entry.kind === "file" ? FILE_HEIGHT : ROW_HEIGHT,
        node: () => nodeOf(entry),
    }));
    const whole = rowsHeight(rows);

    const saveButton = (
        <Button variant="outline" className="px-3" onClick={() => void save()}>
            {t("bookPage.export.saveAdded")}
        </Button>
    );

    return (
        <Panel
            title={moves > 0 ? t("bookPage.added.title", { n: moves }) : t("bookPage.viewer.added")}
            actions={
                moves > 0 && (
                    <AddedMenu
                        items={[
                            {
                                label: t("bookPage.export.saveAdded"),
                                disabled: !writable,
                                onSelect: () => void save(),
                            },
                            {
                                label: t("bookPage.added.import"),
                                disabled: locked,
                                onSelect: () => void load(),
                            },
                            {
                                label: t("bookPage.added.clear"),
                                disabled: locked,
                                onSelect: () => void clear(),
                            },
                        ]}
                    />
                )
            }
            onClose={() => actions.setPanel("moves")}
            scroll={false}
            fixed={
                <>
                    <p role="status" className="sr-only">
                        {said}
                    </p>
                    {!writable && <Note>{t("bookPage.analyze.readOnly")}</Note>}
                    {additions.unkept ? (
                        <Note alert>
                            <span className="text-destructive">
                                {t("bookPage.added.notStored")}
                            </span>
                            {moves > 0 && saveButton}
                        </Note>
                    ) : (
                        needsBackup(additions, openedAt) && (
                            <Note>
                                <span>{t("bookPage.added.backup")}</span>
                                {saveButton}
                            </Note>
                        )
                    )}
                </>
            }
        >
            {rows.length > 0 && (
                <div
                    style={{
                        flex: `0 1000 ${rem(whole)}`,
                        minHeight: rem(Math.min(whole, MIN_LIST_HEIGHT)),
                    }}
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
                        rows={rows}
                        height={height}
                        top={0}
                        anchor=""
                        contain={layout.pageHeight === layout.h}
                    />
                </div>
            )}
            {moves === 0 && (
                <div className="flex shrink-0 flex-col items-start gap-3 px-2 py-3 md:px-3">
                    <p>{t("bookPage.added.empty")}</p>
                    <div className="flex flex-wrap gap-2">
                        <Button onClick={analysis.start}>{t("bookPage.viewer.analyze")}</Button>
                        <Button variant="outline" disabled={locked} onClick={() => void load()}>
                            {t("bookPage.added.import")}
                        </Button>
                    </div>
                </div>
            )}
            <ExportBar exporting={exporting} />
        </Panel>
    );
}
