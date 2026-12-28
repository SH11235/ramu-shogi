import { isSlim } from "@shogi/ui/components/book/BookCandidate";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { rem, treeColumns } from "../layout";
import { CandidateBody } from "../moves/CandidatePanel";
import type { MoveTable } from "../moves/useMoveTable";
import { useSimilarAsk } from "../similar/ask";
import { SimilarPanel } from "../similar/SimilarPanel";
import { useBookViewer } from "../viewer/context";
import { PastMoves } from "./PastMoves";
import type { TreeView } from "./useTreeView";

interface TreeAreaProps {
    table: MoveTable;
    analysis: AnalysisSwitch;
    /** 検討のエンジンの準備ができた。 */
    ready: boolean;
    tree: TreeView;
    height: number;
    told: boolean;
    /** 候補の代わりに、似た局面を出す。 */
    similar: boolean;
}

/** いままでの手の列と、その右に置く次の候補。右の列は、進んでも戻っても、表と同じ行を同じ所に出す。 */
export function TreeArea({ tree, height, similar, ...candidates }: TreeAreaProps) {
    const { layout } = useBookViewer();
    const { table } = candidates;
    const { next, ...past } = treeColumns(layout);
    const slim = isSlim(next);
    return (
        <div className="flex" style={{ height: rem(height) }}>
            <PastMoves {...past} height={height} restOf={tree.restOf} />
            <div className="min-w-0" style={{ width: rem(next) }}>
                {similar ? (
                    <div className="px-2 md:px-3" style={{ height: rem(height) }}>
                        <SimilarPanel
                            at={table.at}
                            height={height}
                            tree
                            analysis={candidates.analysis}
                            slim={slim}
                            returning={table.landings.returning}
                        />
                    </div>
                ) : (
                    <CandidateBody
                        {...candidates}
                        width={next}
                        height={height}
                        slim={slim}
                        column
                    />
                )}
            </div>
        </div>
    );
}

/** ツリーで出すか。スマホで頼まれた似た局面は、列と並べる所が無い。定跡に無い局面だけなら、並べる手が無い。 */
export function useShowsTree({ shown }: Pick<TreeView, "shown">): boolean {
    const { layout, line, current } = useBookViewer();
    const { asked } = useSimilarAsk();
    const covered = layout.kind === "phone" && asked;
    const empty = line.length === 1 && current.known !== null && current.moves.length === 0;
    return shown === "tree" && !covered && !empty;
}
