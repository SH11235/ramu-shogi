import { cn } from "@shogi/design-system";
import { FitText } from "./BookText";

/** 別の手を選んで分岐したことを数える。 */
export const BRANCH = { usageAction: "book.branch" };

export interface BookLineMove {
    usi: string;
    name: string;
    loss: number | null;
    added?: boolean;
    /** 候補手に無い、通った手。順位を出さない。 */
    unranked?: boolean;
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
    const long = move.name.length >= 5;
    return (
        <button
            type="button"
            aria-label={move.added ? `${label} ${addedLabel}` : label}
            aria-current={passed && current ? "step" : undefined}
            aria-pressed={passed}
            data-usage-action={passed ? undefined : BRANCH.usageAction}
            onClick={() => onSelect(move.usi)}
            className={cn(
                "relative flex h-10 min-w-10 cursor-pointer flex-col items-center justify-center border-2 border-transparent",
                move.name.length >= 4 ? "text-xs" : "text-sm",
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
            ) : long && !rankLabel ? (
                <span className="w-full leading-4">
                    <FitText>{move.name.slice(0, 3)}</FitText>
                    <FitText>{move.name.slice(3)}</FitText>
                </span>
            ) : (
                <FitText>{move.name}</FitText>
            )}
            {rankLabel && <span className="text-xs font-normal leading-4">{rankLabel}</span>}
        </button>
    );
}

/** 手数・順位ごとの手・残りの数の列。見出しの行も同じ幅にする。 */
export const bookLineColumns = (columns: number, namesPly = false) =>
    `${namesPly ? 48 : 28}px repeat(${columns},minmax(40px,1fr)) 40px`;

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
        /** ボタンの名前。候補手に無い手は順位が null。 */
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
            <span
                className={cn(
                    "whitespace-nowrap text-center text-xs text-wafuu-sumi-light",
                    !namesPly && "font-mono",
                )}
            >
                {namesPly ? labels.ply(ply) : ply}
            </span>
            {visible.map((move, i) => {
                const moved = passedIndex >= columns && i === columns - 1;
                const rank = moved ? passedIndex + 1 : i + 1;
                return (
                    <BookLineCell
                        key={move.usi}
                        move={move}
                        label={labels.move(ply, move.unranked ? null : rank, move.name)}
                        passed={move.usi === passed}
                        current={current}
                        previous={move.usi === previous}
                        addedLabel={labels.added}
                        onSelect={onSelect}
                        rankLabel={moved && !move.unranked ? labels.rank(rank) : undefined}
                    />
                );
            })}
            {more > 0 && (
                <button
                    type="button"
                    aria-label={labels.moreAt(ply, more)}
                    className="col-end-[-1] h-10 w-10 cursor-pointer text-xs text-wafuu-sumi-light"
                    onClick={onMore}
                >
                    {labels.more(more)}
                </button>
            )}
        </div>
    );
}
