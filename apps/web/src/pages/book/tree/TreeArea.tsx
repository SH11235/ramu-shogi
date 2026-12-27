import { AnalyzePanel } from "../analyze/AnalyzePanel";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { BOOK_GAP, BOOK_STACK_GAP, rem } from "../layout";
import { UnreadableBook } from "../moves/CandidateHeader";
import { useShownPosition } from "../moves/useShownPosition";
import { useSimilarAsk } from "../similar/ask";
import { SIMILAR_BAR_HEIGHT, SimilarBar } from "../similar/SimilarBar";
import { SimilarPanel } from "../similar/SimilarPanel";
import { isAtSimilar } from "../view";
import { useBookViewer } from "../viewer/context";
import { useNoticeRoom } from "../viewer/useBookLayout";
import { TreePanel } from "./TreePanel";
import type { TreeView } from "./useTreeView";

/** 木の下に開く欄の、高さの割合。木には、いまの局面の候補手が残る。 */
const BELOW = 0.44;

interface TreeAreaProps {
    analysis: AnalysisSwitch;
    exporting: boolean;
    tree: TreeView;
}

/** 候補手と手順の欄の代わりに出す木。検討と似た局面は、木を残して横長では下、縦長では右に開く。 */
export function TreeArea({ analysis, exporting, tree }: TreeAreaProps) {
    const { layout, view, failure } = useBookViewer();
    const { asked } = useSimilarAsk();
    const shown = useShownPosition();
    const analyzing = view.panel === "analyze";
    const tall = layout.kind === "tall";
    const total =
        layout.panelHeight -
        useNoticeRoom(layout).panel -
        (isAtSimilar(view) ? SIMILAR_BAR_HEIGHT : 0);
    const besideHeight = tall ? total : Math.round(total * BELOW);
    const opens = analyzing || asked;
    const treeHeight = opens && !tall ? total - besideHeight - BOOK_STACK_GAP : total;
    return (
        <div className="flex h-full flex-col">
            <SimilarBar />
            <div
                className={tall ? "flex" : "flex flex-col"}
                style={{ height: rem(total), gap: rem(tall ? BOOK_GAP : BOOK_STACK_GAP) }}
            >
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
                        className="shrink-0"
                        style={{
                            height: rem(besideHeight),
                            width: tall ? rem(layout.lineWidth) : undefined,
                        }}
                    >
                        {analyzing ? (
                            <AnalyzePanel
                                analysis={analysis}
                                exporting={exporting}
                                height={besideHeight}
                            />
                        ) : (
                            <SimilarPanel at={shown.at} />
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}

/** 木で出すか。スマホの検討と似た局面は、木と並べる所が無い。 */
export function useShowsTree({ shown }: TreeView): boolean {
    const { layout, view } = useBookViewer();
    const { asked } = useSimilarAsk();
    const covered = layout.kind === "phone" && (view.panel === "analyze" || asked);
    return shown === "tree" && !covered;
}
