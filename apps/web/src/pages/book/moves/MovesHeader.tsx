import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { FitText } from "@shogi/ui/components/book/BookText";
import { ChoiceGroup } from "@shogi/ui/components/choice-group";
import { SECTION_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import { Button } from "@shogi/ui/primitives/button";
import { Spinner } from "@shogi/ui/primitives/spinner";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { CARD_BORDER, rem } from "../layout";
import type { MovesView } from "../tree/useTreeView";
import { useBookViewer, type ViewerPosition } from "../viewer/context";
import { useSlow } from "./useShownPosition";

/** 検討を始めたことを数える。止めたときは数えない。 */
const ANALYZE = { usageAction: "book.analyze" };

interface MovesHeaderProps {
    at: ViewerPosition;
    shown: MovesView;
    onShow: (view: MovesView) => void;
    analysis: AnalysisSwitch;
    /** 検討の値を並べている。 */
    reads: boolean;
    /** 棋譜を重ねて出す。欄が並ぶ画面では省く。 */
    onLine?: () => void;
}

/** 次の手の欄の見出し。表と木、検討の開始と停止で、ボタンの位置を変えない。 */
export function MovesHeader({ at, shown, onShow, analysis, reads, onLine }: MovesHeaderProps) {
    const { layout, loading } = useBookViewer();
    const slow = useSlow(loading);
    const phone = layout.kind === "phone";
    const { turn } = at.position;
    const { reading } = analysis;
    const labels = phone
        ? { start: t("bookPage.viewer.analyzeShort"), stop: t("bookPage.viewer.stopShort") }
        : { start: t("bookPage.viewer.analyze"), stop: t("bookPage.viewer.stop") };
    // 定跡に無い局面では、検討が次の一手になる。
    const first = at.known === false && !reads && !analysis.failed;
    return (
        <div className="shrink-0 border-b border-border">
            <div
                className={cn("flex items-center gap-2", phone ? "gap-1.5 px-2" : "px-3")}
                style={{
                    height: rem(layout.headHeight - 1),
                    maxWidth: rem(layout.movesWidth - (phone ? 0 : CARD_BORDER)),
                }}
            >
                <h2
                    tabIndex={-1}
                    className={cn(SECTION_TITLE_CLASS, "min-w-0 outline-none", phone && "flex-1")}
                >
                    <FitText align="start">
                        {t("bookPage.moves.title")}{" "}
                        <span
                            className={turn === "sente" ? "text-wafuu-shu" : "text-wafuu-ai"}
                            aria-hidden="true"
                        >
                            {turn === "sente" ? "☗" : "☖"}
                        </span>
                        <span className="sr-only">
                            {t(turn === "sente" ? "common.senteLabel" : "common.goteLabel")}
                        </span>
                    </FitText>
                </h2>
                {onLine && (
                    <Button variant="outline" className="px-3" onClick={onLine}>
                        {t("bookPage.line.title")}
                    </Button>
                )}
                <ChoiceGroup
                    options={[
                        { value: "table", label: t("bookPage.tree.table") },
                        { value: "tree", label: t("bookPage.tree.tree") },
                    ]}
                    value={shown}
                    onChange={onShow}
                    size="sm"
                    className="shrink-0 flex-nowrap gap-1"
                    optionClassName="min-h-10 min-w-10 px-2.5"
                />
                {!phone && (
                    <span className="flex flex-1 justify-center">
                        {slow && <Spinner size="sm" className="text-wafuu-sumi-light" />}
                    </span>
                )}
                <Button
                    variant={first ? "default" : "outline"}
                    // 押しても幅を変えない。隣のボタンが動くと、続けて押したときに違うものを押す。
                    className={cn("shrink-0 px-1", phone ? "w-14" : "w-27")}
                    data-usage-action={reading ? undefined : ANALYZE.usageAction}
                    onClick={analysis.toggle}
                >
                    <FitText>{reading ? labels.stop : labels.start}</FitText>
                </Button>
            </div>
        </div>
    );
}
