import type { createStudyBookExport } from "@shogi/app-core";
import { useState } from "react";
import { Button } from "../button";
import {
    Dialog,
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
    save,
}: StudyBookExportDialogProps) {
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
    const table =
        "w-full text-left text-xs sm:text-sm [&_td]:px-0.5 [&_td]:py-1 [&_th]:px-0.5 [&_th]:font-medium";
    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent className="flex max-h-[90dvh] flex-col gap-3 overflow-y-auto p-3 sm:max-w-3xl sm:gap-4 sm:p-6">
                <DialogHeader>
                    <DialogTitle>定跡用に書き出す</DialogTitle>
                    <DialogDescription>
                        このファイルは、rshogi の定跡ツール book_mine の master app-import
                        で研究ノートの記録を定跡の元データに取り込むためのものです。
                    </DialogDescription>
                </DialogHeader>
                <dl className="grid grid-cols-2 gap-2 text-sm">
                    <dt>基にした定跡の切り出し</dt>
                    <dd>{book.book_slice_sha256?.slice(0, 8) ?? "なし"}</dd>
                    <dt>書き出す手</dt>
                    <dd>
                        {book.nodes.length - 1} 手 (うち研究ノートで足した手{" "}
                        {
                            book.nodes.filter((n) => n.parent !== null && n.imported !== "book")
                                .length
                        }{" "}
                        手)
                    </dd>
                    <dt>読みの記録</dt>
                    <dd>
                        {book.readings.length} 回・
                        {new Set(book.readings.map((reading) => reading.node)).size} 局面
                    </dd>
                </dl>
                <div className="flex items-center justify-between gap-2">
                    <label htmlFor="study-book-pass">パスを含む線を除く</label>
                    <Switch
                        id="study-book-pass"
                        checked={book.options.exclude_pass_lines}
                        onCheckedChange={setExclude}
                    />
                </div>
                <p className="text-xs text-muted-foreground">
                    パスの手から先の線を書き出しません。パスの手を含めると、book_mine
                    は取り込みを止め、その手を一覧に表示します。
                </p>
                <label className="flex items-center justify-between gap-2">
                    読みの下限 (合計ノード数)
                    <NativeSelect
                        value={book.options.min_nodes}
                        onChange={(e) => setMin(Number(e.target.value))}
                    >
                        <option value={10000000}>1,000 万</option>
                        <option value={100000000}>1 億</option>
                        <option value={1000000000}>10 億</option>
                    </NativeSelect>
                </label>
                <section className="flex flex-col gap-2">
                    <h3 className="font-medium">
                        下限に届かない局面 {rows.length} (通す {rows.length - missing})
                    </h3>
                    <p className="text-xs text-muted-foreground">並びは手数の順</p>
                    <div className="overflow-x-auto">
                        <table className={table}>
                            <thead>
                                <tr>
                                    {[
                                        "局面 (直前の手)",
                                        "合計ノード数",
                                        "時間",
                                        "人の判断",
                                        "読み足す",
                                    ].map((x) => (
                                        <th key={x}>{x}</th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map((row) => (
                                    <tr key={row.id}>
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
                                            {row.result?.nodes.toLocaleString("ja-JP") ?? "—"}
                                        </td>
                                        <td>
                                            {row.result
                                                ? `${(row.result.time_ms / 1000).toLocaleString("ja-JP", { maximumFractionDigits: 1 })} 秒`
                                                : "—"}
                                        </td>
                                        <td>
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                className="w-12 px-1 text-xs sm:w-16"
                                                aria-pressed={book.human_ok.includes(row.id)}
                                                onClick={() =>
                                                    mark(
                                                        row.id,
                                                        "human_ok",
                                                        !book.human_ok.includes(row.id),
                                                    )
                                                }
                                            >
                                                {book.human_ok.includes(row.id) ? "✓ 通す" : "通す"}
                                            </Button>
                                        </td>
                                        <td>
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                className="px-1 text-xs sm:px-2"
                                                onClick={() => visit(row.id, true)}
                                            >
                                                読み足す
                                            </Button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <p className="text-xs text-muted-foreground">
                        局面を押すと盤に移ります。「読み足す」はその局面を一度読み直します。「通す」を付けた局面は、下限に届かなくても取り込めます。
                    </p>
                    <p
                        role="status"
                        className={missing ? "text-xs text-status-warning" : "invisible text-xs"}
                    >
                        「通す」を付けていない {missing} 局面があるため、book_mine
                        は取り込みを止め、その局面を一覧に表示します
                        (除く指定を付ければ、その局面の読みを除いて進められます)。
                    </p>
                </section>
                <section className="flex flex-col gap-2">
                    <h3 className="font-medium">木で読む印 {book.tree_requests.length}</h3>
                    <table className={table}>
                        <thead>
                            <tr>
                                <th>局面 (直前の手)</th>
                                <th>手番</th>
                                <th>印を外す</th>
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
                                                ? "印を外す"
                                                : "印を戻す"}
                                        </Button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    <p className="text-xs text-muted-foreground">
                        印の局面までの手順は、パスを含む線を除く設定に従います
                        (パスを含む印は書き出しません)。
                    </p>
                </section>
                <p className="break-all text-xs">ファイル名: {book.study.title}.book-export.json</p>
                <DialogFooter>
                    <Button variant="outline" onClick={() => setOpen(false)}>
                        閉じる
                    </Button>
                    <Button onClick={save}>書き出す</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
