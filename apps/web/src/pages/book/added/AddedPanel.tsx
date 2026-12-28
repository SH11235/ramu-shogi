import type { AddedStep, BookLine } from "@shogi/book-client";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { Button } from "@shogi/ui/primitives/button";
import { type ReactNode, useState } from "react";
import { confirmDialog } from "../../../components/AppDialogs";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { ExportBar } from "../export/ExportBar";
import type { BookExport } from "../export/useBookExport";
import { CARD_BORDER, rem, unitPx } from "../layout";
import { rowsHeight, type VirtualRow, VirtualRows } from "../moves/VirtualRows";
import { pickWithInput } from "../open/pickFile";
import { openingAlong, SAMPLE_ID, SAMPLE_OPENINGS } from "../sample";
import { lineEnd } from "../view";
import { useBookViewer } from "../viewer/context";
import { Panel } from "../viewer/Panel";
import { AddedMenu } from "./AddedMenu";
import {
    FILE_HEIGHT,
    FileRow,
    HEADING_HEIGHT,
    KindHeading,
    MovesRow,
    movesHeight,
    RemovedRow,
} from "./AddedRow";
import {
    type AddedEntry,
    type AddedMove,
    addedEntries,
    countAdditions,
    needsBackup,
} from "./entries";
import { additionsTitle, moveName, placeName } from "./names";
import { useAdditionEdits } from "./useAdditionEdits";
import { useOtherChanges } from "./useOtherChanges";
import { useSaveAdded } from "./useSaveAdded";

type MovesEntry = Extract<AddedEntry, { kind: "moves" }>;

/** 下の操作が長いときにも残す、一覧の高さ。 */
const MIN_LIST_HEIGHT = 140;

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
    const others = useOtherChanges(book, additions);
    const [openedAt] = useState(() => Date.now());
    const [height, setHeight] = useState(0);
    const [said, setSaid] = useState("");
    const phone = layout.kind === "phone";
    const width = layout.movesWidth - (phone ? 0 : CARD_BORDER);
    const nameOf = (move: AddedMove) => moveName(move, notation);
    const counts = countAdditions(groups);
    const locked = !writable || edits.busy;

    async function load() {
        const file = await pickWithInput(".db");
        if (file) await edits.importFile(file);
    }
    async function undo(work: Promise<{ message: string } | null>) {
        setSaid((await work)?.message ?? "");
    }
    async function clear() {
        const confirmed = await confirmDialog({
            title: t("bookPage.added.confirmClear", { n: moves }),
            actionLabel: t("bookPage.added.undo", { n: moves }),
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
    const before = line[line.indexOf(current) - 1];

    /** ファイルの中の手は、手数しか分からなければ、手の行に書く手数だけにする。 */
    const hasTitle = ({ undo, paths: [[first]] }: MovesEntry) =>
        undo !== null || first.line !== null || first.status?.connected === false;
    const movesRow = (paths: AddedMove[][], title: string | null, onUndo?: () => void) => (
        <MovesRow
            title={title}
            paths={paths}
            width={width}
            pending={values === "pending"}
            skipped={values === "skipped"}
            nameOf={nameOf}
            isCurrent={({ step }) => before?.sfen === step.sfen && current.move === step.usi}
            locked={locked}
            onOpen={({ step, line: from }) => open(step, from)}
            onUndo={onUndo}
        />
    );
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
        const undoOf = (ids: readonly string[]) => () =>
            void undo(edits.remove(ids).then((removed) => removed && { message: removed.said }));
        if (entry.kind === "file") {
            return <FileRow count={entry.count} locked={locked} onUndo={undoOf(entry.undo)} />;
        }
        const [first] = entry.paths[0];
        return movesRow(
            entry.paths,
            hasTitle(entry) ? placeName(first, openingOf(first.line), notation) : null,
            entry.undo === null ? undefined : undoOf(entry.undo),
        );
    };
    const rowOf = (entry: AddedEntry): VirtualRow => ({
        key: entry.key,
        height:
            entry.kind === "moves"
                ? movesHeight(entry.paths, nameOf, width, hasTitle(entry))
                : FILE_HEIGHT,
        node: () => nodeOf(entry),
    });
    const isRevised = (entry: AddedEntry) => entry.kind === "moves" && entry.revised;
    const own = entries.filter(({ inFile }) => !inFile);
    const kinds = [own.filter((entry) => !isRevised(entry)), own.filter(isRevised)] as const;
    const [added, revised] = kinds.map((kind) =>
        kind.reduce(
            (sum, entry) => sum + (entry.kind === "moves" ? entry.paths.flat().length : 0),
            0,
        ),
    );
    /** 同じ手がほかの手順にもあれば、どの局面の手かも書く。 */
    const titleOfOther = (move: AddedMove) =>
        others.some((other) => other !== move && nameOf(other) === nameOf(move))
            ? placeName(move, openingOf(move.line), notation)
            : null;
    const heading = (key: string, text: string): VirtualRow => ({
        key,
        height: HEADING_HEIGHT,
        node: () => <KindHeading>{text}</KindHeading>,
    });
    const splits = added > 0 && revised > 0;
    const rows = [
        ...(splits ? [heading("added", t("bookPage.added.title", { n: added }))] : []),
        ...kinds[0].map(rowOf),
        ...(splits ? [heading("revised", t("bookPage.added.revised", { n: revised }))] : []),
        ...kinds[1].map(rowOf),
        ...(others.length > 0
            ? [heading("others", t("bookPage.added.others", { n: others.length }))]
            : []),
        ...others.map((move): VirtualRow => {
            const title = titleOfOther(move);
            return {
                key: `others ${move.step.sfen} ${move.step.usi}`,
                height: movesHeight([[move]], nameOf, width, title !== null),
                node: () => movesRow([[move]], title),
            };
        }),
        ...entries.filter(({ inFile }) => inFile).map(rowOf),
    ];
    const whole = rowsHeight(rows);
    // 測った高さは整数の px なので、全部入っていても少し小さいことがある。
    const isCut = height < whole - 1;

    const saveButton = (
        <Button variant="outline" className="px-3" onClick={() => void save()}>
            {t("bookPage.export.saveAdded")}
        </Button>
    );

    return (
        <Panel
            title={
                counts.added > 0 && counts.revised > 0
                    ? t("bookPage.added.both")
                    : additionsTitle(counts)
            }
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
            onClose={actions.closePanel}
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
                        height={isCut ? height : whole}
                        top={0}
                        anchor=""
                        contain={layout.pageHeight === layout.h}
                        className={cn(isCut && "border-b border-border")}
                    />
                </div>
            )}
            {moves === 0 && (
                <div className="flex shrink-0 flex-col items-start gap-3 px-2 py-3 md:px-3">
                    <p className="[word-break:auto-phrase]">{t("bookPage.added.empty")}</p>
                    <div className="flex flex-wrap gap-2">
                        {/* 検討の上に重ねた欄なら、閉じれば検討に戻る。 */}
                        {!analysis.open && (
                            <Button onClick={analysis.start}>{t("bookPage.viewer.analyze")}</Button>
                        )}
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
