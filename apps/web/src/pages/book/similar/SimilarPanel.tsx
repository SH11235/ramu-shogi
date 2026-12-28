import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { SIMILAR_CELL } from "@shogi/ui/components/book/BookSimilarCard";
import { CloseIconButton } from "@shogi/ui/components/close-icon-button";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { Button } from "@shogi/ui/primitives/button";
import { useState } from "react";
import type { Conclusion } from "../give/conclusion";
import { leaveText } from "../give/useConclusion";
import { isNarrow } from "../layout";
import type { ShownPosition } from "../moves/useShownPosition";
import { sfenAfter } from "../positions";
import { isBrowsing, onKifu } from "../view";
import { useBookViewer, type ViewerPosition } from "../viewer/context";
import { usePanelFocus } from "../viewer/usePanelFocus";
import { useSimilarAsk } from "./ask";
import { type Outside, outsideOf } from "./outside";
import { SimilarCards } from "./SimilarCards";
import { SHOWN, useSimilar } from "./useSimilar";

/** 定跡を外れてからこの手数までは、似た局面を頼まれなくても探す。 */
const AUTO_DISTANCE = 10;
/** 盤のまわりの線と余白、札の上に置く見出しと外れ方の高さ、札の上下の余白。 */
const CARD_PAD = 10;
const HEADING_HEIGHT = 40;
const REASON_HEIGHT = 41;
const AROUND_CARDS = 16;
/** 狭い欄の盤の 1 マス。盤の横の違いが折り返さない。 */
const SMALL_CELL = 18;
/** スマホの盤の 1 マス。言葉まで、送らずに見える。 */
const LOW_CELL = 16;

/** 候補手の欄を、似た局面に替えるか。`at` は、欄に出している局面。 */
export function useShowsSimilar(at: ViewerPosition): boolean {
    const { view, failure } = useBookViewer();
    const { asked } = useSimilarAsk();
    if (!isBrowsing(view) || failure) return false;
    return asked || (at.known !== null && at.moves.length === 0);
}

/** 欄の上に出ている棋譜の結論が、もう同じことを言っているか。 */
function isTold(outside: Outside, conclusion: Conclusion | null | undefined): boolean {
    if (outside.kind === "unknown") return conclusion?.kind === "unknown";
    if (conclusion?.kind !== "left") return false;
    const [first, second] = conclusion.departures;
    return !second && first.ply === outside.leave.ply;
}

/** `at` の外れ方。候補手がある局面なら null。次の局面が届くまでは、前の局面のまま。 */
function useOutside(at: ViewerPosition): { text: string | null; outside: Outside } | null {
    const { line, view, loading, record } = useBookViewer();
    const notation = useMoveDisplayNotation();
    const conclusion = record?.away ? null : record?.conclusion;
    function textOf(outside: Outside): string {
        if (outside.kind === "left") return leaveText(outside.leave, line, notation);
        const wholly = onKifu(view) && line.length > 1 && line.every(({ known }) => !known);
        return wholly ? t("bookPage.record.unknown") : t("bookPage.similar.unknownPosition");
    }
    const outside = loading || at.moves.length > 0 ? null : outsideOf(line, at.ply);
    const latest = outside && {
        outside,
        text: isTold(outside, conclusion) ? null : textOf(outside),
    };
    const [kept, setKept] = useState(latest);
    if (!loading && JSON.stringify(kept) !== JSON.stringify(latest)) setKept(latest);
    return loading ? kept : latest;
}

/** 候補手の無い局面が、定跡からどう外れているか。棋譜の結論が同じことを言っていれば、何も出さない。 */
export function LeaveText({ at, className }: Pick<ShownPosition, "at"> & { className?: string }) {
    const text = useOutside(at)?.text;
    if (!text) return null;
    return (
        <p
            className={cn(
                "shrink-0 border-b border-border px-2 py-2 text-base leading-6 font-medium text-balance text-wafuu-sumi",
                className,
            )}
        >
            {text}
        </p>
    );
}

interface SimilarPanelProps extends Pick<ShownPosition, "at"> {
    /** 欄に使える高さ。表の下に続けるときは省く。 */
    height?: number;
    /** 表と続けて、外の欄に送らせる。 */
    flows?: boolean;
    /** ツリーの次の候補の所に出す。欄の見出しは、題と閉じるボタンを持たない。 */
    tree?: boolean;
    /** 盤の横に言葉を置く幅が無い。 */
    slim?: boolean;
    /** 候補手の無い局面で、1 手で定跡に戻る手を探し終えた。 */
    prepared: boolean;
}

/** 候補手の欄の場所に出す、似た局面。定跡に無い局面なら、外れ方も出す。 */
export function SimilarPanel({
    at,
    height,
    flows = false,
    tree = false,
    slim = false,
    prepared,
}: SimilarPanelProps) {
    const { book, state, view, layout, line, origin, settled, actions } = useBookViewer();
    const { asked, ask, close } = useSimilarAsk();
    const isOutside = at.moves.length === 0;
    const panel = usePanelFocus<HTMLElement>(asked && !isOutside);
    const found = useOutside(at);
    const outside = found?.outside ?? null;
    const searches = asked || (outside !== null && outside.distance <= AUTO_DISTANCE);
    // いまの手順の上の局面と、候補手を 1 手指した先は、札にしなくても行ける。
    const reachable = () => [
        ...[...origin, ...line].map(({ sfen }) => sfen),
        ...at.moves.map(({ usi }) => sfenAfter(at.position, usi)),
    ];
    // 1 手で定跡に戻る手を探し終えてから始める。先に始めると、そちらが待たされる。
    const ready = searches && settled && (!isOutside || prepared);
    const search = useSimilar(
        book,
        ready ? { sfen: at.sfen } : null,
        ready ? reachable() : undefined,
    );
    const phone = layout.kind === "phone";
    const cell = phone ? LOW_CELL : isNarrow(layout) ? SMALL_CELL : SIMILAR_CELL;
    const isBelow = height === undefined;
    const reason = isBelow ? null : (found?.text ?? null);
    // 欄の見出しが、題と閉じるボタンを持つ。
    const isTitled = !flows && !tree;
    const above = (isTitled ? 0 : HEADING_HEIGHT) + (reason ? REASON_HEIGHT : 0);
    // 途中で切れた札を出さない。スマホでは送って見る。
    const fits =
        isBelow || phone
            ? SHOWN
            : Math.max(2, Math.floor((height - above - AROUND_CARDS) / (9 * cell + CARD_PAD)));
    const cards = search.found.slice(0, fits);

    return (
        // 欄の高さは中身で決まる幅もあるので、入らない分は縮めて札を送れるようにする。
        <section
            ref={panel}
            tabIndex={-1}
            aria-label={t("bookPage.similar.title")}
            className={cn(
                "flex h-full min-w-0 flex-col outline-none md:pb-2",
                height !== undefined && "min-h-0",
            )}
        >
            {!isBelow && <LeaveText at={at} className="md:px-0" />}
            {!isTitled && (
                <div className="flex min-h-10 shrink-0 items-center justify-between gap-2 border-b border-border px-2 md:px-0">
                    <h2 className="text-base font-medium">{t("bookPage.similar.title")}</h2>
                    {!isOutside && <CloseIconButton className="size-10" onClick={close} />}
                </div>
            )}
            <div
                className={cn(
                    !flows && "min-h-0 flex-1 overflow-y-auto pt-2",
                    !flows && layout.pageHeight === layout.h && "overscroll-y-contain",
                )}
            >
                {searches ? (
                    <SimilarCards
                        search={{ ...search, found: cards }}
                        indexing={state.indexing}
                        flipped={view.flipped}
                        cell={cell}
                        stacked={slim}
                        onSelect={(index) => actions.openSimilar(cards, index)}
                    />
                ) : (
                    outside && (
                        <Button
                            variant="outline"
                            data-usage-action="book.similar"
                            className="mx-2 mt-2 md:mx-0"
                            onClick={ask}
                        >
                            {t("bookPage.similar.search")}
                        </Button>
                    )
                )}
            </div>
        </section>
    );
}
