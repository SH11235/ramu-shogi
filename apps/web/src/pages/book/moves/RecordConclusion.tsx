import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { BookArrowMark } from "@shogi/ui/components/book/BookCandidate";
import { lookHandlers } from "@shogi/ui/components/book/lookHandlers";
import { NextIcon } from "@shogi/ui/components/kifu-navigation-icons";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { conclusionNote, conclusionText } from "../give/useConclusion";
import { rem } from "../layout";
import { branchPly } from "../view";
import { useBookViewer } from "../viewer/context";
import { moveNameAt } from "../viewer/values";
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
    const { layout, record, view } = useBookViewer();
    if (!record) return { height: 0, leavesHere: false };
    const { conclusion, away } = record;
    // 棋譜の手から分かれたのでなければ、棋譜とは関係の無い局面を見ている。
    if (away && branchPly(view) === null) return { height: 0, leavesHere: false };
    const leavesHere =
        !away &&
        leaves &&
        conclusion?.kind === "left" &&
        !conclusion.ends &&
        conclusion.ply === at.ply + 1;
    // その手を足して結論が先の手に替わっても、足した行をマウスの下から動かさない。
    const hides = !away && leaves && reads && !showsTree;
    return { height: hides ? 0 : layout.moveRow, leavesHere };
}

/**
 * 渡された棋譜が、定跡のどこまでに当たるか。棋譜の手順の上のどの手数からも、押すと 1 回で、候補手のある最後の
 * 局面へ移る。そこで表に無い手なら、その手の行を兼ねる。棋譜から分かれた後は、どこで分かれたかを書く。
 */
export function RecordConclusion({
    place: { height, leavesHere },
    played,
    best,
}: { place: ConclusionPlace } & Pick<MoveTable, "played" | "best">) {
    const viewer = useBookViewer();
    const { loading, record, view, line, current, actions, setPreview } = viewer;
    const notation = useMoveDisplayNotation();
    if (height === 0 || !record) return null;
    const { conclusion, away } = record;
    const shared = "flex w-full shrink-0 items-center gap-2 border-b border-border px-3 text-sm";
    const className = cn(shared, "bg-wafuu-washi text-left font-semibold text-wafuu-sumi");
    const branch = away ? branchPly(view) : null;
    if (branch !== null) {
        const move = moveNameAt(line, branch - line[0].ply, notation, true);
        return (
            <p
                role="status"
                className={cn(shared, "text-wafuu-sumi-light")}
                style={{ height: rem(height) }}
            >
                <span className="truncate">
                    {t("bookPage.record.branched", { n: branch, move })}
                </span>
            </p>
        );
    }
    const at = { view, line: record.line };
    const note = conclusion && conclusionNote(conclusion, at, notation);
    const text = (
        <span className="grid min-w-0 flex-1">
            <span className={cn("leading-5", note ? "truncate" : "line-clamp-2 text-balance")}>
                {conclusion && conclusionText(conclusion, at, notation)}
            </span>
            {note && (
                <span className="truncate text-xs leading-4 font-normal text-wafuu-sumi-light">
                    {note}
                </span>
            )}
        </span>
    );
    const target = conclusion?.kind === "left" ? conclusion.landing : null;
    if (target === null || (target === current.ply && !leavesHere)) {
        return (
            <p role="status" className={className} style={{ height: rem(height) }}>
                {text}
            </p>
        );
    }
    const looks = lookHandlers((looking) => setPreview(looking ? played : null));
    return (
        <button
            type="button"
            className={cn(
                className,
                "cursor-pointer hover:bg-wafuu-washi-warm focus-visible:focus-ring-inset active:bg-wafuu-washi-warm",
            )}
            style={{ height: rem(height) }}
            onClick={() => {
                if (!leavesHere) actions.goTo(target);
                else if (!loading && played) actions.choose(played);
            }}
            {...(leavesHere && looks)}
        >
            {/* 薦める手が無い局面では、盤にも棋譜の手の矢印を引かない。 */}
            {leavesHere && best && <BookArrowMark turn={current.position.turn} filled={false} />}
            {text}
            <NextIcon className="size-3.5 shrink-0" />
        </button>
    );
}
