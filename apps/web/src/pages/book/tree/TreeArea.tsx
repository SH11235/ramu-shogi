import { cn } from "@shogi/design-system";
import { AnalysisStatus } from "../analyze/AnalysisStatus";
import { BestRead } from "../analyze/BestRead";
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
/** 木の右に開く欄の幅。似た局面の盤の横に、違いが折り返さずに入る。 */
const BESIDE = 380;
const STATUS_HEIGHT = 32;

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
                {table.reads && (
                    <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-border px-3 text-xs whitespace-nowrap text-wafuu-sumi-light">
                        <span className="min-w-0">
                            <BestRead table={table} />
                        </span>
                        <AnalysisStatus table={table} analysis={analysis} ready={ready} />
                    </div>
                )}
                <div className="min-h-0 flex-1">
                    <TreePanel table={table} tree={tree} height={treeHeight} />
                </div>
            </div>
            {asked && (
                <div
                    className={cn("shrink-0 border-border px-3", tall ? "border-s" : "border-t")}
                    style={{
                        height: rem(besideHeight),
                        width: tall ? rem(BESIDE) : undefined,
                    }}
                >
                    <SimilarPanel at={table.at} tree={tall ? "right" : "below"} />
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
