import { t } from "@shogi/i18n";
import { useBookViewer } from "../viewer/context";

/** 値の無い手の扱い。始める前から保存した後まで同じ行に出し、下のボタンを動かさない。 */
export function UnscoredNote({ count = 0 }: { count?: number }) {
    const { state } = useBookViewer();
    if (!state.unscored && count === 0) return null;
    // 影響する所だけを解いたときは、その中の数。0 でも、定跡に無いとは限らない。
    const text =
        count > 0 ? t("bookPage.export.unscored", { n: count }) : t("bookPage.export.unscoredNote");
    return <span className="basis-full">{text}</span>;
}
