import type { Player, StudyScore } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { focusPanelOnRowRemoval, JumpMore, LIST_PAGE } from "../book-tree-viewer/BookTreeJump";
import { valueClass } from "../book-tree-viewer/bookLabels";
import { NativeSelect } from "../native-select";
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
    const scrollRef = useRef<HTMLDivElement>(null);
    const headerRef = useRef<HTMLTableSectionElement>(null);
    const bodyRef = useRef<HTMLTableSectionElement>(null);
    useLayoutEffect(() => {
        const scroll = scrollRef.current;
        const header = headerRef.current;
        const body = bodyRef.current;
        if (!scroll || !header || !body) return;
        // 翻訳や欄の幅で折り返す見出しの下に、逆向きの Tab でも行の輪を残す。
        let previousHeight = 0;
        const measure = () => {
            const { height, bottom } = header.getBoundingClientRect();
            const growth = height - previousHeight;
            const focused =
                previousHeight > 0 && growth > 0 ? body.querySelector(":focus-visible") : null;
            previousHeight = height;
            // scroll-margin は次の移動にしか効かない。今まで見えていた行が見出しに隠れた分だけ戻す。
            if (focused) {
                const overlap = bottom - focused.getBoundingClientRect().top;
                if (overlap > 0 && overlap <= growth) scroll.scrollTop -= Math.ceil(overlap + 2);
            }
            body.style.setProperty("--exit-header-space", `${Math.ceil(height) + 2}px`);
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(header);
        return () => observer.disconnect();
    }, []);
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
                    <NativeSelect
                        className="h-8 py-0 pl-2 pr-9"
                        value={mover}
                        onChange={(event) => {
                            setMover(event.target.value as Player | "both");
                            setLimit(LIST_PAGE);
                        }}
                    >
                        <option value="both">{t("study.exitTable.bothMoversOption")}</option>
                        <option value="sente">{t("study.exitTable.senteMoverOption")}</option>
                        <option value="gote">{t("study.exitTable.goteMoverOption")}</option>
                    </NativeSelect>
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
            <div ref={scrollRef} className="min-h-0 overflow-auto pr-3 [scrollbar-gutter:stable]">
                <table className="w-full table-fixed border-collapse">
                    <thead ref={headerRef} className="sticky top-0 bg-background">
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
                    <tbody ref={bodyRef}>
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
                                        className="block w-full scroll-mt-[var(--exit-header-space)] truncate rounded px-1 py-1.5 text-left tabular-nums focus-visible:focus-ring-inset focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-background"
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
