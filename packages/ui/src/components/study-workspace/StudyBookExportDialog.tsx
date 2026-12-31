import type { createStudyBookExport } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { formatNumber, t } from "@shogi/i18n";
import { Fragment, useId, useState } from "react";
import { Button } from "../button";
import {
    Dialog,
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "../dialog";
import { NativeSelect } from "../native-select";
import { Switch } from "../switch";

export interface StudyBookExportDialogProps {
    book: ReturnType<typeof createStudyBookExport>;
    open: boolean;
    setOpen: (open: boolean) => void;
    setExclude: (value: boolean) => void;
    setMin: (value: number) => void;
    mark: (id: string, kind: "human_ok" | "tree_requests", value: boolean) => void;
    position: (id: string) => { label: string; ply: number; turn: string };
    visit: (id: string, read: boolean) => void;
    /** 全体の解析の途中か。1 局面の読みを始められないので、「読み足す」を止める。 */
    readMoreLocked: boolean;
    /** 悪手の解き直しの問題の局面。読むと答えが見えるので、解き直しを終えるまで「読み足す」を止める。 */
    retryQuestionId: string | null;
    save: () => void;
}

export function StudyBookExportDialog({
    book,
    open,
    setOpen,
    setExclude,
    setMin,
    mark,
    position,
    visit,
    readMoreLocked,
    retryQuestionId,
    save,
}: StudyBookExportDialogProps) {
    const lockedNoticeId = useId();
    const retryNoticeId = useId();
    const [initialTreeRequests] = useState(book.tree_requests);
    const included = new Set(book.nodes.map(({ id }) => id));
    const treeRows = [...new Set([...initialTreeRequests, ...book.tree_requests])].filter((id) =>
        included.has(id),
    );
    const best = new Map<string, (typeof book.readings)[number]["result"]>();
    for (const reading of book.readings) {
        if (reading.condition.stop === "nodes" && reading.result.completion === "aborted") continue;
        if (!reading.result.bestmove && reading.result.multipv.length === 0) continue;
        const previous = best.get(reading.node);
        if (!previous || previous.nodes < reading.result.nodes)
            best.set(reading.node, reading.result);
    }
    const rows = book.nodes
        .map(({ id }) => ({ id, ...position(id), result: best.get(id) }))
        .filter(({ result }) => result !== undefined && result.nodes < book.options.min_nodes)
        .sort((a, b) => a.ply - b.ply);
    const missing = rows.filter((row) => !book.human_ok.includes(row.id)).length;
    const readMoreNoticeId = (id: string): string | undefined =>
        readMoreLocked ? lockedNoticeId : id === retryQuestionId ? retryNoticeId : undefined;
    const table =
        "w-full text-left text-xs sm:text-sm [&_td]:px-0.5 [&_td]:py-1 [&_th]:px-0.5 [&_th]:font-medium";
    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent className="max-h-[90dvh] gap-3 p-3 sm:max-w-3xl sm:gap-4 sm:p-6">
                <DialogHeader>
                    <DialogTitle>{t("study.bookExport.title")}</DialogTitle>
                    {/* スマートフォンでは詰めて、下の局面の一覧の 1 行目まで見せる。 */}
                    <DialogDescription className="max-sm:text-left max-sm:text-xs">
                        {t("study.bookExport.description")}
                    </DialogDescription>
                </DialogHeader>
                <DialogBody
                    // 横に倒したスマートフォンでは、設定を左、局面の一覧を右に並べて、一覧を開いた直後から見せる。
                    className="flex flex-col gap-2 sm:gap-4 landscape-phone:grid landscape-phone:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] landscape-phone:items-start"
                >
                    <div className="flex flex-col gap-2 sm:gap-4 landscape-phone:gap-2">
                        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm sm:grid-cols-2 sm:gap-2 landscape-phone:grid-cols-[auto_minmax(0,1fr)]">
                            <dt>{t("study.bookExport.sourceSliceLabel")}</dt>
                            <dd>
                                {book.book_slice_sha256?.slice(0, 8) ??
                                    t("study.bookExport.noSourceLabel")}
                            </dd>
                            <dt>{t("study.bookExport.movesLabel")}</dt>
                            <dd>
                                {t("study.bookExport.movesCount", {
                                    count: book.nodes.length - 1,
                                    added: book.nodes.filter(
                                        (node) => node.parent !== null && node.imported !== "book",
                                    ).length,
                                })}
                            </dd>
                            <dt>{t("study.bookExport.readingsLabel")}</dt>
                            <dd>
                                {t("study.bookExport.readingsCount", {
                                    count: book.readings.length,
                                    positions: new Set(book.readings.map((reading) => reading.node))
                                        .size,
                                })}
                            </dd>
                        </dl>
                        <div className="flex items-center justify-between gap-2">
                            <label htmlFor="study-book-pass">
                                {t("study.bookExport.excludePassLabel")}
                            </label>
                            <Switch
                                id="study-book-pass"
                                checked={book.options.exclude_pass_lines}
                                onCheckedChange={setExclude}
                            />
                        </div>
                        <p className="text-xs text-wafuu-sumi-light">
                            {t("study.bookExport.excludePassDescription")}
                        </p>
                        <label className="flex items-center justify-between gap-2">
                            {t("study.bookExport.minimumNodesLabel")}
                            <NativeSelect
                                wrapperClassName="shrink-0 sm:shrink"
                                value={book.options.min_nodes}
                                onChange={(e) => setMin(Number(e.target.value))}
                            >
                                <option value={10000000}>
                                    {t("study.bookExport.tenMillionOptionLabel")}
                                </option>
                                <option value={100000000}>
                                    {t("study.bookExport.hundredMillionOptionLabel")}
                                </option>
                                <option value={1000000000}>
                                    {t("study.bookExport.billionOptionLabel")}
                                </option>
                            </NativeSelect>
                        </label>
                    </div>
                    <div className="flex min-w-0 flex-col gap-2 sm:gap-4">
                        <section className="flex flex-col gap-2">
                            <h3 className="font-medium">
                                {t("study.bookExport.belowThresholdHeading", {
                                    count: rows.length,
                                    approved: rows.length - missing,
                                })}
                            </h3>
                            {/* 解析が終わって文が替わっても下の行が動かないよう、重ねて高さを保つ。 */}
                            <div className="grid text-xs [&>p]:col-start-1 [&>p]:row-start-1">
                                <p
                                    className={cn(
                                        "text-wafuu-sumi-light",
                                        readMoreLocked && "invisible",
                                    )}
                                >
                                    {t("study.bookExport.sortDescription")}
                                </p>
                                <p
                                    id={lockedNoticeId}
                                    className={cn(
                                        "text-status-warning",
                                        !readMoreLocked && "invisible",
                                    )}
                                >
                                    {t("study.bookExport.readMoreLockedNotice")}
                                </p>
                            </div>
                            <div className="overflow-x-auto">
                                <table className={table}>
                                    <thead>
                                        <tr>
                                            {[
                                                t("study.bookExport.positionColumn"),
                                                t("study.bookExport.nodesColumn"),
                                                t("study.bookExport.timeColumn"),
                                                t("study.bookExport.decisionColumn"),
                                                t("study.bookExport.readMoreColumn"),
                                            ].map((x) => (
                                                <th key={x}>{x}</th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {rows.map((row) => (
                                            <Fragment key={row.id}>
                                                <tr>
                                                    <td>
                                                        <Button
                                                            variant="ghost"
                                                            size="sm"
                                                            className="h-auto min-h-9 whitespace-normal px-1 text-left text-xs sm:px-2 sm:text-sm"
                                                            onClick={() => visit(row.id, false)}
                                                        >
                                                            {row.label}
                                                        </Button>
                                                    </td>
                                                    <td className="tabular-nums">
                                                        {row.result
                                                            ? formatNumber(row.result.nodes)
                                                            : "—"}
                                                    </td>
                                                    <td>
                                                        {row.result
                                                            ? t(
                                                                  "study.bookExport.elapsedSecondsLabel",
                                                                  {
                                                                      count:
                                                                          Math.round(
                                                                              row.result.time_ms /
                                                                                  100,
                                                                          ) / 10,
                                                                  },
                                                              )
                                                            : "—"}
                                                    </td>
                                                    <td>
                                                        <Button
                                                            variant="outline"
                                                            size="sm"
                                                            className="w-12 px-1 text-xs sm:w-16"
                                                            aria-pressed={book.human_ok.includes(
                                                                row.id,
                                                            )}
                                                            onClick={() =>
                                                                mark(
                                                                    row.id,
                                                                    "human_ok",
                                                                    !book.human_ok.includes(row.id),
                                                                )
                                                            }
                                                        >
                                                            {book.human_ok.includes(row.id)
                                                                ? t(
                                                                      "study.bookExport.approvedToggleLabel",
                                                                  )
                                                                : t(
                                                                      "study.bookExport.approveToggleLabel",
                                                                  )}
                                                        </Button>
                                                    </td>
                                                    <td>
                                                        <Button
                                                            variant="outline"
                                                            size="sm"
                                                            className="px-1 text-xs sm:px-2"
                                                            disabled={
                                                                readMoreNoticeId(row.id) !==
                                                                undefined
                                                            }
                                                            aria-describedby={readMoreNoticeId(
                                                                row.id,
                                                            )}
                                                            onClick={() => visit(row.id, true)}
                                                        >
                                                            {t("study.bookExport.readMoreButton")}
                                                        </Button>
                                                    </td>
                                                </tr>
                                                {row.id === retryQuestionId && (
                                                    <tr>
                                                        <td colSpan={5}>
                                                            {/* 文の長さで列の幅を変えない。 */}
                                                            <p
                                                                id={retryNoticeId}
                                                                className="w-0 min-w-full text-status-warning"
                                                            >
                                                                {t(
                                                                    "study.bookExport.readMoreRetryNotice",
                                                                )}
                                                            </p>
                                                        </td>
                                                    </tr>
                                                )}
                                            </Fragment>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                            <p className="text-xs text-wafuu-sumi-light">
                                {t("study.bookExport.positionActionsDescription")}
                            </p>
                            <p
                                role="status"
                                className={
                                    missing ? "text-xs text-status-warning" : "invisible text-xs"
                                }
                            >
                                {t("study.bookExport.unapprovedNotice", { count: missing })}
                            </p>
                        </section>
                        <section className="flex flex-col gap-2">
                            <h3 className="font-medium">
                                {t("study.bookExport.treeMarksHeading", {
                                    count: book.tree_requests.length,
                                })}
                            </h3>
                            <table className={table}>
                                <thead>
                                    <tr>
                                        <th>{t("study.bookExport.positionColumn")}</th>
                                        <th>{t("study.bookExport.turnColumn")}</th>
                                        <th>{t("study.bookExport.removeMarkColumn")}</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {treeRows.map((id) => (
                                        <tr key={id}>
                                            <td>{position(id).label}</td>
                                            <td>{position(id).turn}</td>
                                            <td>
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    className="w-20"
                                                    onClick={() =>
                                                        mark(
                                                            id,
                                                            "tree_requests",
                                                            !book.tree_requests.includes(id),
                                                        )
                                                    }
                                                >
                                                    {book.tree_requests.includes(id)
                                                        ? t("study.bookExport.removeMarkButton")
                                                        : t("study.bookExport.restoreMarkButton")}
                                                </Button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                            <p className="text-xs text-wafuu-sumi-light">
                                {t("study.bookExport.marksDescription")}
                            </p>
                        </section>
                        <p className="break-all text-xs">
                            {t("study.bookExport.fileNameLabel", {
                                fileName: `${book.study.title}.book-export.json`,
                            })}
                        </p>
                    </div>
                </DialogBody>
                <DialogFooter className="grid grid-cols-2 sm:flex">
                    <Button variant="outline" onClick={() => setOpen(false)}>
                        {t("common.closeButton")}
                    </Button>
                    <Button onClick={save}>{t("study.bookExport.exportButton")}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
