import { cn } from "@shogi/design-system";
import { AnalysisStatus, ReadingWait, STATUS_HEIGHT } from "../analyze/AnalysisStatus";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { rem } from "../layout";
import { UnreadableBook } from "../moves/UnreadableBook";
import type { MoveTable } from "../moves/useMoveTable";
import { useSimilarAsk } from "../similar/ask";
import { SimilarPanel } from "../similar/SimilarPanel";
import { useBookViewer } from "../viewer/context";
import { TreePanel } from "./TreePanel";
import type { TreeView } from "./useTreeView";

/** 木の下に開く欄の、高さの割合。木には、いまの局面の候補手が残る。 */
const BELOW = 0.44;

interface TreeAreaProps {
    table: MoveTable;
    analysis: AnalysisSwitch;
    /** 検討のエンジンの準備ができた。 */
    ready: boolean;
    tree: TreeView;
    height: number;
}

/**
 * 表と棋譜の代わりに出す木。検討の値は木の箱に書く。似た局面は、木を残して横長では下、縦長では右に開く。
 */
export function TreeArea({ table, analysis, ready, tree, height }: TreeAreaProps) {
    const { layout, failure } = useBookViewer();
    const { asked } = useSimilarAsk();
    const tall = layout.kind === "tall";
    const besideHeight = tall ? height : Math.round(height * BELOW);
    const treeHeight =
        (asked && !tall ? height - besideHeight : height) - (table.reads ? STATUS_HEIGHT : 0);
    return (
        <div className={tall ? "flex" : "flex flex-col"} style={{ height: rem(height) }}>
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                {failure && <UnreadableBook />}
                <div className="min-h-0 flex-1">
                    <TreePanel table={table} tree={tree} height={treeHeight} />
                </div>
                {table.reads && (
                    <div className="relative shrink-0 border-t border-border">
                        <AnalysisStatus table={table} analysis={analysis} />
                        {analysis.reading && (
                            <span className="absolute inset-y-0 left-3 flex items-center text-xs text-wafuu-sumi-light">
                                <ReadingWait reading={table.reading !== null} ready={ready} />
                            </span>
                        )}
                    </div>
                )}
            </div>
            {asked && (
                <div
                    className={cn("shrink-0 border-border px-3", tall ? "border-s" : "border-t")}
                    style={{
                        height: rem(besideHeight),
                        width: tall ? rem(layout.lineWidth) : undefined,
                    }}
                >
                    <SimilarPanel at={table.at} />
                </div>
            )}
        </div>
    );
}

/** 木で出すか。スマホの似た局面は、木と並べる所が無い。定跡に無い局面だけなら、枝が 1 つも無い。 */
export function useShowsTree({ shown }: TreeView): boolean {
    const { layout, line, current } = useBookViewer();
    const { asked } = useSimilarAsk();
    const covered = layout.kind === "phone" && asked;
    const empty = line.length === 1 && current.known !== null && current.moves.length === 0;
    return shown === "tree" && !covered && !empty;
}
