import { t } from "@shogi/i18n";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { StudyNavBar } from "@shogi/ui/components/study-workspace/StudyNavBar";
import { TooltipProvider } from "@shogi/ui/components/tooltip";
import { rem } from "../layout";
import { BookBoard } from "./BookBoard";
import { type BoardMarks, type BoardOverride, useBookViewer } from "./context";
import { PLIES_AT_ONCE } from "./useBookKeys";
import { moveNameAt, startName } from "./values";

interface BoardColumnProps {
    /** 太い矢印を引く、最善の手。 */
    best: string | null;
    marks: BoardMarks | null;
    override: BoardOverride | null;
    preview: string | null;
}

/** 盤の塊と手送り。欄を切り替えても作り直さない。 */
export function BoardColumn({ best, marks, override, preview }: BoardColumnProps) {
    const { layout, view, line, current, image, actions } = useBookViewer();
    const { kind, cell, boardWidth } = layout;
    const phone = kind === "phone";
    const first = line[0].ply;
    const last = line[line.length - 1].ply;
    // スマホの画像の確認は、手送りの所も使う。画像は履歴に残らないので、戻る・進むで欄だけが開くことがある。
    const boardOnly = phone && view.panel === "image" && image !== null;
    const move = moveNameAt(line, current.ply - first, useMoveDisplayNotation());
    return (
        <div className="shrink-0" style={{ width: rem(boardWidth) }}>
            <p role="status" className="sr-only">
                {`${t("bookPage.viewer.ply", { n: current.ply })} ${move || startName(view.from)}`}
            </p>
            <BookBoard
                cell={cell}
                flipped={view.flipped}
                position={current.position}
                sfen={current.sfen}
                lastMove={current.move}
                best={best}
                marks={marks}
                preview={preview}
                override={override}
                onMove={actions.choose}
            />
            <div
                hidden={boardOnly}
                inert={override !== null}
                className={override ? "opacity-30" : undefined}
            >
                <div
                    className={
                        phone
                            ? // 40px のボタンを保ったまま、幅 345px まで入れる。
                              "flex justify-center px-1 py-1 max-[374px]:[&>nav]:gap-1"
                            : "flex justify-center pt-3"
                    }
                >
                    <TooltipProvider>
                        <StudyNavBar
                            start={first}
                            index={current.ply}
                            total={last}
                            onToStart={() => actions.goTo(first)}
                            onBackTen={() => actions.goTo(current.ply - PLIES_AT_ONCE)}
                            onBack={() => actions.goTo(current.ply - 1)}
                            onForward={() => actions.goTo(current.ply + 1)}
                            onForwardTen={() => actions.goTo(current.ply + PLIES_AT_ONCE)}
                            onToEnd={() => actions.goTo(last)}
                        />
                    </TooltipProvider>
                </div>
            </div>
        </div>
    );
}
