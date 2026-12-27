import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { SIMILAR_CELL } from "@shogi/ui/components/book/BookSimilarCard";
import { CloseIconButton } from "@shogi/ui/components/close-icon-button";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import type { MoveDisplayNotation } from "@shogi/ui/notation/moveDisplay";
import { Button } from "@shogi/ui/primitives/button";
import { useState } from "react";
import type { Conclusion } from "../give/conclusion";
import { useConclusion } from "../give/useConclusion";
import { isNarrow } from "../layout";
import type { ShownPosition } from "../moves/useShownPosition";
import { sfenAfter } from "../positions";
import { isBrowsing, onKifu } from "../view";
import { useBookViewer, type ViewerPosition } from "../viewer/context";
import { usePanelFocus } from "../viewer/usePanelFocus";
import { moveNameAt } from "../viewer/values";
import { useSimilarAsk } from "./ask";
import { type Outside, type OutsideReason, outsideOf } from "./outside";
import { SimilarCards } from "./SimilarCards";
import { SHOWN, useSimilar } from "./useSimilar";

/** 定跡を外れてからこの手数までは、似た局面を頼まれなくても探す。 */
const AUTO_DISTANCE = 10;
/** 盤のまわりの線と余白、札の上に置く見出しと外れ方の高さ、札の下の余白。 */
const CARD_PAD = 10;
const HEADING_HEIGHT = 40;
const REASON_HEIGHT = 41;
const BOTTOM_PAD = 8;
/** 狭い欄の盤の 1 マス。スマホの欄に 2 枚が並び、パソコンの欄で盤の横の違いが折り返さない。 */
const SMALL_CELL = 18;
/** 低い窓で木の下に開くときの 1 マス。盤の下の最善手まで入る。 */
const LOW_CELL = 16;

/** 候補手の欄を、似た局面に替えるか。`at` は、欄に出している局面。 */
export function useShowsSimilar(at: ViewerPosition): boolean {
    const { view, failure } = useBookViewer();
    const { asked } = useSimilarAsk();
    if (!isBrowsing(view) || failure) return false;
    return asked || (at.known !== null && at.moves.length === 0);
}

/** `ply` は、見ている局面の手数。 */
function reasonText(
    ply: number,
    line: readonly ViewerPosition[],
    reason: OutsideReason,
    notation: MoveDisplayNotation,
): string {
    switch (reason.kind) {
        case "unknownPosition":
            return t("bookPage.similar.unknownPosition");
        case "unknownRecord":
            return t("bookPage.record.unknown");
        case "bookUntil": {
            const { ply: n } = reason;
            if (n === ply) return t("bookPage.similar.bookEnd");
            const move = moveNameAt(line, n - line[0].ply, notation);
            return t("bookPage.record.ended", { n, move });
        }
        case "notCandidate": {
            const { ply: n, returns } = reason;
            const move = moveNameAt(line, n - line[0].ply, notation);
            if (n === ply) return t("bookPage.similar.notCandidate", { move });
            return returns
                ? t("bookPage.similar.leftAt", { n, move })
                : t("bookPage.record.left", { n, move });
        }
    }
}

/** 欄の上に出ている棋譜の結論が、もう同じことを言っているか。 */
function isTold(reason: OutsideReason, conclusion: Conclusion | null | undefined): boolean {
    if (reason.kind === "unknownRecord") return conclusion?.kind === "unknown";
    if (reason.kind === "unknownPosition") return false;
    const kind = reason.kind === "bookUntil" ? "ended" : "left";
    return conclusion?.kind === kind && conclusion.ply === reason.ply;
}

/** `at` の外れ方。候補手がある局面なら null。次の局面が届くまでは、前の局面のまま。 */
function useOutside(at: ViewerPosition): { text: string | null; outside: Outside } | null {
    const { line, view, loading } = useBookViewer();
    const notation = useMoveDisplayNotation();
    const conclusion = useConclusion();
    const outside = loading || at.moves.length > 0 ? null : outsideOf(line, at.ply, onKifu(view));
    const latest = outside && {
        outside,
        text: isTold(outside.reason, conclusion)
            ? null
            : reasonText(at.ply, line, outside.reason, notation),
    };
    const [kept, setKept] = useState(latest);
    if (!loading && JSON.stringify(kept) !== JSON.stringify(latest)) setKept(latest);
    return loading ? kept : latest;
}

interface SimilarPanelProps extends Pick<ShownPosition, "at"> {
    /** 欄に使える高さ。検討の表の下に続けるときは省く。 */
    height?: number;
    /** 検討の表と続けて、外の欄に送らせる。 */
    flows?: boolean;
    /** 木と一緒に出す所。右は狭く、下は横に長くて低い。 */
    tree?: "right" | "below";
}

/** 候補手の欄の場所に出す、似た局面。定跡に無い局面なら、外れ方も出す。 */
export function SimilarPanel({ at, height, flows = false, tree }: SimilarPanelProps) {
    const { book, state, view, layout, line, origin, settled, actions } = useBookViewer();
    const { asked, ask, close } = useSimilarAsk();
    const isOutside = at.moves.length === 0;
    const heading = usePanelFocus(asked && !isOutside);
    const found = useOutside(at);
    const outside = found?.outside ?? null;
    const searches = asked || (outside !== null && outside.distance <= AUTO_DISTANCE);
    // いまの手順の上の局面と、候補手を 1 手指した先は、札にしなくても行ける。
    const reachable = () => [
        ...[...origin, ...line].map(({ sfen }) => sfen),
        ...at.moves.map(({ usi }) => sfenAfter(at.position, usi)),
    ];
    const ready = searches && settled;
    const search = useSimilar(
        book,
        ready ? { sfen: at.sfen } : null,
        ready ? reachable() : undefined,
    );
    const phone = layout.kind === "phone";
    const small = tree === "below" ? LOW_CELL : SMALL_CELL;
    const cell = isNarrow(layout) || tree === "right" ? small : SIMILAR_CELL;
    const isBelow = height === undefined;
    const reason = isBelow ? null : (found?.text ?? null);
    const above = HEADING_HEIGHT + (reason ? REASON_HEIGHT : 0);
    // 途中で切れた札を出さない。スマホでは送って見る。
    const fits =
        isBelow || phone
            ? SHOWN
            : Math.max(2, Math.floor((height - above - BOTTOM_PAD) / (9 * cell + CARD_PAD)));
    const cards = search.found.slice(0, fits);

    return (
        // 欄の高さは中身で決まる幅もあるので、入らない分は縮めて札を送れるようにする。
        <section
            className={cn(
                "flex h-full min-w-0 flex-col md:pb-2",
                height !== undefined && "min-h-0",
            )}
        >
            {reason && (
                <p className="shrink-0 border-b border-border px-2 py-2 text-base leading-6 font-medium text-wafuu-sumi md:px-0">
                    {reason}
                </p>
            )}
            <div
                className={cn(
                    "flex shrink-0 items-center justify-between gap-2 border-b border-border px-2 md:px-0",
                    // 札の題が、すぐ下に同じことを書いている。
                    phone && isOutside ? "sr-only" : "min-h-10",
                )}
            >
                <h2 ref={heading} tabIndex={-1} className="text-base font-medium outline-none">
                    {t("bookPage.similar.title")}
                </h2>
                {!isOutside && <CloseIconButton className="size-10" onClick={close} />}
            </div>
            <div
                className={cn(
                    !flows && "min-h-0 flex-1 overflow-y-auto",
                    !flows && layout.pageHeight === layout.h && "overscroll-y-contain",
                )}
            >
                {searches ? (
                    <SimilarCards
                        search={{ ...search, found: cards }}
                        indexing={state.indexing}
                        flipped={view.flipped}
                        cell={cell}
                        stacked={phone || tree === "below"}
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
