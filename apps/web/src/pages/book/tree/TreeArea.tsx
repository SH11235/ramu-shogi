import { cn } from "@shogi/design-system";
import { AnalyzePanel } from "../analyze/AnalyzePanel";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { rem } from "../layout";
import { UnreadableBook } from "../moves/UnreadableBook";
import { useShownPosition } from "../moves/useShownPosition";
import { useSimilarAsk } from "../similar/ask";
import { SimilarPanel } from "../similar/SimilarPanel";
import { useBookViewer } from "../viewer/context";
import { TreePanel } from "./TreePanel";
import type { TreeView } from "./useTreeView";

/** 木の下に開く欄の、高さの割合。木には、いまの局面の候補手が残る。 */
const BELOW = 0.44;

interface TreeAreaProps {
    analysis: AnalysisSwitch;
    exporting: boolean;
    tree: TreeView;
    height: number;
}

/** 表と棋譜の代わりに出す木。検討と似た局面は、木を残して横長では下、縦長では右に開く。 */
export function TreeArea({ analysis, exporting, tree, height }: TreeAreaProps) {
    const { layout, view, failure } = useBookViewer();
    const { asked } = useSimilarAsk();
    const shown = useShownPosition();
    const analyzing = view.panel === "analyze";
    const tall = layout.kind === "tall";
    const besideHeight = tall ? height : Math.round(height * BELOW);
    const opens = analyzing || asked;
    const treeHeight = opens && !tall ? height - besideHeight : height;
    return (
        <div className={tall ? "flex" : "flex flex-col"} style={{ height: rem(height) }}>
            <div
                className="flex min-w-0 flex-1 flex-col"
                style={{ height: rem(treeHeight), flex: tall ? undefined : "none" }}
            >
                {failure && <UnreadableBook />}
                <div className="min-h-0 flex-1">
                    <TreePanel tree={tree} height={treeHeight} />
                </div>
            </div>
            {opens && (
                <div
                    className={cn("shrink-0 border-border px-3", tall ? "border-s" : "border-t")}
                    style={{
                        height: rem(besideHeight),
                        width: tall ? rem(layout.lineWidth) : undefined,
                    }}
                >
                    {analyzing ? (
                        <AnalyzePanel
                            analysis={analysis}
                            exporting={exporting}
                            height={besideHeight - 1}
                        />
                    ) : (
                        <SimilarPanel at={shown.at} />
                    )}
                </div>
            )}
        </div>
    );
}

/** 木で出すか。スマホの検討と似た局面は、木と並べる所が無い。定跡に無い局面だけなら、枝が 1 つも無い。 */
export function useShowsTree({ shown }: TreeView): boolean {
    const { layout, view, line, current } = useBookViewer();
    const { asked } = useSimilarAsk();
    const covered = layout.kind === "phone" && (view.panel === "analyze" || asked);
    const empty = line.length === 1 && current.known !== null && current.moves.length === 0;
    return shown === "tree" && !covered && !empty;
}
