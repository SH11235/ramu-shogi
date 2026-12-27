import { t } from "@shogi/i18n";
import { BookEvalGraph } from "@shogi/ui/components/book/BookEvalGraph";
import { BookNavigation } from "@shogi/ui/components/book/BookNavigation";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { rem } from "../layout";
import type { LineOrigin } from "../view";
import { BookBoard } from "./BookBoard";
import { type BoardMarks, type BoardOverride, useBookViewer } from "./context";
import {
    bookPlies,
    editsBoard,
    gameLine,
    lastBookPly,
    moveNameAt,
    signed,
    valueAt,
} from "./values";

/** 盤の塊の幅がこれより狭いと、手送りを 2 段にする。 */
const ONE_ROW_WIDTH = 500;

/** 手順の始まりの局面。手の代わりに、どんな局面かを書く。 */
function startName(from: LineOrigin) {
    if (from === "similar") return t("bookPage.line.similar");
    if (from === "image") return t("bookPage.viewer.pictured");
    if (from === "placed") return t("bookPage.viewer.placed");
    if (from === "pasted") return t("bookPage.viewer.pasted");
    return t("bookPage.viewer.start");
}

interface BoardColumnProps {
    analysis: AnalysisSwitch;
    marks: BoardMarks | null;
    override: BoardOverride | null;
    preview: string | null;
}

/** 盤の塊・手送り・評価値の線。欄を切り替えても作り直さない。 */
export function BoardColumn({ analysis, marks, override, preview }: BoardColumnProps) {
    const viewer = useBookViewer();
    const { layout, view, line, current, loading, settled, actions } = viewer;
    const { kind, cell, boardWidth, graphHeight } = layout;
    const phone = kind === "phone";
    const first = line[0].ply;
    const index = current.ply - first;
    // スマホで盤を差し替える欄は、手送りと評価値の線の所も使う。
    const boardOnly = phone && editsBoard(viewer);
    const values = line.map((_, i) => valueAt(line, i));
    const value = values[index];
    const known = current.known !== false;
    const move = moveNameAt(line, index, useMoveDisplayNotation());
    const ply = t("bookPage.viewer.ply", { n: current.ply });
    const start = startName(view.from);
    const score =
        value === null
            ? t(known ? "bookPage.moves.noValue" : "bookPage.viewer.outside")
            : t("bookPage.moves.value", { value: signed(value) });
    const game = gameLine(view, line);
    const bookUntil = game && lastBookPly(game);
    // 定跡に無い局面では検討が次の一手になる。欄に別の主ボタンがある間は目立たせない。
    const analysisFirst =
        current.known === false &&
        !analysis.reading &&
        !analysis.failed &&
        (view.panel === "moves" || (view.panel === "analyze" && marks === null));
    return (
        <div className="shrink-0" style={{ width: rem(boardWidth) }}>
            <p role="status" className="sr-only">
                {`${ply} ${move || start}`}
            </p>
            {override?.slot ? (
                <div ref={override.slot} style={{ height: rem(9 * cell + 20) }} />
            ) : (
                <BookBoard
                    cell={cell}
                    flipped={view.flipped}
                    position={current.position}
                    sfen={current.sfen}
                    lastMove={current.move}
                    moves={loading ? [] : current.moves}
                    marks={marks}
                    preview={preview}
                    override={override}
                    onMove={actions.choose}
                />
            )}
            <div
                hidden={boardOnly}
                inert={override !== null}
                className={override ? "invisible" : undefined}
            >
                <div className={phone ? undefined : "pt-1.5 pb-2"}>
                    <BookNavigation
                        ply={current.ply}
                        startPly={first}
                        total={line[line.length - 1].ply}
                        move={move || start}
                        value={value}
                        known={known}
                        analyzing={analysis.reading}
                        analysisFirst={analysisFirst}
                        compact={phone || boardWidth < ONE_ROW_WIDTH}
                        onPlySelect={actions.goTo}
                        onFlip={actions.flip}
                        onAnalysis={analysis.toggle}
                        labels={{
                            first: t("bookPage.viewer.first"),
                            prev: t("bookPage.viewer.prev"),
                            next: t("bookPage.viewer.next"),
                            last: t("bookPage.viewer.last"),
                            ply: (n) => t("bookPage.viewer.ply", { n }),
                            outside: t("bookPage.viewer.outside"),
                            noValue: t("bookPage.moves.noValue"),
                            analyze: t("bookPage.viewer.analyze"),
                            analyzeShort: t("bookPage.viewer.analyzeShort"),
                            stop: t("bookPage.viewer.stop"),
                        }}
                    />
                </div>
                <BookEvalGraph
                    values={values}
                    currentPly={current.ply}
                    currentText={`${ply}, ${score}`}
                    startPly={first}
                    bookPlies={game ? bookPlies(game) : undefined}
                    bookLabel={
                        bookUntil && !phone
                            ? t("bookPage.viewer.bookUntil", { n: bookUntil })
                            : undefined
                    }
                    width={boardWidth}
                    height={graphHeight}
                    compact={phone}
                    emptyLabel={settled ? t("bookPage.viewer.noGraph") : ""}
                    onPlySelect={actions.goTo}
                />
            </div>
        </div>
    );
}
