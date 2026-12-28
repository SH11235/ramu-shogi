import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { BookChoice } from "@shogi/ui/components/book/BookChoice";
import { EitherText } from "@shogi/ui/components/book/BookText";
import { CloseIconButton } from "@shogi/ui/components/close-icon-button";
import { SECTION_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import { Button } from "@shogi/ui/primitives/button";
import { Spinner } from "@shogi/ui/primitives/spinner";
import { ANALYZE, type AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { CARD_BORDER, isNarrow, rem } from "../layout";
import { useSimilarAsk } from "../similar/ask";
import { isBookRoute, isUncounted } from "../view";
import { useBookViewer, type ViewerPosition } from "../viewer/context";
import { MOVES_TITLE } from "./focusMoves";
import { TurnMark } from "./TurnMark";
import { useSlow } from "./useShownPosition";

export type MovesShown = "line" | "table" | "tree";

interface MovesHeaderProps {
    at: ViewerPosition;
    shown: MovesShown;
    onShow: (shown: MovesShown) => void;
    /** 表の代わりに、似た局面を出している。 */
    similar: boolean;
    /** 欄の中に、検討を始めるボタンを出している。 */
    asks: boolean;
    analysis: AnalysisSwitch;
}

/** 次の手の欄の見出し。表とツリー、検討の開始と停止、手数の桁で、ボタンの位置を変えない。 */
export function MovesHeader({ at, shown, onShow, similar, asks, analysis }: MovesHeaderProps) {
    const { layout, loading, view } = useBookViewer();
    const slow = useSlow(loading);
    const { asked, close } = useSimilarAsk();
    const phone = layout.kind === "phone";
    const narrow = isNarrow(layout);
    const { turn } = at.position;
    // 棋譜の行を押すと、その手の次の手が並ぶ。どの手を選ぶ欄かを、手数で言う。
    const n = at.ply + 1;
    const uncounted = isUncounted(view);
    /** 候補手のある局面で頼まれた似た局面。ほかの欄と同じく、題と閉じるボタンだけにする。 */
    const isAsked = shown === "table" && similar && asked && at.moves.length > 0;
    const chooses = shown !== "line" && !isAsked;
    let title = t("bookPage.moves.titleAt", { n });
    let short = t("bookPage.viewer.ply", { n });
    if (shown === "line") {
        title = t(isBookRoute(view) ? "bookPage.line.route" : "bookPage.line.title");
    }
    if (isAsked) title = t("bookPage.similar.title");
    else if (chooses && uncounted) title = t("bookPage.moves.title");
    if (!chooses || uncounted) short = title;
    const mark = slow ? (
        <Spinner size="sm" className="text-wafuu-sumi-light" />
    ) : (
        chooses && <TurnMark turn={turn} />
    );
    const { reading } = analysis;
    const labels = narrow
        ? { start: t("bookPage.viewer.analyzeShort"), stop: t("bookPage.viewer.stopShort") }
        : { start: t("bookPage.viewer.analyze"), stop: t("bookPage.viewer.stop") };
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
                {isAsked ? (
                    <CloseIconButton className="-me-1 size-10 shrink-0" onClick={close} />
                ) : (
                    <>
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
                            variant="outline"
                            // 押しても幅を変えない。隣のボタンが動くと、続けて押したときに違うものを押す。
                            className={cn(
                                "shrink-0",
                                narrow ? "w-16 px-0.5" : "w-28 px-2",
                                // 同じボタンを 2 つ並べない。隣の物を動かさないように、場所は空けておく。
                                asks && "invisible",
                            )}
                            data-usage-action={reading ? undefined : ANALYZE.usageAction}
                            onClick={analysis.toggle}
                        >
                            {reading ? labels.stop : labels.start}
                        </Button>
                    </>
                )}
            </div>
        </div>
    );
}
