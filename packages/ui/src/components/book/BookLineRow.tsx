import { cn } from "@shogi/design-system";
import type { MouseEvent } from "react";
import { FitText } from "./BookText";

/** 別の手を選んで分岐したことを数える。 */
export const BRANCH = { usageAction: "book.branch" };

export interface BookLineMove {
    usi: string;
    name: string;
    loss: number | null;
    added?: boolean;
    /** 候補手に無い、通った手。順位の代わりに、そう書く。 */
    unranked?: boolean;
    /** 値の無い手。順位が付かない。 */
    unscored?: boolean;
}

export interface BookLineCellProps {
    move: BookLineMove;
    /** 何手目の何位の手かまで言う、ボタンの名前。 */
    label: string;
    /** 1 行に何手も並べるときの、手の前に書く手数。 */
    ply?: number;
    passed: boolean;
    current: boolean;
    previous: boolean;
    rankLabel?: string;
    addedLabel: string;
    onSelect: (usi: string) => void;
}

/** マウスで押した所にフォーカスが移ると、続けて押した Home・End・Space が、手送りでなくそのボタンに効く。 */
const keepFocus = (event: MouseEvent) => event.preventDefault();

export function BookLineCell({
    move,
    label,
    ply,
    passed,
    current,
    previous,
    rankLabel,
    addedLabel,
    onSelect,
}: BookLineCellProps) {
    // 英字の表記は幅が半分ほどなので、分けずに 1 段で書く。
    const western = /^\+?[A-Z]/.test(move.name);
    const letters = western ? Math.ceil(move.name.length * 0.65) : move.name.length;
    return (
        <button
            type="button"
            aria-label={move.added ? `${label} ${addedLabel}` : label}
            aria-current={passed && current ? "step" : undefined}
            aria-pressed={passed}
            data-usage-action={passed ? undefined : BRANCH.usageAction}
            onMouseDown={keepFocus}
            onClick={() => onSelect(move.usi)}
            className={cn(
                "relative flex h-10 min-w-10 cursor-pointer flex-col items-center justify-center border-2 border-transparent focus-visible:focus-ring-inset",
                letters >= 4 ? "text-xs" : "text-sm",
                !passed && move.loss !== null && move.loss > 30
                    ? "text-wafuu-sumi-light"
                    : "text-wafuu-sumi",
                passed && "border-wafuu-sumi font-bold",
                passed && current && "bg-wafuu-kin",
                previous && !passed && "border-dashed border-wafuu-sumi",
            )}
        >
            {move.added && (
                <span className="absolute right-0 top-0 size-1.5 rounded-full bg-wafuu-sumi" />
            )}
            {ply !== undefined ? (
                <FitText>
                    <span className="pe-1 font-mono text-xs font-normal text-wafuu-sumi-light">
                        {ply}
                    </span>
                    {move.name}
                </FitText>
            ) : letters >= 5 && !western && !rankLabel ? (
                <span className="w-full leading-4">
                    <FitText>{move.name.slice(0, 3)}</FitText>
                    <FitText>{move.name.slice(3)}</FitText>
                </span>
            ) : (
                <FitText>{move.name}</FitText>
            )}
            {rankLabel && (
                <span className="w-full text-xs font-normal leading-4">
                    <FitText>{rankLabel}</FitText>
                </span>
            )}
        </button>
    );
}

/** 手数・順位ごとの手・残りの数の列。見出しの行も同じ幅にする。 */
export const bookLineColumns = (columns: number, namesPly = false) =>
    `${namesPly ? 3.25 : 1.75}rem repeat(${columns},minmax(2.5rem,1fr)) 2.5rem`;

export interface BookLineRowProps {
    ply: number;
    columns: 3 | 4 | 5;
    /** 列の見出しが無い所で、左端を数だけでなく `8手目` と書く。 */
    namesPly?: boolean;
    moves: readonly BookLineMove[];
    passed?: string;
    previous?: string;
    current: boolean;
    onSelect: (usi: string) => void;
    onMore: () => void;
    labels: {
        ply: (n: number) => string;
        rank: (n: number) => string;
        more: (n: number) => string;
        added: string;
        /** 候補手に無い手の、順位の代わり。 */
        unranked: string;
        /** ボタンの名前。候補手に無い手と値の無い手は、順位が null。 */
        move: (ply: number, rank: number | null, name: string) => string;
        moreAt: (ply: number, n: number) => string;
    };
}

export function BookLineRow({
    ply,
    columns,
    namesPly = false,
    moves,
    passed,
    previous,
    current,
    onSelect,
    onMore,
    labels,
}: BookLineRowProps) {
    const passedIndex = moves.findIndex((m) => m.usi === passed);
    const visible = moves.slice(0, columns);
    if (passedIndex >= columns) visible[columns - 1] = moves[passedIndex];
    const more = moves.length - visible.length;
    return (
        <div
            className="grid h-10 items-center text-wafuu-sumi"
            style={{ gridTemplateColumns: bookLineColumns(columns, namesPly) }}
        >
            <span className={cn("text-xs text-wafuu-sumi-light", namesPly ? "px-1" : "font-mono")}>
                <FitText>{namesPly ? labels.ply(ply) : ply}</FitText>
            </span>
            {visible.map((move, i) => {
                const moved = passedIndex >= columns && i === columns - 1;
                const rank =
                    move.unranked || move.unscored ? null : moved ? passedIndex + 1 : i + 1;
                const mark = move.unranked ? labels.unranked : move.unscored ? "—" : undefined;
                return (
                    <BookLineCell
                        key={move.usi}
                        move={move}
                        label={labels.move(ply, rank, move.name)}
                        passed={move.usi === passed}
                        current={current}
                        previous={move.usi === previous}
                        addedLabel={labels.added}
                        onSelect={onSelect}
                        rankLabel={moved && rank !== null ? labels.rank(rank) : mark}
                    />
                );
            })}
            {more > 0 && (
                <button
                    type="button"
                    aria-label={labels.moreAt(ply, more)}
                    className="col-end-[-1] h-10 w-10 cursor-pointer text-xs text-wafuu-sumi-light focus-visible:focus-ring-inset"
                    onMouseDown={keepFocus}
                    onClick={onMore}
                >
                    <FitText>{labels.more(more)}</FitText>
                </button>
            )}
        </div>
    );
}
