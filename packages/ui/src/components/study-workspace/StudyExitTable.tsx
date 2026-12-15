import type { Player, StudyScore } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { useId, useLayoutEffect, useState } from "react";
import { focusPanelOnRowRemoval, JumpMore, LIST_PAGE } from "../book-tree-viewer/BookTreeJump";
import { valueClass } from "../book-tree-viewer/bookLabels";
import { Switch } from "../switch";
import {
    type ExitColumn,
    type ExitLive,
    type ExitRow,
    exitColumns,
    exitStatus,
    exitView,
    sortExits,
} from "./studyExits";
import { formatStudyScore, studyScoreSide } from "./studyView";

function Score({ score, live }: { score: StudyScore | null; live?: boolean }) {
    const side = studyScoreSide(score);
    const text = formatStudyScore(score) || "—";
    return (
        <span
            className={cn(
                "block text-right font-mono tabular-nums",
                valueClass(side === "sente" ? 1 : side === "gote" ? -1 : 0),
            )}
        >
            {live && (
                <>
                    <span aria-hidden="true">● </span>
                    <span className="sr-only">{t("study.exitTable.readingLabel")} </span>
                </>
            )}
            {text}
        </span>
    );
}

export function useExitTableState() {
    const [sort, setSort] = useState<ReturnType<typeof sortExits> | null>(null);
    const [mover, setMover] = useState<Player | "both">("both");
    const [excludeUnextended, setExcludeUnextended] = useState(true);
    return {
        excludeUnextended,
        setExcludeUnextended,
        sort,
        setSort,
        mover,
        setMover,
    };
}

interface ExitTableProps {
    state: ReturnType<typeof useExitTableState>;
    live?: ExitLive;
    selected: string;
    onSelect: (id: string) => void;
}

export function StudyExitTable({
    getRows,
    ...props
}: ExitTableProps & { getRows: () => ExitRow[] }) {
    return <SortedExitTable rows={getRows()} {...props} />;
}

// 途中値の更新では状態の文言だけを更新し、出口全体の絞り込みと固定順の復元を省く。
function useExitView(
    rows: ExitRow[],
    sort: ReturnType<typeof sortExits>,
    mover: Player | "both",
    excludeUnextended: boolean,
) {
    "use memo";
    return exitView(rows, sort, mover, excludeUnextended);
}

function SortedExitTable({
    rows,
    state,
    live,
    selected,
    onSelect,
}: ExitTableProps & { rows: ExitRow[] }) {
    const candidateId = useId();
    const { excludeUnextended, setExcludeUnextended } = state;
    const { sort: savedSort, setSort, mover, setMover } = state;
    const sort =
        savedSort ??
        sortExits(rows, rows.some((row) => row.source) ? "source" : "analysis", true, live);
    useLayoutEffect(() => {
        if (!savedSort) setSort(sort);
    }, [savedSort, sort, setSort]);
    const [limit, setLimit] = useState(LIST_PAGE);
    const view = useExitView(rows, sort, mover, excludeUnextended);
    const { visible, empty } = view;
    const { status, changed } = exitStatus(view, sort, live);
    return (
        <>
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-1">
                <label className="flex items-center gap-1">
                    {t("study.exitTable.lastMoverLabel")}
                    <select
                        className="rounded border border-border bg-background p-1"
                        value={mover}
                        onChange={(event) => {
                            setMover(event.target.value as Player | "both");
                            setLimit(LIST_PAGE);
                        }}
                    >
                        <option value="both">{t("study.exitTable.bothMoversOption")}</option>
                        <option value="sente">{t("study.exitTable.senteMoverOption")}</option>
                        <option value="gote">{t("study.exitTable.goteMoverOption")}</option>
                    </select>
                </label>
                {view.hasUnextended && (
                    <label htmlFor={candidateId} className="flex items-center gap-1">
                        <Switch
                            id={candidateId}
                            checked={excludeUnextended}
                            onCheckedChange={(checked) => {
                                setExcludeUnextended(checked);
                                setLimit(LIST_PAGE);
                            }}
                        />
                        {t("study.exitTable.excludeCandidatesLabel")}
                    </label>
                )}
            </div>
            <output className="h-9 shrink-0 overflow-y-auto rounded bg-wafuu-washi px-1 py-0.5 leading-4">
                {status}
            </output>
            <div className="min-h-0 overflow-auto pr-3 [scrollbar-gutter:stable]">
                <table className="w-full table-fixed border-collapse">
                    <thead className="sticky top-0 bg-background">
                        <tr>
                            {(Object.keys(exitColumns) as ExitColumn[]).map((column) => (
                                <th
                                    key={column}
                                    scope="col"
                                    className={column === "ply" ? "w-2/5 text-left" : "text-right"}
                                    aria-sort={
                                        sort.column === column
                                            ? sort.descending
                                                ? "descending"
                                                : "ascending"
                                            : "none"
                                    }
                                >
                                    <button
                                        type="button"
                                        className="rounded px-1 py-1 focus-visible:focus-ring-inset"
                                        onClick={() => {
                                            const descending =
                                                sort.column !== column ||
                                                (changed ? sort.descending : !sort.descending);
                                            setSort(sortExits(rows, column, descending, live));
                                            setLimit(LIST_PAGE);
                                        }}
                                    >
                                        {t(exitColumns[column])}
                                        {sort.column === column && (sort.descending ? " ▼" : " ▲")}
                                    </button>
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {visible.slice(0, limit).map((row) => (
                            <tr
                                key={row.id}
                                onClick={() => onSelect(row.id)}
                                className={cn(
                                    "cursor-pointer border-t border-border hover:bg-wafuu-washi-warm",
                                    row.id === selected && "bg-wafuu-kin",
                                )}
                            >
                                <td>
                                    <button
                                        type="button"
                                        aria-current={row.id === selected ? "true" : undefined}
                                        ref={focusPanelOnRowRemoval}
                                        className="block w-full scroll-mt-8 truncate rounded px-1 py-1.5 text-left tabular-nums focus-visible:focus-ring-inset focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-background"
                                    >
                                        {row.ply} {row.label}
                                    </button>
                                </td>
                                <td>
                                    <Score
                                        score={
                                            live?.nodeId === row.id
                                                ? (live.score ?? row.analysis)
                                                : row.analysis
                                        }
                                        live={live?.nodeId === row.id}
                                    />
                                </td>
                                <td>
                                    <Score score={row.source} />
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
                {visible.length === 0 && <p>{empty}</p>}
            </div>
            <JumpMore
                count={visible.length}
                limit={limit}
                onMore={() => setLimit(limit + LIST_PAGE)}
            />
        </>
    );
}
