import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { BookPlayedMark } from "@shogi/ui/components/book/BookCandidate";
import { lookHandlers } from "@shogi/ui/components/book/lookHandlers";
import { NextIcon } from "@shogi/ui/components/kifu-navigation-icons";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { Button } from "@shogi/ui/primitives/button";
import { type ReactNode, useEffect, useRef } from "react";
import { conclusionNote, conclusionText } from "../give/useConclusion";
import { rem } from "../layout";
import { branchPly } from "../view";
import { useBookViewer } from "../viewer/context";
import { moveNameAt } from "../viewer/values";
import type { MoveTable } from "./useMoveTable";

/** 定跡から出た所を並べるときに、上に書く題の 1 行の高さ。 */
const CHIPS_LABEL = 14;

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
    const leavesHere = !away && leaves && !!first && !second && first.ply === at.ply + 1;
    return { height: layout.moveRow + (second && !away ? CHIPS_LABEL : 0), leavesHere };
}

interface DepartureButtonProps {
    /** この手を選ぶ局面を見ている。 */
    current: boolean;
    onPress: () => void;
    children: ReactNode;
}

/** 定跡から出て、また戻る手前まで。押すと、出た手を選ぶ局面へ移る。 */
function DepartureButton({ current, onPress, children }: DepartureButtonProps) {
    const button = useRef<HTMLButtonElement>(null);
    // 横に並びきらない分は端で切れているので、選んだ所は全部見せる。
    useEffect(() => {
        if (current) button.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    }, [current]);
    return (
        <Button
            ref={button}
            variant="outline"
            aria-current={current ? "step" : undefined}
            className={cn(
                "relative h-7 shrink-0 px-2 text-xs after:absolute after:inset-x-0 after:-inset-y-1.5",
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
 * 局面へ移る。そこで表に無い手なら、その手の行を兼ねる。定跡から 2 度以上出た棋譜では、出た所を全部、
 * 1 つずつ押せるように並べる。棋譜から分かれた後は、どこで分かれたかを書く。
 */
export function RecordConclusion({
    place: { height, leavesHere },
    played,
}: { place: ConclusionPlace } & Pick<MoveTable, "played">) {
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
        const [first] = record.line;
        const last = record.line[record.line.length - 1].ply;
        const textOf = ({ ply: n, until }: (typeof leaves)[number]) => {
            const move = moveNameAt(record.line, n - first.ply, notation, true);
            if (until === null && n < last) return t("bookPage.record.fromMove", { n, move });
            return until === null || until === n + 1
                ? t("bookPage.line.move", { n, move })
                : t("bookPage.record.range", { n, move, last: until - 1 });
        };
        return (
            <section
                aria-label={t("bookPage.record.departures")}
                className={cn(className, "flex-col items-stretch justify-center gap-1 pe-0")}
                style={{ height: rem(height) }}
            >
                <span className="text-xs leading-4">{t("bookPage.record.departures")}</span>
                <span className="-my-0.5 flex gap-1.5 overflow-x-auto py-0.5 [scrollbar-width:none]">
                    {leaves.map((leave) => (
                        <DepartureButton
                            key={leave.ply}
                            current={leave.ply === current.ply + 1}
                            onPress={() => actions.goTo(leave.ply - 1)}
                        >
                            {textOf(leave)}
                        </DepartureButton>
                    ))}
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
            {leavesHere && <BookPlayedMark turn={current.position.turn} />}
            {text}
            <NextIcon className="size-3.5 shrink-0" />
        </button>
    );
}
