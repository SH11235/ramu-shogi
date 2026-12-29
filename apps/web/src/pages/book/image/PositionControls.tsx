import type { Player } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { BookChoice } from "@shogi/ui/components/book/BookChoice";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { sidesWithoutKing } from "@shogi/ui/components/shogi-match/utils/boardUtils";
import { type MoveDisplayNotation, pieceLabel } from "@shogi/ui/notation/moveDisplay";
import { Button } from "@shogi/ui/primitives/button";
import { useEffect, useRef } from "react";
import { useSlow } from "../moves/useShownPosition";
import { useBookViewer } from "../viewer/context";
import { PieceImage, SideMark, turnLabel } from "./Pieces";
import {
    assess,
    type Draft,
    handTypes,
    positionOf,
    type Settings,
    sides,
    squares,
} from "./reading";

type Assessed = ReturnType<typeof assess>;

interface ControlProps {
    settings: Settings;
    change: (value: Partial<Settings>) => void;
}

function Turn({ settings, change }: ControlProps) {
    return (
        <fieldset>
            <legend className="sr-only">{t("bookPage.image.turn")}</legend>
            <BookChoice<Player>
                className="h-11"
                optionClassName="gap-1 px-1"
                value={settings.turn}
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

function Hands({
    settings: { hands },
    change,
    remaining,
}: ControlProps & Pick<Assessed, "remaining">) {
    const notation = useMoveDisplayNotation();
    // 盤に全部ある駒は、持ち駒にならない。
    const types = handTypes.filter(
        (type) => remaining[type] > 0 || sides.some((side) => hands[side][type]),
    );
    if (types.length === 0) return null;
    return (
        <div>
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
            {types.map((type) => (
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
    sente: "bookPage.image.missingSente",
    gote: "bookPage.image.missingGote",
    both: "bookPage.image.missingBoth",
} as const;

/** 盤にも持ち駒にも無い駒。`角2 歩2`。 */
const missingText = ({ remaining }: Assessed, notation: MoveDisplayNotation) =>
    handTypes
        .filter((type) => remaining[type] > 0)
        .map((type) => `${pieceLabel(notation, type)}${remaining[type]}`)
        .join(" ");

/** 開けない理由。開けるなら空。 */
function refusal(
    { problem, extra }: Assessed,
    position: ReturnType<typeof positionOf>,
    notation: MoveDisplayNotation,
) {
    if (problem?.kind === "duplicateKing")
        return t("bookPage.image.duplicateKing", { n: problem.squares.length });
    if (problem?.kind === "missingKing") {
        const missing = sidesWithoutKing(position);
        return t(missingKing[missing.length === 2 ? "both" : missing[0]]);
    }
    if (extra.length)
        return `${t("bookPage.image.extra")}: ${extra.map((type) => pieceLabel(notation, type)).join(" ")}`;
    if (problem?.kind === "deadPiece") return t("bookPage.image.deadPiece");
    // 升の 1 文字目が筋。
    if (problem?.kind === "doublePawn")
        return t("bookPage.image.doublePawn", { file: squares[problem.squares[0]][0] });
    if (problem?.kind === "inCheck") return t("bookPage.image.inCheck", { turn: position.turn });
    return "";
}

interface OpenAsIsProps {
    draft: Draft;
    setDraft: (draft: Draft) => void;
    reverse: () => void;
    /** 画像を読み直している。読み終えるまで、前に読んだ盤は開かせない。 */
    busy: boolean;
    /** 直した盤が定跡にあるかを、まだ確かめている。あれば、手番と持ち駒はその局面のものになる。 */
    checking: boolean;
}

/** 定跡に無い盤を、手番と持ち駒を入れて開く。 */
export function OpenAsIs({ draft, setDraft, reverse, busy, checking }: OpenAsIsProps) {
    const { actions } = useBookViewer();
    const notation = useMoveDisplayNotation();
    const position = positionOf(draft);
    const assessed = assess(draft, position);
    const { line } = assessed;
    const missing = missingText(assessed, notation);
    const wrong =
        refusal(assessed, position, notation) ||
        (missing && `${t("bookPage.image.missing")}: ${missing}`);
    const looking = useSlow(checking) && t("bookPage.image.looking");
    const waits = busy ? t("bookPage.image.reading") : !wrong && looking;
    const form = useRef<HTMLFieldSetElement>(null);
    useEffect(() => {
        // 押したボタンは、この欄と入れ替わりに消える。
        form.current?.focus({ preventScroll: true });
        form.current?.scrollIntoView?.({ block: "nearest" });
    }, []);
    const controls = {
        settings: position,
        change: (settings: Partial<Settings>) =>
            setDraft({ ...draft, manual: { ...draft.manual, ...settings } }),
    };
    return (
        <fieldset
            ref={form}
            tabIndex={-1}
            inert={busy}
            aria-label={t("bookPage.image.openAsIs")}
            className="flex max-w-md flex-col gap-2 py-2 outline-none"
        >
            <Turn {...controls} />
            <Hands {...controls} remaining={assessed.remaining} />
            <p
                className={cn("min-h-5", waits ? "text-xs text-wafuu-sumi-light" : "font-medium")}
                role="status"
            >
                {waits || wrong}
            </p>
            <div className="flex gap-2">
                <Button
                    // 駒が足りなければ、別の局面を開いて検討してしまう。
                    variant={missing ? "outline" : "default"}
                    className="flex-1"
                    disabled={busy || checking || !line}
                    onClick={() =>
                        line &&
                        actions.open(line, "image", { ply: line.startPly, flipped: draft.reversed })
                    }
                >
                    {t(missing ? "bookPage.image.openMissing" : "bookPage.image.open")}
                </Button>
                <Button variant="outline" onClick={reverse}>
                    {t("bookPage.image.reverse")}
                </Button>
            </div>
        </fieldset>
    );
}
