import { type Player, positionToBookKey } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { ChoiceGroup } from "@shogi/ui/components/choice-group";
import { CloseIconButton } from "@shogi/ui/components/close-icon-button";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { sidesWithoutKing } from "@shogi/ui/components/shogi-match/utils/boardUtils";
import { type MoveDisplayNotation, pieceLabel } from "@shogi/ui/notation/moveDisplay";
import {
    Sheet,
    SheetClose,
    SheetContent,
    SheetTitle,
    SheetTrigger,
} from "@shogi/ui/primitives/sheet";
import { Spinner } from "@shogi/ui/primitives/spinner";
import type { ComponentProps, ReactNode } from "react";
import { useBookViewer } from "../viewer/context";
import { PieceImage, SideMark, turnLabel } from "./Pieces";
import { handDifferences, handTypes, type Settings, sides, squares } from "./reading";
import type { Result } from "./usePosition";

export const secondary =
    "min-h-10 rounded-md border border-border px-2 text-sm hover:bg-wafuu-washi-warm";
interface EditorSheetProps
    extends Pick<ComponentProps<typeof Sheet>, "open" | "defaultOpen" | "onOpenChange">,
        Pick<ComponentProps<typeof SheetContent>, "onOpenAutoFocus"> {
    label: string;
    children: ReactNode;
    full?: boolean;
}

export function EditorSheet({
    label,
    children,
    full = false,
    onOpenAutoFocus,
    ...state
}: EditorSheetProps) {
    return (
        <Sheet {...state}>
            <SheetTrigger className={cn(secondary, "h-11", "shrink-0")}>{label}</SheetTrigger>
            <SheetContent
                side="bottom"
                onOpenAutoFocus={onOpenAutoFocus}
                className={cn(
                    "flex max-h-svh flex-col gap-2 overflow-auto bg-background p-3 pb-[max(env(safe-area-inset-bottom),1rem)]",
                    full && "top-[calc(2.5rem+1px)]",
                )}
            >
                <div className="flex items-center justify-between">
                    <SheetTitle>{label}</SheetTitle>
                    <SheetClose asChild>
                        <CloseIconButton className="size-10" />
                    </SheetClose>
                </div>
                {children}
            </SheetContent>
        </Sheet>
    );
}

type Props = { result: Result; change: (value: Partial<Settings>) => void };
export function Turn({ result, change }: Props) {
    return (
        <fieldset className="min-w-0 flex-1">
            <legend className="sr-only">{t("bookPage.image.turn")}</legend>
            <ChoiceGroup<Player>
                size="lg"
                layout="fill"
                className="flex-nowrap"
                optionClassName="gap-1 px-1 leading-tight"
                value={result.position.turn}
                onChange={(turn) => change({ turn })}
                options={sides.map((side) => ({
                    value: side,
                    label: (
                        <>
                            <SideMark side={side} />
                            {turnLabel(side)}
                        </>
                    ),
                }))}
            />
        </fieldset>
    );
}

export function Alternatives({ result, change }: Props) {
    const notation = useMoveDisplayNotation();
    const { matches, key } = result;
    if (matches.length < 2) return null;
    const diff = handDifferences(matches);
    // 手番だけの違いは、上の手番の 2 択で選べる。
    if (diff.hands.length === 0) return null;
    return (
        <fieldset className="my-2">
            <legend className="text-xs text-wafuu-sumi-light">{t("bookPage.image.options")}</legend>
            {matches.map(({ turn, hands, board }) => {
                const sfen = positionToBookKey({ turn, hands, board, ply: 1 });
                return (
                    <button
                        type="button"
                        key={sfen}
                        className="flex min-h-10 w-full flex-wrap items-center gap-2 border-b border-border text-sm hover:bg-wafuu-washi-warm aria-pressed:bg-wafuu-washi-warm"
                        aria-pressed={sfen === key}
                        onClick={() => change({ turn, hands })}
                    >
                        {diff.turn && turnLabel(turn)}
                        {diff.hands.map(({ side, type }) => (
                            <span key={side + type}>
                                <SideMark side={side} />
                                {pieceLabel(notation, type)}
                                <span className="font-mono">{hands[side][type] ?? 0}</span>
                            </span>
                        ))}
                    </button>
                );
            })}
        </fieldset>
    );
}

export type HandType = (typeof handTypes)[number];

/** 持ち駒の `type` を増やすボタンへ移る。隠れていれば、その行まで送られる。 */
export const focusHand = (type: HandType) =>
    document.querySelector<HTMLElement>(`[data-add-hand="${type}"]`)?.focus();

interface MissingPiecesProps extends Pick<Props, "result"> {
    /** 押したときに、足りない最初の駒を直す所へ移る。 */
    onPress?: (type: HandType) => void;
}

/** 盤にも持ち駒にも無い駒。 */
export function MissingPieces({
    result: { remaining, empty },
    onPress = focusHand,
}: MissingPiecesProps) {
    const notation = useMoveDisplayNotation();
    const missing = handTypes.filter((type) => remaining[type] > 0);
    if (empty || missing.length === 0) return null;
    const pieces = missing.map((type) => `${pieceLabel(notation, type)}${remaining[type]}`);
    return (
        <button
            type="button"
            // 指で押せる大きさまで、見えない所を広げる。
            className="relative cursor-pointer rounded-md text-xs text-wafuu-ai before:absolute before:-inset-2 focus-visible:focus-ring"
            onClick={() => onPress(missing[0])}
        >
            {t("bookPage.image.missing")}: <span className="font-mono">{pieces.join(" ")}</span>
        </button>
    );
}

export function Hands({ result, change }: Props) {
    const notation = useMoveDisplayNotation();
    const {
        position: { hands },
        remaining,
    } = result;
    return (
        <div className="mx-auto max-w-md text-sm">
            <div className="flex h-9 items-center justify-between px-2">
                <span>
                    <SideMark side="sente" />
                    {t("common.senteLabel")}
                </span>
                <span className="text-xs text-wafuu-sumi-light">{t("bookPage.image.hands")}</span>
                <span>
                    <SideMark side="gote" />
                    {t("common.goteLabel")}
                </span>
            </div>
            {handTypes.map((type) => (
                <div
                    className="flex items-center justify-between border-b border-border focus-within:bg-wafuu-washi-warm"
                    key={type}
                >
                    {sides.map((side) => {
                        const count = hands[side][type] ?? 0;
                        const name = t("match.handPieces.ownedPieceLabel", {
                            side: t(side === "sente" ? "common.senteLabel" : "common.goteLabel"),
                            piece: pieceLabel(notation, type),
                        });
                        const button = (step: number, label: string) => (
                            <button
                                type="button"
                                className="size-10 rounded-md text-base enabled:hover:bg-wafuu-washi-warm disabled:opacity-35"
                                aria-label={`${name} ${label}`}
                                data-add-hand={step > 0 ? type : undefined}
                                disabled={step < 0 ? count === 0 : remaining[type] <= 0}
                                onClick={() =>
                                    change({
                                        hands: {
                                            ...hands,
                                            [side]: { ...hands[side], [type]: count + step },
                                        },
                                    })
                                }
                            >
                                {label}
                            </button>
                        );
                        return (
                            <div className="contents" key={side}>
                                {side === "gote" && <PieceImage code={type} />}
                                <div className="flex items-center">
                                    {button(-1, "−")}
                                    <span className="w-5 text-center font-mono">{count}</span>
                                    {button(1, "＋")}
                                </div>
                            </div>
                        );
                    })}
                </div>
            ))}
        </div>
    );
}

const missingKing = {
    image: {
        sente: "bookPage.image.missingSente",
        gote: "bookPage.image.missingGote",
        both: "bookPage.image.missingBoth",
    },
    placed: {
        sente: "bookPage.place.needSente",
        gote: "bookPage.place.needGote",
        both: "bookPage.place.needBoth",
    },
} as const;

function message(
    { problem, extra, failed, known, position }: Result,
    from: keyof typeof missingKing,
    notation: MoveDisplayNotation,
) {
    if (problem?.kind === "duplicateKing")
        return t("bookPage.image.duplicateKing", { n: problem.squares.length });
    if (problem?.kind === "missingKing") {
        const sides = sidesWithoutKing(position);
        return t(missingKing[from][sides.length === 2 ? "both" : sides[0]]);
    }
    if (extra.length)
        return `${t("bookPage.image.extra")}: ${extra.map((type) => pieceLabel(notation, type)).join(" ")}`;
    if (problem?.kind === "deadPiece") return t("bookPage.image.deadPiece");
    if (problem?.kind === "doublePawn") {
        // 升の 1 文字目が筋。
        const file = squares[problem.squares[0]][0];
        return t("bookPage.image.doublePawn", { file });
    }
    if (problem?.kind === "inCheck") return t("bookPage.image.inCheck", { turn: position.turn });
    if (failed) return t("bookPage.image.failure");
    return t(known ? "bookPage.image.known" : "bookPage.image.unknown");
}
interface PositionFooterProps {
    result: Result;
    from: "image" | "placed";
    busy?: boolean;
    onMissing?: MissingPiecesProps["onPress"];
}

export function PositionFooter({ result, from, busy = false, onMissing }: PositionFooterProps) {
    const { actions, layout } = useBookViewer();
    const notation = useMoveDisplayNotation();
    const compact = from === "placed" && layout.kind === "phone";
    const { line, problem, loading, failed, retry } = result;
    // 並べている途中の盤に、まだ玉が無いだけなら、誤りとして見せない。
    const placing = from === "placed" && problem?.kind === "missingKing";
    return (
        <div className={cn("text-center", compact && "-my-1 grid grid-cols-2 items-center gap-2")}>
            <div className="flex min-h-6 flex-wrap items-center justify-center gap-x-3">
                <div
                    role="status"
                    className={cn(
                        "flex items-center justify-center gap-2 text-sm",
                        placing ? "text-wafuu-sumi-light" : (!line || failed) && "text-destructive",
                    )}
                >
                    {loading && line ? (
                        <Spinner size="sm" className="text-wafuu-sumi" />
                    ) : (
                        message(result, from, notation)
                    )}
                    {failed && line && (
                        <button type="button" className="min-h-10 text-wafuu-ai" onClick={retry}>
                            {t("bookPage.image.retry")}
                        </button>
                    )}
                </div>
                {!compact && <MissingPieces result={result} onPress={onMissing} />}
            </div>
            <button
                type="button"
                className={cn(
                    "min-h-11 w-full rounded-md bg-wafuu-shu px-2 text-sm font-medium text-wafuu-shu-fg enabled:hover:brightness-95 disabled:opacity-45",
                    !compact && "mt-1",
                )}
                disabled={!line || loading || busy}
                onClick={() => line && actions.open(line, from, { ply: line.startPly })}
            >
                {t("bookPage.image.open")}
            </button>
        </div>
    );
}
