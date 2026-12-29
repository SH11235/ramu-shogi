import type { BookProgress, SimilarPosition } from "@shogi/book-client";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import { Spinner } from "@shogi/ui/primitives/spinner";
import { useLayoutEffect, useRef } from "react";
import { UnreadableBook } from "../moves/UnreadableBook";
import { PositionCards } from "./PositionCards";
import type { SimilarSearch } from "./useSimilar";

interface SimilarCardsProps {
    search: SimilarSearch;
    /** 定跡の索引を作っている間だけ。 */
    indexing: BookProgress | null;
    flipped: boolean;
    /** 探した側の手番と持ち駒が分からないとき、見つかった局面の分を書く。 */
    showsHands?: boolean;
    /** 盤の 1 マス。 */
    cell?: number;
    /** 題を盤の上に置いて、横に並べる。 */
    stacked?: boolean;
    /** 定跡を読めなくなっている。探し直しても直らない。 */
    unreadable?: boolean;
    /** 札は、直す前の盤のもの。 */
    stale?: boolean;
    /** 次に探す盤が決まるのを待っている。前の盤の探しのことは言わない。 */
    waiting?: boolean;
    /** 「似た局面」が欄の題になっている。欄の中の見出しなら、まとまりの見出しをもう 1 段下げる。 */
    titled?: boolean;
    onSelect: (index: number) => void;
}

/** 押そうとした「やめる」の所へ札が来てから、この間は、押しても開かない。 */
const SETTLE_MS = 400;

export const isOtherTurn = ({ differences }: SimilarPosition) =>
    differences.some(({ kind }) => kind === "turn");

/** 似た局面の札。知らせは次の札が来る所に出し、札が届いても前の札を動かさない。 */
export function SimilarCards({
    search,
    indexing,
    flipped,
    showsHands,
    cell,
    stacked,
    unreadable = false,
    stale = false,
    waiting = false,
    titled = true,
    onSelect,
}: SimilarCardsProps) {
    const { found, slow, percent, stop, retry } = search;
    const status = waiting ? null : search.status;
    const cards = { flipBoard: flipped, showsHands, cell, stacked };
    const GroupTitle = titled ? "h3" : "h4";
    // 手番が違う局面の最善は、いまの局面では指せない側の手。混ぜて並べない。
    const [same, other] = [found.filter((at) => !isOtherTurn(at)), found.filter(isOtherTurn)];
    // 探し始める前に読めなくなると、探しているままになる。
    const lost = unreadable && status !== "done";
    const searching = status === "searching" && !lost;
    const stoppable = searching && slow;
    const openable = useRef(0);
    const last = useRef({ stoppable, count: found.length });
    useLayoutEffect(() => {
        const before = last.current;
        last.current = { stoppable, count: found.length };
        if (before.stoppable && (!stoppable || before.count !== found.length)) {
            openable.current = performance.now() + SETTLE_MS;
        }
    }, [stoppable, found.length]);
    const select = (group: readonly SimilarPosition[]) => (index: number) => {
        if (performance.now() >= openable.current) onSelect(found.indexOf(group[index]));
    };
    const none = status === "done" && found.length === 0;
    const prepared =
        indexing && indexing.total > 0 ? Math.floor((100 * indexing.done) / indexing.total) : null;
    return (
        <div className="flex flex-col px-2 pt-2 md:px-0">
            <div
                inert={stale}
                // すぐ替わるときは、薄くしてちらつかせない。
                className={cn(stale && "opacity-60 transition-opacity duration-0 delay-100")}
            >
                <PositionCards {...cards} positions={same} onSelect={select(same)} />
                {other.length > 0 && (
                    <>
                        <GroupTitle className="py-2 text-sm font-medium text-wafuu-sumi first:pt-0">
                            {t("bookPage.similar.otherTurn")}
                        </GroupTitle>
                        <PositionCards
                            {...cards}
                            positions={other}
                            saysTurn={false}
                            onSelect={select(other)}
                        />
                    </>
                )}
            </div>
            <div
                className={cn(
                    lost || (status === "done" && !none)
                        ? "sr-only"
                        : "flex min-h-14 items-center gap-2 text-sm text-wafuu-sumi",
                    // 前の札の下では、欄の外に出て、探していることも、やめ方も見えない。
                    stoppable && stale && "order-first",
                )}
            >
                {searching && (
                    <Spinner size="sm" label="" aria-hidden="true" className="text-wafuu-sumi" />
                )}
                {/* 進みの数まで読み上げないように、状態の言葉だけを入れる。 */}
                <span role="status" className="empty:absolute">
                    {searching &&
                        (prepared === null
                            ? t("bookPage.similar.searching")
                            : t("bookPage.similar.preparing", { n: prepared }))}
                    {none && t("bookPage.similar.none")}
                    {status === "done" && !none && t("bookPage.similar.found", { n: found.length })}
                </span>
                {stoppable && percent !== null && <span className="font-mono">{percent}%</span>}
                {status === "failed" && !lost && (
                    <span role="alert" className="text-destructive">
                        {t("bookPage.similar.failed")}
                    </span>
                )}
                {/* 押した後もフォーカスが残るように、やめるのと探し直すのは同じボタンにする。 */}
                {!lost && (searching ? slow : status && status !== "done") && (
                    <Button variant="outline" onClick={searching ? stop : retry}>
                        {searching
                            ? t("bookPage.similar.stop")
                            : status === "stopped" && found.length === 0
                              ? t("bookPage.similar.search")
                              : t("bookPage.similar.retry")}
                    </Button>
                )}
            </div>
            {lost && <UnreadableBook />}
        </div>
    );
}
