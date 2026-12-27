import { FitText } from "@shogi/ui/components/book/BookText";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { conclusionText, useConclusion } from "../give/useConclusion";
import { rem } from "../layout";
import { useBookViewer } from "../viewer/context";

const HEIGHT = 40;

/** 渡された棋譜の結論の高さ。棋譜の手順の上にいなければ 0。引き終わる前から、その分を空けておく。 */
export const useConclusionHeight = () => (useConclusion() === undefined ? 0 : HEIGHT);

/** 渡された棋譜が、定跡のどこまでに当たるか。棋譜の手順の上にいる間、消さずに出す。 */
export function RecordConclusion() {
    const viewer = useBookViewer();
    const notation = useMoveDisplayNotation();
    const conclusion = useConclusion();
    if (conclusion === undefined) return null;
    return (
        <p
            role="status"
            className="flex shrink-0 items-center border-b border-border bg-wafuu-washi px-3 text-sm leading-5 font-semibold text-wafuu-sumi"
            style={{ height: rem(HEIGHT) }}
        >
            <FitText align="start">
                {conclusion && conclusionText(conclusion, viewer, notation)}
            </FitText>
        </p>
    );
}
