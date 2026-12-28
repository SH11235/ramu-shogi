import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { BookChoice } from "@shogi/ui/components/book/BookChoice";
import { BookTreeZoom } from "@shogi/ui/components/book/BookMoveTree";
import { EitherText } from "@shogi/ui/components/book/BookText";
import { CloseIconButton } from "@shogi/ui/components/close-icon-button";
import { SECTION_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import { Button } from "@shogi/ui/primitives/button";
import { Spinner } from "@shogi/ui/primitives/spinner";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { CARD_BORDER, isNarrow, rem } from "../layout";
import { useSimilarAsk } from "../similar/ask";
import type { TreeView } from "../tree/useTreeView";
import { startsLoose } from "../view";
import { useBookViewer, type ViewerPosition } from "../viewer/context";
import { MOVES_TITLE } from "./focusMoves";
import { useSlow } from "./useShownPosition";

/** 検討を始めたことを数える。止めたときは数えない。 */
const ANALYZE = { usageAction: "book.analyze" };

export type MovesShown = "line" | "table" | "tree";

interface MovesHeaderProps {
    at: ViewerPosition;
    shown: MovesShown;
    onShow: (shown: MovesShown) => void;
    /** 表の代わりに、似た局面を出している。 */
    similar: boolean;
    tree: TreeView;
    analysis: AnalysisSwitch;
    /** 検討の値を並べている。 */
    reads: boolean;
}

/** 次の手の欄の見出し。表と木、検討の開始と停止、手数の桁で、ボタンの位置を変えない。 */
export function MovesHeader({
    at,
    shown,
    onShow,
    similar,
    tree,
    analysis,
    reads,
}: MovesHeaderProps) {
    const { layout, loading, view } = useBookViewer();
    const slow = useSlow(loading);
    const phone = layout.kind === "phone";
    const { turn } = at.position;
    const { asked, close } = useSimilarAsk();
    // 棋譜の行を押すと、その手の次の手が並ぶ。どの手を選ぶ欄かを、手数で言う。
    const n = at.ply + 1;
    // 盤だけを渡されて手数が分からない。1 手目と書くと、初手に見える。
    const uncounted = startsLoose(view) && view.line.startPly <= 1;
    const isSimilar = shown === "table" && similar;
    const isEmpty = at.known !== null && at.moves.length === 0 && !reads;
    /** 手を選ぶ欄か。棋譜・似た局面と、枝の無い木は、どの手を選ぶ欄でもない。 */
    const chooses = shown !== "line" && !isSimilar && !isEmpty;
    let title = t("bookPage.moves.titleAt", { n });
    let short = t("bookPage.viewer.ply", { n });
    if (shown === "line") {
        title = t("bookPage.line.title");
        short = title;
    } else if (isSimilar) {
        title = t("bookPage.similar.title");
        short = t("bookPage.similar.short");
    } else if (uncounted) {
        title = t("bookPage.moves.title");
        short = title;
    } else if (!chooses) {
        title = t("bookPage.viewer.ply", { n: at.ply });
        short = title;
    }
    const mark = slow ? (
        <Spinner size="sm" className="text-wafuu-sumi-light" />
    ) : (
        chooses && (
            <span
                className={turn === "sente" ? "text-wafuu-shu" : "text-wafuu-ai"}
                aria-hidden="true"
            >
                {turn === "sente" ? "☗" : "☖"}
            </span>
        )
    );
    const { reading } = analysis;
    const narrow = isNarrow(layout);
    const labels = narrow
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
                        "min-w-0 flex-1 outline-none",
                        narrow && "text-lg",
                    )}
                >
                    <EitherText
                        short={
                            <span className="text-base">
                                {short} {mark}
                            </span>
                        }
                    >
                        {title} {mark}
                    </EitherText>
                    {chooses && (
                        <span className="sr-only">
                            {t(turn === "sente" ? "common.senteLabel" : "common.goteLabel")}
                        </span>
                    )}
                </h2>
                {isSimilar && asked && at.moves.length > 0 && (
                    <CloseIconButton className="size-10 shrink-0" onClick={close} />
                )}
                <BookChoice<MovesShown>
                    options={[
                        // 棋譜の欄が並ぶ画面では、選ぶ物に入れない。
                        ...(phone
                            ? [{ value: "line", label: t("bookPage.line.title") } as const]
                            : []),
                        { value: "table", label: t("bookPage.tree.table") },
                        { value: "tree", label: t("bookPage.tree.tree") },
                    ]}
                    value={shown}
                    onChange={onShow}
                    className="shrink-0"
                    // 幅を等分すると、長い方の字の左右だけ余白が狭くなる。
                    optionClassName="flex-auto px-3"
                />
                <Button
                    variant={first ? "default" : "outline"}
                    // 押しても幅を変えない。隣のボタンが動くと、続けて押したときに違うものを押す。
                    className={cn("shrink-0", narrow ? "w-16 px-0.5" : "w-28 px-2")}
                    data-usage-action={reading ? undefined : ANALYZE.usageAction}
                    onClick={analysis.toggle}
                >
                    {reading ? labels.stop : labels.start}
                </Button>
            </div>
            {/* 見出しの幅は表と同じにして、木に替えてもボタンを動かさない。右に空きの残る幅でだけ出す。 */}
            {shown === "tree" && !phone && layout.kind !== "middle" && (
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
