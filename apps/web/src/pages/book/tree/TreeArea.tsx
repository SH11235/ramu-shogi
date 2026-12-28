import { isSlim } from "@shogi/ui/components/book/BookCandidate";
import { AnalysisStatus } from "../analyze/AnalysisStatus";
import { BestRead } from "../analyze/BestRead";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { rem, TREE_BAR, treeColumns } from "../layout";
import { CandidateBody } from "../moves/CandidatePanel";
import type { MoveTable } from "../moves/useMoveTable";
import { useSimilarAsk } from "../similar/ask";
import { SimilarPanel } from "../similar/SimilarPanel";
import { useBookViewer } from "../viewer/context";
import { NextHead } from "./NextHead";
import { PastMoves } from "./PastMoves";
import type { TreeView } from "./useTreeView";

const STATUS_HEIGHT = 32;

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
    const { table, analysis, ready } = candidates;
    const { next, ...past } = treeColumns(layout);
    // スマホの列には、深さと最善の手を置く幅が無い。
    const slim = isSlim(next);
    const status = slim && table.reads ? STATUS_HEIGHT : 0;
    const room = height - status;
    const bar = layout.kind === "phone" ? 0 : TREE_BAR;
    return (
        <div className="flex flex-col" style={{ height: rem(height) }}>
            {status > 0 && (
                <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-border px-2 text-xs whitespace-nowrap text-wafuu-sumi-light">
                    <span className="min-w-0">
                        <BestRead table={table} />
                    </span>
                    <AnalysisStatus table={table} analysis={analysis} ready={ready} />
                </div>
            )}
            <div className="flex min-h-0 flex-1">
                <PastMoves {...past} height={room} restOf={tree.restOf} />
                <div className="min-w-0" style={{ width: rem(next) }}>
                    {bar > 0 && <NextHead at={table.at} height={bar} />}
                    {similar ? (
                        <div className="px-2 md:px-3" style={{ height: rem(room - bar) }}>
                            <SimilarPanel at={table.at} height={room - bar} tree slim={slim} />
                        </div>
                    ) : (
                        <CandidateBody
                            {...candidates}
                            width={next}
                            height={room - bar}
                            fills
                            slim={slim}
                        />
                    )}
                </div>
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
