import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { BookArrowMark } from "@shogi/ui/components/book/BookCandidate";
import { FitText } from "@shogi/ui/components/book/BookText";
import { lookHandlers } from "@shogi/ui/components/book/lookHandlers";
import { NextIcon, PrevIcon } from "@shogi/ui/components/kifu-navigation-icons";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { conclusionText, straysNote } from "../give/useConclusion";
import { rem } from "../layout";
import { useBookViewer } from "../viewer/context";
import type { MoveTable } from "./useMoveTable";

interface ConclusionPlace {
    /** 棋譜を開いていなければ 0。引き終わる前と、棋譜から分かれた後も、下の行を動かさないように空けておく。 */
    height: number;
    /** 結論の手が、いまの局面の棋譜の手。押すとその手へ進む。 */
    leavesHere: boolean;
}

/** 棋譜の結論の置き方。検討の表では、定跡に無い棋譜の手が値の付いた行になるので、結論は出さない。 */
export function useConclusionPlace(
    { at, leaves, reads }: Pick<MoveTable, "at" | "leaves" | "reads">,
    showsTree: boolean,
): ConclusionPlace {
    const { layout, record } = useBookViewer();
    if (!record) return { height: 0, leavesHere: false };
    const { conclusion, away } = record;
    const leavesHere =
        !away && leaves && conclusion?.kind === "left" && conclusion.ply === at.ply + 1;
    // その手を足して結論が先の手に替わっても、足した行をマウスの下から動かさない。
    const hides = !away && leaves && reads && !showsTree;
    return { height: hides ? 0 : layout.moveRow, leavesHere };
}

/**
 * 渡された棋譜が、定跡のどこまでに当たるか。棋譜の手順の上のどの手数からも、押すと 1 回で、候補手のある最後の
 * 局面へ移る。そこで表に無い手なら、その手の行を兼ねる。棋譜から分かれた後は、読めるだけにする。
 */
export function RecordConclusion({
    place: { height, leavesHere },
    played,
    best,
}: { place: ConclusionPlace } & Pick<MoveTable, "played" | "best">) {
    const viewer = useBookViewer();
    const { loading, record, view, current, actions, setPreview } = viewer;
    const notation = useMoveDisplayNotation();
    if (height === 0 || !record) return null;
    const { conclusion, away, line } = record;
    const said = conclusion && conclusionText(conclusion, { view, line }, notation);
    const strays = !away && conclusion && straysNote(conclusion);
    const text = (
        <span className="grid min-w-0 flex-1">
            <FitText align="start">
                {away && said ? t("bookPage.record.elsewhere", { text: said }) : said}
            </FitText>
            {strays && (
                <span className="truncate text-xs leading-4 font-normal text-wafuu-sumi-light">
                    {strays}
                </span>
            )}
        </span>
    );
    const className = cn(
        "flex w-full shrink-0 items-center gap-2 border-b border-border bg-wafuu-washi px-3 text-left text-sm leading-5",
        away ? "text-wafuu-sumi-light" : "font-semibold text-wafuu-sumi",
    );
    const target = conclusion?.kind === "left" ? conclusion.landing : null;
    if (away || target === null || (target === current.ply && !leavesHere)) {
        return (
            <p role="status" className={className} style={{ height: rem(height) }}>
                {text}
            </p>
        );
    }
    const button = {
        type: "button",
        className: cn(
            className,
            "cursor-pointer hover:bg-wafuu-washi-warm focus-visible:focus-ring-inset active:bg-wafuu-washi-warm",
        ),
        style: { height: rem(height) },
    } as const;
    if (!leavesHere) {
        const back = target < current.ply;
        return (
            <button {...button} onClick={() => actions.goTo(target)}>
                {back && <PrevIcon className="size-3.5 shrink-0" />}
                {text}
                {!back && <NextIcon className="size-3.5 shrink-0" />}
            </button>
        );
    }
    return (
        <button
            {...button}
            onClick={() => !loading && played && actions.choose(played)}
            {...lookHandlers((looking) => setPreview(looking ? played : null))}
        >
            {/* 薦める手が無い局面では、盤にも棋譜の手の矢印を引かない。 */}
            {best && <BookArrowMark turn={current.position.turn} filled={false} />}
            {text}
            <NextIcon className="size-3.5 shrink-0" />
        </button>
    );
}
