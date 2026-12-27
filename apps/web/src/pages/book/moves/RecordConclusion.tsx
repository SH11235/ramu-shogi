import { cn } from "@shogi/design-system";
import { FitText } from "@shogi/ui/components/book/BookText";
import { lookHandlers } from "@shogi/ui/components/book/lookHandlers";
import { NextIcon, PrevIcon } from "@shogi/ui/components/kifu-navigation-icons";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { conclusionText, useConclusion } from "../give/useConclusion";
import { rem } from "../layout";
import { useBookViewer } from "../viewer/context";
import type { MoveTable } from "./useMoveTable";

const HEIGHT = 40;

interface ConclusionPlace {
    /** 棋譜の手順の上にいなければ 0。引き終わる前から、その分を空けておく。 */
    height: number;
    /** 結論の手が、いまの局面の棋譜の手。押すとその手へ進む。 */
    leavesHere: boolean;
}

/** 棋譜の結論の置き方。検討の表では、結論の手が値の付いた行になるので、結論は出さない。 */
export function useConclusionPlace(
    { at, leaves, reads }: Pick<MoveTable, "at" | "leaves" | "reads">,
    showsTree: boolean,
): ConclusionPlace {
    const { layout } = useBookViewer();
    const conclusion = useConclusion();
    const leavesHere = leaves && conclusion?.kind === "left" && conclusion.ply === at.ply + 1;
    if (conclusion === undefined || (leavesHere && reads && !showsTree)) {
        return { height: 0, leavesHere };
    }
    return { height: leavesHere ? layout.moveRow : HEIGHT, leavesHere };
}

/**
 * 渡された棋譜が、定跡のどこまでに当たるか。棋譜の手順の上にいる間、消さずに出す。どの手数からも、
 * 押すと 1 回で、結論の手を定跡の手と見比べる局面へ移る。そこで表に無い手なら、その手の行を兼ねる。
 */
export function RecordConclusion({
    place: { height, leavesHere },
    played,
}: {
    place: ConclusionPlace;
    played: string | null;
}) {
    const viewer = useBookViewer();
    const { loading, actions, setPreview } = viewer;
    const notation = useMoveDisplayNotation();
    const conclusion = useConclusion();
    if (height === 0) return null;
    const text = (
        <FitText align="start">
            {conclusion && conclusionText(conclusion, viewer, notation)}
        </FitText>
    );
    const className =
        "flex w-full shrink-0 items-center gap-2 border-b border-border bg-wafuu-washi px-3 text-left text-sm leading-5 font-semibold text-wafuu-sumi";
    const isMove = conclusion?.kind === "left" || conclusion?.kind === "ended";
    const target = isMove ? conclusion.ply - 1 : null;
    if (target === null || (target === viewer.current.ply && !leavesHere)) {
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
        const back = target < viewer.current.ply;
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
            <span
                aria-hidden="true"
                className={cn(
                    "size-5 shrink-0 rounded-full border-2",
                    // 盤の中を抜いた矢印と同じ色。
                    viewer.current.position.turn === "sente"
                        ? "border-wafuu-shu"
                        : "border-wafuu-ai",
                )}
            />
            {text}
            <NextIcon className="size-3.5 shrink-0" />
        </button>
    );
}
