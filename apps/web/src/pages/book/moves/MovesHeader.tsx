import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { BookChoice } from "@shogi/ui/components/book/BookChoice";
import { BookTreeZoom } from "@shogi/ui/components/book/BookMoveTree";
import { FitText } from "@shogi/ui/components/book/BookText";
import { SECTION_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import { Button } from "@shogi/ui/primitives/button";
import { Spinner } from "@shogi/ui/primitives/spinner";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { CARD_BORDER, isNarrow, rem } from "../layout";
import type { TreeView } from "../tree/useTreeView";
import { startsLoose } from "../view";
import { useBookViewer, type ViewerPosition } from "../viewer/context";
import { lineTitle } from "../viewer/values";
import { MOVES_TITLE } from "./focusMoves";
import { useSlow } from "./useShownPosition";

/** 検討を始めたことを数える。止めたときは数えない。 */
const ANALYZE = { usageAction: "book.analyze" };

interface MovesHeaderProps {
    at: ViewerPosition;
    showsTree: boolean;
    tree: TreeView;
    analysis: AnalysisSwitch;
    /** 検討の値を並べている。 */
    reads: boolean;
    /** 棋譜を重ねて出す。欄が並ぶ画面では省く。 */
    onLine?: () => void;
}

/** 次の手の欄の見出し。表と木、検討の開始と停止で、ボタンの位置を変えない。 */
export function MovesHeader({ at, showsTree, tree, analysis, reads, onLine }: MovesHeaderProps) {
    const { layout, loading, view } = useBookViewer();
    const slow = useSlow(loading);
    const phone = layout.kind === "phone";
    const { turn } = at.position;
    // 棋譜の行を押すと、その手の次の手が並ぶ。どの手を選ぶ欄かを、手数で言う。
    const n = at.ply + 1;
    const loose = startsLoose(view);
    const title = loose ? t("bookPage.moves.title") : t("bookPage.moves.titleAt", { n });
    const short = loose ? title : t("bookPage.moves.titleShort", { n });
    const mark = slow ? (
        <Spinner size="sm" className="text-wafuu-sumi-light" />
    ) : (
        <span className={turn === "sente" ? "text-wafuu-shu" : "text-wafuu-ai"} aria-hidden="true">
            {turn === "sente" ? "☗" : "☖"}
        </span>
    );
    const { reading } = analysis;
    const labels = phone
        ? { start: t("bookPage.viewer.analyzeShort"), stop: t("bookPage.viewer.stopShort") }
        : { start: t("bookPage.viewer.analyze"), stop: t("bookPage.viewer.stop") };
    // 定跡に無い局面では、検討が次の一手になる。
    const first = at.known === false && !reads && !analysis.failed;
    return (
        <div className="flex shrink-0 items-center border-b border-border">
            <div
                className={cn("flex w-full items-center gap-2", phone ? "gap-1.5 px-2" : "px-3")}
                style={{
                    height: rem(layout.headHeight - 1),
                    maxWidth: rem(layout.movesWidth - (phone ? 0 : CARD_BORDER)),
                }}
            >
                <h2
                    {...MOVES_TITLE}
                    tabIndex={-1}
                    className={cn(
                        SECTION_TITLE_CLASS,
                        "min-w-0 outline-none",
                        phone && "flex-1",
                        isNarrow(layout) && "text-lg",
                    )}
                >
                    <FitText
                        align="start"
                        short={
                            <>
                                {short} {mark}
                            </>
                        }
                    >
                        {title} {mark}
                    </FitText>
                    <span className="sr-only">
                        {t(turn === "sente" ? "common.senteLabel" : "common.goteLabel")}
                    </span>
                </h2>
                {onLine && (
                    <Button variant="outline" className="px-3" onClick={onLine}>
                        {lineTitle(view).short}
                    </Button>
                )}
                <BookChoice
                    options={[
                        { value: "table", label: t("bookPage.tree.table") },
                        { value: "tree", label: t("bookPage.tree.tree") },
                    ]}
                    value={showsTree ? "tree" : "table"}
                    onChange={tree.show}
                    className="shrink-0"
                    // 幅を等分すると、長い方の字の左右だけ余白が狭くなる。
                    optionClassName="flex-auto px-3"
                />
                <Button
                    variant={first ? "default" : "outline"}
                    // 押しても幅を変えない。隣のボタンが動くと、続けて押したときに違うものを押す。
                    className={cn("shrink-0 px-1", phone ? "w-14" : "ms-auto w-24")}
                    data-usage-action={reading ? undefined : ANALYZE.usageAction}
                    onClick={analysis.toggle}
                >
                    <FitText>{reading ? labels.stop : labels.start}</FitText>
                </Button>
            </div>
            {/* 見出しの幅は表と同じにして、木に替えてもボタンを動かさない。右に空きの残る幅でだけ出す。 */}
            {showsTree && !phone && layout.kind !== "middle" && (
                <span className="ms-auto pe-2">
                    <BookTreeZoom
                        zoom={tree.zoom}
                        onZoom={tree.setZoom}
                        labels={{
                            zoomIn: t("book.graph.zoomInButton"),
                            zoomOut: t("book.graph.zoomOutButton"),
                        }}
                    />
                </span>
            )}
        </div>
    );
}
