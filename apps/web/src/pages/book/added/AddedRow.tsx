import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { BookNoValue, BookScore, FitText } from "@shogi/ui/components/book/BookText";
import { Button } from "@shogi/ui/primitives/button";
import type { ReactNode } from "react";
import { rem } from "../layout";
import { ROW_BUTTON_CLASS } from "../viewer/rowButton";
import { signed } from "../viewer/values";
import type { ListedMove } from "./entries";

export const FILE_HEIGHT = 44;
export const HEADING_HEIGHT = 36;
/** 手の項目の、題の行・手の 1 段・上下の余白と罫線。 */
const TITLE_HEIGHT = 36;
const LINE_HEIGHT = 36;
const PADDING = 9;
const SIDE_PADDING = 12;
/** 手の升のうち、字のほか。手数・字の間・次の手への矢印・左右の余白。 */
const CELL_EXTRA = 38;
const BRANCH_INDENT = 24;

/** 漢字は字の大きさのまま、英数字はその 6 割の幅で数える。 */
const textWidth = (text: string, size = 14) =>
    [...text].reduce((sum, letter) => sum + (letter > "\u00ff" ? size : size * 0.65), 0);

/** 評価値の前に、替える前の値も書くか。 */
const oldValue = ({ status }: ListedMove): number | null => {
    const old = status?.before?.value ?? null;
    return old === status?.value ? null : old;
};

/** 値に添える言葉。検討で読んだ値なら深さ、先の手から決まった値なら、読んで入れた値ではないこと。 */
function valueNote({ step, status }: ListedMove): string | null {
    if (step.value === null || step.value !== status?.value) return t("bookPage.added.fromLater");
    return step.depth > 0 ? t("bookPage.analyze.depth", { n: step.depth }) : null;
}

/** 値を書く所の幅。値の代わりに言葉を書くこともある。添える言葉は値の下に書く。 */
function valueWidth(move: ListedMove): number {
    const old = oldValue(move);
    const value = move.status?.value ?? null;
    if (value === null) return 112;
    const note = valueNote(move);
    const values = textWidth(signed(value)) + (old === null ? 0 : textWidth(signed(old)) + 24);
    return 8 + Math.max(values, note === null ? 0 : textWidth(note, 12));
}

/** `before` は、すぐ左に並ぶ手。 */
type NameOf = (move: ListedMove, before?: ListedMove) => string;

const cellWidths = (path: readonly ListedMove[], nameOf: NameOf) =>
    path.map((move, i) => CELL_EXTRA + textWidth(nameOf(move, path[i - 1])));

/**
 * 分かれた手の並びを始める位置。初めの並びの、同じ手数の手の真下にそろえる。そこから右に手が入らなければ、
 * 分かれたことだけが分かる字下げにする。`width` は手を並べられる幅。
 */
function indentOf(
    [main]: readonly ListedMove[][],
    path: readonly ListedMove[],
    nameOf: NameOf,
    width: number,
): number {
    if (path === main) return 0;
    const before = main.filter(({ step }) => step.ply < path[0].step.ply);
    const indent = cellWidths(before, nameOf).reduce((sum, cell) => sum + cell, 0);
    return indent + cellWidths(path, nameOf)[0] <= width ? indent : BRANCH_INDENT;
}

/** `width` に、並べた順に入れて折り返したときの段の数。 */
function countLines(widths: readonly number[], width: number): number {
    let lines = 1;
    let used = 0;
    for (const cell of widths) {
        if (used > 0 && used + cell > width) {
            lines += 1;
            used = 0;
        }
        used += cell;
    }
    return lines;
}

/** 手の項目の高さ。`width` は欄の幅。手が 1 段に入らなければ折り返す。 */
export function movesHeight(
    paths: readonly ListedMove[][],
    nameOf: NameOf,
    width: number,
    titled = true,
): number {
    const inner = width - 2 * SIDE_PADDING;
    const lines = paths.map((path) => {
        const room = inner - valueWidth(path[path.length - 1]);
        const indent = indentOf(paths, path, nameOf, room);
        return countLines(cellWidths(path, nameOf), room - indent);
    });
    const title = titled ? TITLE_HEIGHT : 0;
    return title + PADDING + LINE_HEIGHT * lines.reduce((sum, n) => sum + n, 0);
}

interface ValueProps {
    move: ListedMove;
    /** 値を調べている。`status` がまだ無い手は、読み込んだ値がそのまま使われるとは限らない。 */
    pending: boolean;
    /** 評価値を先の手から決められず、書き出すまで分からない。 */
    skipped: boolean;
}

function Value({ move, pending, skipped }: ValueProps) {
    const { status } = move;
    if (!status && pending) return null;
    const value = status?.value ?? null;
    if (value === null) {
        return skipped ? (
            <span className="text-xs text-wafuu-sumi-light">
                {t("bookPage.added.settledOnExport")}
            </span>
        ) : (
            <BookNoValue label={t("bookPage.moves.noValue")} />
        );
    }
    const old = oldValue(move);
    const note = valueNote(move);
    return (
        <span className="flex flex-col items-end whitespace-nowrap">
            <span className="leading-4">
                {old !== null && (
                    <span className="font-mono text-wafuu-sumi-light">{signed(old)} → </span>
                )}
                <BookScore value={value} />
            </span>
            {note !== null && (
                <span className="text-xs leading-4 text-wafuu-sumi-light">{note}</span>
            )}
        </span>
    );
}

interface MovesRowProps extends Omit<ValueProps, "move"> {
    /** `角換わり ☖3二金 の次`。どこの局面で足した手か。null なら、題の行を出さない。 */
    title: string | null;
    paths: readonly ListedMove[][];
    /** 欄の幅。 */
    width: number;
    nameOf: NameOf;
    isCurrent: (move: ListedMove) => boolean;
    locked: boolean;
    onOpen: (move: ListedMove) => void;
    /** 項目の手を全部取り消す。ファイルの中の手では省く。 */
    onUndo?: () => void;
}

/** 続けて足した手の 1 項目。手を押すと、その手を指した局面へ移る。 */
export function MovesRow({
    title,
    paths,
    width,
    pending,
    skipped,
    nameOf,
    isCurrent,
    locked,
    onOpen,
    onUndo,
}: MovesRowProps) {
    const [first] = paths[0];
    const outside = first.status?.connected === false;
    const count = paths.flat().length;
    return (
        <div
            className={cn(
                "flex h-full flex-col border-b border-border px-3 text-sm text-wafuu-sumi",
                title === null && "justify-center",
            )}
        >
            {title !== null && (
                <div
                    className="flex shrink-0 items-center justify-between gap-3 pt-1"
                    style={{ height: rem(TITLE_HEIGHT) }}
                >
                    <span className="min-w-0 truncate text-xs text-wafuu-sumi-light">
                        {outside ? `${title} ${t("bookPage.added.disconnected")}` : title}
                    </span>
                    {onUndo && (
                        <UndoButton
                            what={paths
                                .flatMap((path) => path.map((move, i) => nameOf(move, path[i - 1])))
                                .join(" ")}
                            label={
                                count > 1
                                    ? t("bookPage.added.undoAll", { n: count })
                                    : t("bookPage.added.undo")
                            }
                            locked={locked}
                            onPress={onUndo}
                        />
                    )}
                </div>
            )}
            {paths.map((path) => {
                const last = path[path.length - 1];
                const widths = cellWidths(path, nameOf);
                const room = width - 2 * SIDE_PADDING - valueWidth(last);
                return (
                    <div
                        key={`${path[0].step.sfen} ${path[0].step.usi}`}
                        className="flex items-end"
                        style={{ paddingInlineStart: rem(indentOf(paths, path, nameOf, room)) }}
                    >
                        <span className="flex min-w-0 flex-1 flex-wrap">
                            {path.map((move, i) => (
                                <MoveCell
                                    key={`${move.step.sfen} ${move.step.usi}`}
                                    width={widths[i]}
                                    ply={move.step.ply + 1}
                                    name={nameOf(move, path[i - 1])}
                                    current={isCurrent(move)}
                                    leads={move !== last}
                                    onOpen={() => onOpen(move)}
                                />
                            ))}
                        </span>
                        <span
                            className="flex shrink-0 items-center justify-end"
                            style={{ width: rem(valueWidth(last)), height: rem(LINE_HEIGHT) }}
                        >
                            <Value move={last} pending={pending} skipped={skipped} />
                        </span>
                    </div>
                );
            })}
        </div>
    );
}

interface MoveCellProps {
    width: number;
    ply: number;
    name: string;
    current: boolean;
    /** 次の手へ続く。 */
    leads: boolean;
    onOpen: () => void;
}

function MoveCell({ width, ply, name, current, leads, onOpen }: MoveCellProps) {
    return (
        <span className="flex items-center" style={{ width: rem(width), height: rem(LINE_HEIGHT) }}>
            <button
                type="button"
                aria-label={t("bookPage.line.move", { n: ply, move: name })}
                aria-current={current ? "true" : undefined}
                className={cn(
                    "flex h-8 min-w-0 flex-1 cursor-pointer items-center gap-1 rounded-md px-1 text-left focus-visible:focus-ring-inset",
                    current
                        ? "bg-wafuu-kin/30 ring-1 ring-inset ring-wafuu-kin"
                        : "[@media(hover:hover)]:hover:bg-muted/60",
                )}
                onClick={onOpen}
            >
                <span className="shrink-0 font-mono text-xs text-wafuu-sumi-light">{ply}</span>
                <FitText align="start">
                    <span className="font-medium">{name}</span>
                </FitText>
            </button>
            <span aria-hidden="true" className="w-3 shrink-0 text-xs text-wafuu-sumi-light">
                {leads && "→"}
            </span>
        </span>
    );
}

interface UndoButtonProps {
    /** 何を取り消すか、何を戻すか。読み上げる名前に付ける。 */
    what: string;
    label: string;
    locked: boolean;
    onPress: () => void;
}

function UndoButton({ what, label, locked, onPress }: UndoButtonProps) {
    return (
        <Button
            variant="outline"
            className={cn(ROW_BUTTON_CLASS, "shrink-0")}
            aria-label={`${what} ${label}`}
            disabled={locked}
            onClick={onPress}
        >
            <FitText>{label}</FitText>
        </Button>
    );
}

/** 足した手と、替えた値の見出し。 */
export function KindHeading({ children }: { children: ReactNode }) {
    return (
        <h3 className="flex h-full items-center border-b border-border bg-wafuu-washi px-3 text-sm font-semibold text-wafuu-sumi">
            {children}
        </h3>
    );
}

interface FileRowProps {
    count: number;
    locked: boolean;
    onUndo: () => void;
}

/** ファイルから読み込んだ手の見出し。 */
export function FileRow({ count, locked, onUndo }: FileRowProps) {
    const title = t("bookPage.added.file", { n: count });
    return (
        <div className="flex h-full items-center justify-between gap-3 border-b border-border px-3 text-sm text-wafuu-sumi">
            <span className="min-w-0 truncate font-medium">{title}</span>
            <UndoButton
                what={title}
                label={t("bookPage.added.undo")}
                locked={locked}
                onPress={onUndo}
            />
        </div>
    );
}

interface RemovedRowProps {
    message: string;
    locked: boolean;
    onRestore: () => void;
}

/** 取り消した手があった所。 */
export function RemovedRow({ message, locked, onRestore }: RemovedRowProps) {
    return (
        <div className="flex h-full items-center justify-between gap-3 border-b border-border px-3 text-sm text-wafuu-sumi-light">
            <span className="min-w-0 truncate">{message}</span>
            <UndoButton
                what={message}
                label={t("bookPage.added.restore")}
                locked={locked}
                onPress={onRestore}
            />
        </div>
    );
}
