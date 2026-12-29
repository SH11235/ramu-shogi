import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { SIMILAR_CELL } from "@shogi/ui/components/book/BookSimilarCard";
import { CloseIconButton } from "@shogi/ui/components/close-icon-button";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { Button } from "@shogi/ui/primitives/button";
import { useLayoutEffect, useRef, useState } from "react";
import { ANALYZE, type AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { leaveText } from "../give/useConclusion";
import { isNarrow } from "../layout";
import type { ShownPosition } from "../moves/useShownPosition";
import { MoreBelow } from "../moves/VirtualRows";
import { sfenAfter } from "../positions";
import { isBrowsing } from "../view";
import { useBookViewer, type ViewerPosition } from "../viewer/context";
import { usePanelFocus } from "../viewer/usePanelFocus";
import { useSimilarAsk } from "./ask";
import { type Outside, outsideOf } from "./outside";
import { isOtherTurn, SimilarCards } from "./SimilarCards";
import { SHOWN, useSimilar } from "./useSimilar";

/** 定跡を外れてからこの手数までは、似た局面を頼まれなくても探す。 */
const AUTO_DISTANCE = 10;
/** 札の、盤のほかの高さと札の間、札の上に置く見出しと外れ方の高さ、札の上下の余白。 */
const CARD_PAD = 52;
const HEADING_HEIGHT = 40;
const REASON_HEIGHT = 57;
const AROUND_CARDS = 16;
/** 手番が違う局面の題。 */
const OTHER_HEADING = 28;
/** 狭い欄の盤の 1 マス。盤の横の違いが折り返さない。 */
const SMALL_CELL = 18;
/** スマホの盤の 1 マス。言葉まで、送らずに見える。 */
const LOW_CELL = 16;
/** 駒の字が読める限り。 */
const LOWEST_CELL = 14;

/** 送れる欄の下に、まだ続きがあるか。 */
const hidesMore = ({ scrollHeight, scrollTop, clientHeight }: HTMLElement) =>
    scrollHeight - scrollTop - clientHeight > 4;

/** 候補手の欄を、似た局面に替えるか。`at` は、欄に出している局面。 */
export function useShowsSimilar(at: ViewerPosition): boolean {
    const { view, failure } = useBookViewer();
    const { asked } = useSimilarAsk();
    if (!isBrowsing(view) || failure) return false;
    return asked || (at.known !== null && at.moves.length === 0);
}

/**
 * `at` の外れ方。候補手がある局面なら null。次の局面が届くまでは、前の局面のまま。`returns` は、1 手で定跡に戻る手が
 * ある。
 */
function useOutside(
    at: ViewerPosition,
    returns = false,
): { text: string | null; outside: Outside } | null {
    const { line, loading, record } = useBookViewer();
    const notation = useMoveDisplayNotation();
    const conclusion = record?.away ? null : record?.conclusion;
    /** 棋譜がどこで定跡から外れたかは、欄の上の帯が言っている。その下では、いまの局面のことだけを言う。 */
    function textOf(outside: Outside): string | null {
        if (conclusion?.kind === "unknown") return null;
        // 候補手にある手で着いた、定跡の最後の局面。
        const isLast = outside.kind === "left" && outside.distance === 0;
        if (!conclusion && outside.kind === "left" && !(isLast && returns)) {
            return leaveText(outside.leave, line, notation);
        }
        if (!at.known && !isLast) return t("bookPage.similar.unknownPosition");
        return t(returns ? "bookPage.record.returns" : "bookPage.record.beyond");
    }
    const outside = loading || at.moves.length > 0 ? null : outsideOf(line, at.ply);
    const latest = outside && { outside, text: textOf(outside) };
    const [kept, setKept] = useState(latest);
    if (!loading && JSON.stringify(kept) !== JSON.stringify(latest)) setKept(latest);
    return loading ? kept : latest;
}

interface OutsideHeadProps extends Pick<ShownPosition, "at"> {
    analysis: AnalysisSwitch;
    /** 1 手で定跡に戻る手を、下の表に並べている。 */
    returns?: boolean;
    className?: string;
}

/** 候補手の無い局面の、欄のいちばん上。定跡からどう外れているかと、次にすること。 */
export function OutsideHead({ at, analysis, returns, className }: OutsideHeadProps) {
    const outside = useOutside(at, returns);
    if (!outside) return null;
    return (
        <div
            className={cn(
                "flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-2 py-2",
                className,
            )}
        >
            {outside.text && (
                <p className="min-w-40 flex-1 text-base leading-5 font-medium text-balance text-wafuu-sumi [word-break:auto-phrase]">
                    {outside.text}
                </p>
            )}
            {!analysis.reading && (
                <Button data-usage-action={ANALYZE.usageAction} onClick={analysis.toggle}>
                    {t("bookPage.viewer.analyze")}
                </Button>
            )}
        </div>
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
    /** 候補手の無い局面で、1 手で定跡に戻る手。まだ探し終えていなければ null。 */
    returning: readonly string[] | null;
    /** 定跡に無い局面では、外れ方と、検討を始めるボタンも出す。表の下に続けるときは省く。 */
    analysis?: AnalysisSwitch;
}

/** 候補手の欄の場所に出す、似た局面。 */
export function SimilarPanel({
    at,
    height,
    flows = false,
    tree = false,
    slim = false,
    returning,
    analysis,
}: SimilarPanelProps) {
    const { book, state, view, layout, line, origin, settled, failure, actions } = useBookViewer();
    const { asked, ask, close, stopped, setStopped } = useSimilarAsk();
    const isOutside = at.moves.length === 0;
    const panel = usePanelFocus<HTMLElement>(asked && !isOutside);
    const found = useOutside(at);
    const outside = found?.outside ?? null;
    const searches = asked || (outside !== null && outside.distance <= AUTO_DISTANCE);
    // いまの手順の上の局面と、表の手を 1 手指した先は、札にしなくても行ける。
    const reachable = () => [
        ...[...origin, ...line].map(({ sfen }) => sfen),
        ...[...at.moves.map(({ usi }) => usi), ...(returning ?? [])].map((usi) =>
            sfenAfter(at.position, usi),
        ),
    ];
    // 1 手で定跡に戻る手を探し終えてから始める。先に始めると、そちらが待たされる。
    const ready = searches && settled && (!isOutside || returning !== null);
    const search = useSimilar(
        book,
        state.additions,
        { sfen: at.sfen },
        { ready, exclude: ready ? reachable() : undefined, stopped, setStopped },
    );
    const phone = layout.kind === "phone";
    const isBelow = height === undefined;
    // 頼まれて開いたときは、欄の見出しが、題と閉じるボタンを持つ。
    const isTitled = !flows && !tree && !isOutside;
    const above = (isTitled ? 0 : HEADING_HEIGHT) + (isOutside ? REASON_HEIGHT : 0);
    const rest = isBelow ? null : height - above - AROUND_CARDS;
    // 札が 1 枚も入らない低い欄とスマホでは、札だけでなく、上の言葉ごと送る。
    const lowestCard = OTHER_HEADING + 9 * LOWEST_CELL + CARD_PAD;
    const whole = rest !== null && (phone || rest < lowestCard);
    useLayoutEffect(() => {
        if (whole && at.sfen && panel.current) panel.current.scrollTop = 0;
    }, [whole, at.sfen, panel]);
    const body = useRef<HTMLDivElement>(null);
    const [hides, setHides] = useState(false);
    useLayoutEffect(() => {
        const element = panel.current;
        if (!whole || !element || !body.current) return;
        const observer = new ResizeObserver(() => setHides(hidesMore(element)));
        observer.observe(element);
        observer.observe(body.current);
        return () => observer.disconnect();
    }, [whole, panel]);
    // 途中で切れた札を出さない。欄ごと送るときは、送って見る。
    const room = whole ? null : rest;
    // 低い欄のツリーの横では、盤を広げると、盤の隣の言葉が折れる。
    const lowCell = whole && tree && !slim ? LOWEST_CELL : LOW_CELL;
    const roomy = phone || whole ? lowCell : isNarrow(layout) ? SMALL_CELL : SIMILAR_CELL;
    // 低い欄では、2 枚が入るまで盤を小さくする。
    const cellFor = (cards: number) =>
        Math.floor((((room ?? 0) - OTHER_HEADING) / cards - CARD_PAD) / 9);
    const cell = room === null ? roomy : Math.max(LOWEST_CELL, Math.min(roomy, cellFor(2)));
    const cards = search.found.slice(0, SHOWN).filter((_, i, found) => {
        if (room === null || i < 2) return true;
        const heading = found.slice(0, i + 1).some(isOtherTurn) ? OTHER_HEADING : 0;
        return (i + 1) * (9 * cell + CARD_PAD) + heading <= room;
    });

    const scrolls = cn("overflow-y-auto", layout.pageHeight === layout.h && "overscroll-y-contain");

    return (
        // 欄の高さは中身で決まる幅もあるので、入らない分は縮めて札を送れるようにする。
        <section
            ref={panel}
            tabIndex={-1}
            aria-label={t("bookPage.similar.title")}
            className={cn(
                "flex h-full min-w-0 flex-col outline-none",
                height !== undefined && "min-h-0",
                // 下の余白を欄に付けると、続きがある印が、その分だけ上に出る。
                whole ? scrolls : "md:pb-2",
            )}
            onScroll={whole ? (event) => setHides(hidesMore(event.currentTarget)) : undefined}
        >
            {isOutside && analysis && (
                <OutsideHead at={at} analysis={analysis} className="md:px-0" />
            )}
            {!isTitled && (
                <div className="flex min-h-10 shrink-0 items-center justify-between gap-2 border-b border-border px-2 md:px-0">
                    <h3 className="text-base font-medium">{t("bookPage.similar.title")}</h3>
                    {!isOutside && <CloseIconButton className="size-10" onClick={close} />}
                </div>
            )}
            <div
                ref={body}
                className={cn(
                    !flows && !whole && "min-h-0 flex-1",
                    !flows && !whole && scrolls,
                    whole && "md:pb-2",
                )}
            >
                {searches ? (
                    <SimilarCards
                        search={{ ...search, found: cards }}
                        indexing={state.indexing}
                        flipped={view.flipped}
                        cell={cell}
                        stacked={slim}
                        unreadable={failure !== null}
                        titled={isTitled}
                        onSelect={(index) => actions.openSimilar(cards, index)}
                    />
                ) : (
                    outside && (
                        <Button
                            variant="outline"
                            data-usage-action="book.similar"
                            className="mx-2 mt-4 md:mx-0"
                            onClick={ask}
                        >
                            {t("bookPage.similar.search")}
                        </Button>
                    )
                )}
            </div>
            {whole && hides && (
                <div className="sticky bottom-0 shrink-0">
                    <MoreBelow />
                </div>
            )}
        </section>
    );
}
