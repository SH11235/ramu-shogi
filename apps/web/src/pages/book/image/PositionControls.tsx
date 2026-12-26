import { type Player, positionToBookKey } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { ChoiceGroup } from "@shogi/ui/components/choice-group";
import { CloseIconButton } from "@shogi/ui/components/close-icon-button";
import { PIECE_LABELS } from "@shogi/ui/components/shogi-match/utils/constants";
import {
    Sheet,
    SheetClose,
    SheetContent,
    SheetTitle,
    SheetTrigger,
} from "@shogi/ui/primitives/sheet";
import { Spinner } from "@shogi/ui/primitives/spinner";
import type { ReactNode } from "react";
import { useBookViewer } from "../viewer/context";
import { PieceImage, SideMark, turnLabel } from "./Pieces";
import { handDifferences, handTypes, type Settings, sides } from "./reading";
import type { Result } from "./usePosition";

export const secondary =
    "min-h-10 rounded-md border border-border px-2 text-sm hover:bg-wafuu-washi-warm";
export function EditorSheet({
    label,
    children,
    full = false,
}: {
    label: string;
    children: ReactNode;
    full?: boolean;
}) {
    return (
        <Sheet>
            <SheetTrigger className={cn(secondary, "h-11", "shrink-0")}>{label}</SheetTrigger>
            <SheetContent
                side="bottom"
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
    const { matches, key } = result;
    if (matches.length < 2) return null;
    const diff = handDifferences(matches);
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
                                {PIECE_LABELS[type]}
                                <span className="font-mono">{hands[side][type] ?? 0}</span>
                            </span>
                        ))}
                    </button>
                );
            })}
        </fieldset>
    );
}

export function Hands({ result, change }: Props) {
    const {
        position: { hands },
        remaining,
    } = result;
    const missing = handTypes
        .filter((type) => remaining[type] > 0)
        .map((type) => PIECE_LABELS[type] + remaining[type])
        .join(" ");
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
                    className="flex items-center justify-between border-b border-border"
                    key={type}
                >
                    {sides.map((side) => {
                        const count = hands[side][type] ?? 0;
                        const name = t("match.handPieces.ownedPieceLabel", {
                            side: t(side === "sente" ? "common.senteLabel" : "common.goteLabel"),
                            piece: PIECE_LABELS[type],
                        });
                        const button = (step: number, label: string) => (
                            <button
                                type="button"
                                className="size-10 rounded-md text-base enabled:hover:bg-wafuu-washi-warm disabled:opacity-35"
                                aria-label={`${name} ${label}`}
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
            {missing && (
                <p className="py-2 text-xs text-wafuu-sumi-light">
                    {t("bookPage.image.missing")}: <span className="font-mono">{missing}</span>
                </p>
            )}
        </div>
    );
}

function message({ problem, extra, failed, known }: Result) {
    if (problem?.kind === "duplicateKing")
        return t("bookPage.image.duplicateKing", { n: problem.squares.length });
    if (problem?.kind === "missingKing")
        return t(
            problem.piece === "K" ? "bookPage.image.missingSente" : "bookPage.image.missingGote",
        );
    if (extra.length)
        return `${t("bookPage.image.extra")}: ${extra.map((type) => PIECE_LABELS[type]).join(" ")}`;
    if (problem?.kind === "deadPiece") return t("bookPage.image.deadPiece");
    if (problem?.kind === "doublePawn") return t("bookPage.image.doublePawn");
    if (failed) return t("bookPage.image.failure");
    return t(known ? "bookPage.image.known" : "bookPage.image.unknown");
}
export function PositionFooter({
    result,
    from,
    busy = false,
}: {
    result: Result;
    from: "image" | "placed";
    busy?: boolean;
}) {
    const { actions, layout } = useBookViewer();
    const compact = from === "placed" && layout.kind === "phone";
    const { line, loading, failed, retry } = result;
    return (
        <div className={cn("text-center", compact && "-my-1 grid grid-cols-2 items-center gap-2")}>
            <div
                role="status"
                className={cn(
                    "flex min-h-6 items-center justify-center gap-2 text-sm",
                    (!line || failed) && "text-destructive",
                )}
            >
                {loading && line ? (
                    <Spinner size="sm" className="text-wafuu-sumi" />
                ) : (
                    message(result)
                )}
                {failed && line && (
                    <button type="button" className="min-h-10 text-wafuu-ai" onClick={retry}>
                        {t("bookPage.image.retry")}
                    </button>
                )}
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
