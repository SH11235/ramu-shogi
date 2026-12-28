import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { textWidth } from "@shogi/ui/components/book/textWidth";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { Button } from "@shogi/ui/primitives/button";
import { rem, TREE_BAR } from "../layout";
import { useBookViewer } from "../viewer/context";
import { moveNameAt } from "../viewer/values";
import { forkPlies } from "./past";

/** 帯の左右の余白と、札の間。 */
const GAP = 4;
/** 札の中の余白と枠。分かれた所を 2 段に積む幅では詰める。 */
const PAD = { one: 14, two: 10 };
/** この幅までは、分かれた所を 2 段に積む。 */
const NARROW = 140;

interface PastBarProps {
    width: number;
    /** いちばん左に見えている列の手数。 */
    left: number;
    /** いまの手の列が見えていない。 */
    isAway: boolean;
    /** 手数 `ply` の列を見せる。盤は動かさない。 */
    onShow: (ply: number) => void;
}

/** いままでの手の列の上の帯。前の列と、最善のほかの手を選んだ列と、いまの手の列へ送る。 */
export function PastBar({ width, left, isAway, onShow }: PastBarProps) {
    const { line, view, current } = useBookViewer();
    const notation = useMoveDisplayNotation();
    const [{ ply: first }] = line;
    const stacks = width < NARROW;
    const plyText = (ply: number) =>
        ply === first ? t("bookPage.viewer.start") : t("bookPage.viewer.ply", { n: ply });
    const widthOf = (lines: readonly string[]) =>
        Math.max(...lines.map((text) => textWidth(text, 12))) + (stacks ? PAD.two : PAD.one) + GAP;

    const now = isAway ? plyText(current.ply) : null;
    const earlier = left > first ? plyText(left - 1) : null;
    const forks = forkPlies(line, current.ply, view)
        .filter((ply) => ply < left)
        .map((ply) => {
            const at = plyText(ply);
            const move = moveNameAt(line, ply - first, notation, true);
            // 手数が先後も示すので、長い名前では印を省く。
            const bare = [...move].slice(1).join("").trim();
            const name = textWidth(move, 12) > textWidth(at, 12) + PAD.two ? bare : move;
            const lines = stacks ? [at, name] : [`${at} ${move}`];
            return { ply, lines, label: `${at} ${move}` };
        });
    const nearest = forks.at(-1);
    const all = width - 1 - GAP;
    const fork = nearest ? widthOf(nearest.lines) : Number.POSITIVE_INFINITY;
    const beside = now ? widthOf([now]) : nearest ? fork : 0;
    /** 前の列の札を、横の札と 1 段で並べられなければ、語の切れ目で 2 段に積む。 */
    const isTight = stacks && widthOf([earlier ?? ""]) + beside > all;
    const linesOf = (text: string) => (isTight ? text.split(" ") : [text]);
    const inner = all - (now ? widthOf(linesOf(now)) : 0);
    const both = widthOf(linesOf(earlier ?? "")) + fork;
    // 分かれた所の札が、1 つ前の列へ行くか、並べて置けなければ、そちらだけを出す。
    const isCovered = fork <= inner && (nearest?.ply === left - 1 || (!isAway && both > inner));
    const before = isCovered ? null : earlier;
    let room = inner - (before ? widthOf(linesOf(before)) : 0);
    const fitting = [...forks]
        .reverse()
        .filter(({ lines }) => {
            room -= widthOf(lines);
            return room >= 0;
        })
        .reverse();

    const chip = (ply: number, label: string, className: string, lines: readonly string[]) => (
        <Button
            key={ply}
            variant="outline"
            className={cn(
                "relative h-8 shrink-0 text-xs after:absolute after:inset-x-0 after:-inset-y-1",
                stacks ? "px-1" : "px-1.5",
                className,
            )}
            aria-label={label}
            onClick={() => onShow(ply)}
        >
            <span className={cn("text-left", stacks && "leading-3.5")}>
                {lines.map((text) => (
                    <span key={text} className="block">
                        {text}
                    </span>
                ))}
            </span>
        </Button>
    );
    return (
        <div
            className="flex shrink-0 items-center gap-1 overflow-hidden border-b border-border bg-wafuu-washi px-1"
            style={{ height: rem(TREE_BAR) }}
        >
            {before &&
                chip(left - 1, t("bookPage.tree.earlier", { place: before }), "", linesOf(before))}
            {fitting.map(({ ply, lines, label }) =>
                chip(ply, t("bookPage.tree.fork", { move: label }), "font-semibold", lines),
            )}
            {now &&
                chip(
                    current.ply,
                    t("bookPage.tree.toNow", { place: now }),
                    "ms-auto bg-wafuu-kin/30 font-semibold",
                    linesOf(now),
                )}
        </div>
    );
}
