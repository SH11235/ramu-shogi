import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { lookHandlers } from "@shogi/ui/components/book/lookHandlers";
import { textWidth } from "@shogi/ui/components/book/textWidth";
import { ChevronIcon } from "@shogi/ui/components/chevron-icon";
import { Button } from "@shogi/ui/primitives/button";
import type { ReactNode } from "react";
import { rem } from "../layout";
import { ROW_BUTTON_CLASS } from "../viewer/rowButton";
import { signed } from "../viewer/values";
import type { RowActions, RowPut, RowSource, RowUndo } from "./adding";
import { usePressed } from "./usePressed";

type Ahead = Exclude<RowSource, string>;

/** 入る値は、すぐ左の今の読みと同じなら書かない。 */
function putText(put: RowPut): string {
    if (put.kind === "revise") return t("bookPage.analyze.revise");
    const { steps, lands } = put;
    const n = steps.length;
    return lands === null || lands === steps[n - 1].value
        ? t("bookPage.analyze.add", { n })
        : t("bookPage.analyze.addAs", { value: signed(lands), n });
}

const sourceShort = () => t("bookPage.analyze.readAhead");

const sourceText = ({ ply }: Ahead) =>
    ply === null ? sourceShort() : t("bookPage.analyze.readAt", { n: ply });

const undoText = ({ count: n }: RowUndo) => t("bookPage.added.undo", { n });

/** 行の右端の、ボタン 1 つの幅。長い字のときだけ、これより広くする。 */
const WIDTH = 92;
const SLIM_WIDTH = 56;
/** ボタンの左右の余白と枠、2 つ並べるときの間。 */
const PAD = 14;
const SLIM_PAD = 6;
const GAP = 4;
const LETTER = 12;
/** 移る先があることを示す印。絵の両脇の空きは、字と縁に重ねて詰める。 */
const CHEVRON = 12;

/** 行に、ボタンをどう収めるか。 */
export interface RowFit {
    /** 列を詰めた、狭い行。 */
    slim: boolean;
    /** ボタンに使える幅。 */
    room: number;
}

/** 移るボタンの、手数まで書くときの幅。9 手目と 10 手目で、幅も書き方も分けないように、2 桁より短くは数えない。 */
function sourceWidth({ ply }: Ahead, slim: boolean): number {
    const text = slim || ply === null ? sourceShort() : sourceText({ ply: Math.max(ply, 10) });
    return textWidth(text, LETTER) + SLIM_PAD + CHEVRON;
}

/** 移るボタンに書く字。手数を書くと 2 段になる行では、手数を省く。 */
const fittingSource = (source: Ahead, { slim, room }: RowFit) =>
    slim || sourceWidth(source, slim) > room ? sourceShort() : sourceText(source);

/** 値を替えるのと取り消すのを、並べて出すか。狭い行では、取り消す方だけにする。 */
const isPair = ({ put, undo }: RowActions, { slim }: RowFit) => !slim && !!put && !!undo;

/** 行の右端に置く物の幅。何も置かなければ 0。 */
export function actionsWidth(actions: RowActions, fit: RowFit): number {
    const { put, undo, source } = actions;
    const { slim } = fit;
    const widthOf = (text: string) => textWidth(text, LETTER) + (slim ? SLIM_PAD : PAD);
    const least = slim ? SLIM_WIDTH : WIDTH;
    if (isPair(actions, fit) && put && undo) {
        return Math.max(least, widthOf(putText(put)) + GAP + widthOf(undoText(undo)));
    }
    if (undo) return Math.max(least, widthOf(undoText(undo)));
    if (put) return Math.max(least, widthOf(putText(put)));
    if (source === null) return 0;
    if (source === "repetition") return least;
    // 手数を省く行でも、書いたときの幅を返し、余りは行に詰めさせる。押している間に省くことになっても、指の下で縮まない。
    return Math.max(least, sourceWidth(source, slim));
}

const ADD = { usageAction: "book.add" };

interface PressButtonProps<T> {
    now: T;
    /** 押した内容と、続けて押した回数。 */
    onPress: (pressed: T, count: number) => void;
    label: (shown: T) => string;
    className?: string;
    /** 並ぶボタンの中で、いちばん先に目が行くようにする。 */
    strong?: boolean;
    usageAction?: string;
    busy: boolean;
    locked: boolean;
    onLook: (looking: boolean) => void;
    children: (shown: T) => ReactNode;
}

/** 中身の替わり続けるボタン。押し下げてから離すまでは、押したときの中身のままにする。 */
function PressButton<T>(props: PressButtonProps<T>) {
    const { now, onPress, label, className, strong = false, busy, locked, children } = props;
    const { shown, handlers } = usePressed(now, {
        locked,
        onPress: (pressed, count) => !busy && onPress(pressed, count),
    });
    const look = lookHandlers(props.onLook);
    return (
        <Button
            variant={strong ? "outline" : "ghost"}
            className={cn(
                ROW_BUTTON_CLASS,
                // 幅に入らない言語では、2 段に書く。
                "w-auto min-w-0 leading-tight break-keep whitespace-normal wrap-anywhere",
                strong ? "font-semibold" : "font-normal",
                className,
            )}
            aria-label={label(shown)}
            data-usage-action={props.usageAction}
            // 足している間に使えなくすると、キーで押したときにフォーカスを失う。
            aria-busy={busy}
            aria-disabled={locked || undefined}
            {...look}
            {...handlers}
            onPointerLeave={(event) => {
                look.onPointerLeave(event);
                handlers.onPointerLeave(event);
            }}
        >
            {children(shown)}
        </Button>
    );
}

interface RowButtonsProps extends Pick<PressButtonProps<unknown>, "busy" | "onLook"> {
    actions: RowActions;
    /** 行の手。 */
    move: string;
    fit: RowFit;
    /** 今の読みで最善の手。 */
    best: boolean;
    /** 行が動いているか、動いたばかりなので、押しても受け付けない。 */
    locked: boolean;
    onPut: (put: RowPut) => void;
    onUndo: (undo: RowUndo) => void;
    /** 値を決めている先の手がある局面へ移る。 */
    onSource: () => void;
}

/** 定跡を変えるボタンの地。ほかの局面へ移るだけの物には付けない。 */
const FILLED_CLASS = "bg-wafuu-washi-warm/60";

/**
 * 行の手を定跡に足す・値を替えるボタンと、取り消すボタン。値が先の手から決まる行では、その手を読む局面へ移るボタン。
 * 読みが進んでも取り消すボタンが動かないように、右端に置く。
 */
export function RowButtons(props: RowButtonsProps) {
    const { actions, move, fit, best, onPut, onUndo, onSource, ...shared } = props;
    const { put, undo, source } = actions;
    const pair = isPair(actions, fit);
    const pads = fit.slim || pair ? "px-0.5" : "px-1.5";
    return (
        <span className="flex w-full items-center" style={{ gap: rem(GAP) }}>
            {put && (!undo || pair) && (
                <PressButton
                    {...shared}
                    now={put}
                    strong={best}
                    // 並べて幅が足りなければ、取り消す方の字を 2 段にする。
                    className={cn("flex-auto", pair && "shrink-0", pads, !best && FILLED_CLASS)}
                    label={(shown) => `${move} ${putText(shown)}`}
                    usageAction={ADD.usageAction}
                    onPress={onPut}
                >
                    {putText}
                </PressButton>
            )}
            {undo && (
                <PressButton
                    {...shared}
                    now={undo}
                    className={cn("flex-auto", pads, FILLED_CLASS)}
                    label={(shown) => `${move} ${undoText(shown)}`}
                    // 2 度続けて押したときに、足したばかりの手を取り消さない。
                    onPress={(pressed, count) => count <= 1 && onUndo(pressed)}
                >
                    {undoText}
                </PressButton>
            )}
            {!put && !undo && source === "repetition" && (
                <span className="flex-1 text-center text-xs">{t("bookPage.moves.repetition")}</span>
            )}
            {!put && !undo && source !== null && source !== "repetition" && (
                <PressButton
                    {...shared}
                    now={source}
                    className="flex-1 gap-0 px-0.5 text-wafuu-sumi-light"
                    label={(shown) => `${move} ${sourceText(shown)}`}
                    onPress={onSource}
                >
                    {(shown) => (
                        <>
                            {fittingSource(shown, fit)}
                            <ChevronIcon className="-mx-0.5 -rotate-90" />
                        </>
                    )}
                </PressButton>
            )}
        </span>
    );
}
