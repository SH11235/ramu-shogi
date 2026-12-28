import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { BookArrowMark } from "@shogi/ui/components/book/BookCandidate";
import { lookHandlers } from "@shogi/ui/components/book/lookHandlers";
import { NextIcon } from "@shogi/ui/components/kifu-navigation-icons";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { Button } from "@shogi/ui/primitives/button";
import type { ReactNode } from "react";
import { conclusionNote, conclusionText } from "../give/useConclusion";
import { rem } from "../layout";
import { branchPly } from "../view";
import { useBookViewer } from "../viewer/context";
import { moveNameAt } from "../viewer/values";
import type { MoveTable } from "./useMoveTable";

interface ConclusionPlace {
    /** 棋譜を開いていなければ 0。引き終わる前、棋譜から分かれた後、検討の間も、下の行を動かさないように空けておく。 */
    height: number;
    /** 結論の手が、いまの局面の棋譜の手。押すとその手へ進む。 */
    leavesHere: boolean;
}

export function useConclusionPlace({
    at,
    leaves,
}: Pick<MoveTable, "at" | "leaves">): ConclusionPlace {
    const { layout, record, view } = useBookViewer();
    if (!record) return { height: 0, leavesHere: false };
    const { conclusion, away } = record;
    // 棋譜の手から分かれたのでなければ、棋譜とは関係の無い局面を見ている。
    if (away && branchPly(view) === null) return { height: 0, leavesHere: false };
    const [first, second] = conclusion?.kind === "left" ? conclusion.departures : [];
    const leavesHere =
        !away && leaves && !!first && !second && !first.ends && first.ply === at.ply + 1;
    return { height: layout.moveRow, leavesHere };
}

interface DepartureButtonProps {
    /** この手を選ぶ局面を見ている。 */
    current: boolean;
    onPress: () => void;
    children: ReactNode;
}

/** 定跡から出た手の手数。押すと、その手を選ぶ局面へ移る。 */
function DepartureButton({ current, onPress, children }: DepartureButtonProps) {
    return (
        <Button
            variant="outline"
            aria-current={current ? "step" : undefined}
            className={cn(
                "h-8 shrink-0 px-2 text-xs",
                current && "bg-wafuu-kin/30 hover:bg-wafuu-kin/30",
            )}
            onClick={onPress}
        >
            {children}
        </Button>
    );
}

/**
 * 渡された棋譜が、定跡のどこまでに当たるか。棋譜の手順の上のどの手数からも、押すと 1 回で、候補手のある最後の
 * 局面へ移る。そこで表に無い手なら、その手の行を兼ねる。定跡から 2 度以上出た棋譜では、出た手を全部、
 * 1 つずつ押せる手数で並べる。棋譜から分かれた後は、どこで分かれたかを書く。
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
    const leaves = conclusion?.kind === "left" ? conclusion.departures : [];
    if (leaves.length > 1) {
        const last = record.line[record.line.length - 1].ply;
        return (
            <section
                aria-label={t("bookPage.record.departures")}
                className={cn(className, "pe-0")}
                style={{ height: rem(height) }}
            >
                <span className="shrink-0">{t("bookPage.record.departures")}</span>
                <span className="flex min-w-0 flex-1 gap-1 overflow-x-auto py-1 ps-0.5 [scrollbar-width:none]">
                    {leaves.map(({ ply, until }) => (
                        <DepartureButton
                            key={ply}
                            current={ply === current.ply + 1}
                            onPress={() => actions.goTo(ply - 1)}
                        >
                            {until === null && ply < last
                                ? t("bookPage.record.from", { n: ply })
                                : t("bookPage.viewer.ply", { n: ply })}
                        </DepartureButton>
                    ))}
                    {note && (
                        <span className="self-center px-2 text-xs font-normal whitespace-nowrap text-wafuu-sumi-light">
                            {note}
                        </span>
                    )}
                </span>
            </section>
        );
    }
    const target = leaves.length > 0 ? leaves[0].ply - 1 : null;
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
