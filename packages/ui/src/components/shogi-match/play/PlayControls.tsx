/**
 * 対局画面の、盤のまわりの小さな部品（手番の表示、対局中・一時停止中の操作、局面編集の欄）。
 * PC・スマホのレイアウトで共用する。
 */

import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement, ReactNode, RefObject } from "react";
import { useEffect, useEffectEvent, useRef } from "react";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "../../alert-dialog";
import { Button } from "../../button";
import { ChoiceGroup } from "../../choice-group";
import { PassButton } from "../components/PassButton";
import { PlayerIcon } from "../components/PlayerIcon";
import { SoundToggle } from "../components/SoundToggle";
import { useMatchSettings } from "../contexts/MatchSettingsContext";
import { useMatchState } from "../contexts/MatchStateContext";
import { useShogiMatchConfig } from "../ShogiMatchContext";
import type { Message } from "../types";
import { sidesWithoutKing } from "../utils/boardUtils";
import { PlayLastMoveText, useShownLastMove } from "./PlayLastMove";
import { PieceBoxButton, PieceBoxStatus } from "./PlayPieceBox";
import { PLAY_HEADING, PLAY_OUTLINE_BUTTON, PLAY_PRIMARY_BUTTON } from "./playStyles";

const MESSAGE_STYLES: Record<Message["type"], string> = {
    error: "text-destructive",
    warning: "text-status-warning",
    success: "text-status-success",
};

/** 対局画面では、硬い言い回しをやさしい言葉に言い換える。 */

/**
 * 進み具合（設定 → 対局 → 終局など）が変わったら、その画面の見出しへフォーカスを移す。
 * 「対局開始」や投了の確認のように、押したボタンが画面から消える操作のあとに、キーボードや
 * 読み上げの利用者が現在地を失わないようにする。返す ref を、レイアウトの外側の要素に付ける。
 */
export function usePlayPhaseFocus<T extends HTMLElement>(phase: string): RefObject<T | null> {
    const rootRef = useRef<T>(null);
    const previousPhase = useRef(phase);
    useEffect(() => {
        if (previousPhase.current === phase) return;
        previousPhase.current = phase;
        rootRef.current
            ?.querySelector<HTMLElement>("[data-play-heading]")
            ?.focus({ preventScroll: true });
    }, [phase]);
    return rootRef;
}

/** エラーなどの知らせ。盤の列を横に広げないよう、幅の計算には加えず列の幅で折り返す。 */
export function PlayMessage({ className }: { className?: string }): ReactElement | null {
    const { message } = useMatchState();
    if (!message) return null;
    return (
        <p
            role={message.type === "error" ? "alert" : "status"}
            className={cn(
                "w-0 min-w-full whitespace-pre-line break-words text-center text-sm",
                MESSAGE_STYLES[message.type],
                className,
            )}
        >
            {message.code === "illegalMove"
                ? t("match.playControls.illegalDestination")
                : message.text}
        </p>
    );
}

/** いまどちらの番か。人 対 AI のときは「あなたの番」「相手が考えています」と書く。 */
export function PlayTurnStatus({
    plies = "count",
    className,
}: {
    /**
     * 手数の出し方。`lastMove` は対局中、手数の代わりに直前の手（「2 ☖3四歩」）を出す（PC）。
     * `none` は出さない（スマホ。直前の手と開始局面の印は手番の行の札に出す）。
     */
    plies?: "count" | "lastMove" | "none";
    className?: string;
}): ReactElement {
    const { play } = useShogiMatchConfig();
    const { position, sides, moves } = useMatchState();
    const lastMove = useShownLastMove();
    const phase = play?.phase;
    const turnIsHuman = sides[position.turn].role === "human";
    const isVsAi = (sides.sente.role === "human") !== (sides.gote.role === "human");
    const sideName = position.turn === "sente" ? t("common.senteLabel") : t("common.goteLabel");

    let text: string;
    let tone: "mine" | "theirs" | "plain" = "plain";
    const checkText = play?.inCheck ? t("match.playControls.checkStatus") : null;
    if (phase === "paused") {
        text = t("match.playControls.pausedStatus");
    } else if (phase === "finished") {
        text = t("match.playControls.endedStatus");
    } else if (phase !== "playing") {
        text = "";
    } else if (isVsAi) {
        text = turnIsHuman
            ? t("match.playControls.yourTurnStatus")
            : t("match.playControls.opponentThinkingStatus");
        tone = turnIsHuman ? "mine" : "theirs";
    } else {
        text = t("match.playControls.sideTurnStatus", { side: sideName });
    }

    return (
        // 1 行に保つ。幅が足りないときは、手番の文と知らせの後ろを切り、隣の時計に重ねない。
        <output
            className={cn(
                "flex min-h-7 min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap text-sm font-semibold",
                tone === "mine"
                    ? "text-wafuu-shu"
                    : tone === "theirs"
                      ? "text-wafuu-sumi-light"
                      : "text-wafuu-sumi",
                className,
            )}
        >
            {/* 切るときも頭の 1 文字と「…」は残し、誰の番かを行から読めるようにする。 */}
            <span className="min-w-6 truncate">{text}</span>
            {play?.startNotice && (
                <span className="min-w-0 truncate text-xs font-normal text-wafuu-sumi-light">
                    {play.startNotice}
                </span>
            )}
            {checkText && (
                <span className="shrink-0 whitespace-nowrap rounded bg-wafuu-shu px-1.5 py-0.5 text-xs font-semibold text-wafuu-shu-fg">
                    {checkText}
                </span>
            )}
            {phase === "playing" || phase === "paused" || phase === "finished" ? (
                plies === "lastMove" && phase !== "finished" && lastMove ? (
                    <PlayLastMoveText move={lastMove} className="shrink-0" />
                ) : plies === "none" ? null : (
                    <span className="shrink-0 whitespace-nowrap text-xs font-normal tabular-nums text-wafuu-sumi-light">
                        {moves.length === 0
                            ? t("match.playControls.initialPositionLabel")
                            : t("match.playControls.movesPlayedLabel", { count: moves.length })}
                    </span>
                )
            ) : null}
        </output>
    );
}

export function ConfirmButton({
    label,
    title,
    description,
    actionLabel,
    onConfirm,
    onOpenChange,
    className,
}: {
    label: string;
    title: string;
    description: string;
    actionLabel: string;
    onConfirm: () => void;
    onOpenChange?: (open: boolean) => void;
    className?: string;
}): ReactElement {
    // 開いたまま外されると（幅が変わって並びが入れ替わるなど）閉じた知らせが来ないので、外れるときに知らせる。
    const notifyClosed = useEffectEvent(() => onOpenChange?.(false));
    useEffect(() => () => notifyClosed(), []);
    return (
        <AlertDialog onOpenChange={onOpenChange}>
            <AlertDialogTrigger asChild>
                <Button
                    type="button"
                    variant="outline"
                    className={cn(PLAY_OUTLINE_BUTTON, className)}
                >
                    {label}
                </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{title}</AlertDialogTitle>
                    <AlertDialogDescription>{description}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>{t("common.dismissButton")}</AlertDialogCancel>
                    <AlertDialogAction onClick={onConfirm}>{actionLabel}</AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}

/**
 * 対局中・一時停止中の操作（待った・投了・一時停止／再開・やめる）。
 *
 * 並びは対局中も一時停止中も同じ: 左に続ける操作、右端に取り返しのつかない操作（投了・やめる）。
 */
export function PlayMatchActions({
    compact = false,
    extra,
    className,
}: {
    /** スマホ向けに、ボタンを等幅で 1 段に並べる */
    compact?: boolean;
    /** 「待った」の隣に足す操作（スマホのヒントのボタン） */
    extra?: ReactNode;
    className?: string;
}): ReactElement | null {
    const { play } = useShogiMatchConfig();
    const {
        moves,
        sides,
        position,
        handleUndo,
        handleResign,
        pauseAutoPlay,
        shouldRenderPassButton,
        canMakePassMove,
        passButtonDisabledReason,
        handlePassMove,
        shouldShowPassConfirm,
    } = useMatchState();
    const { timeSettings } = useMatchSettings();
    if (!play) return null;
    const bothEngines = sides.sente.role === "engine" && sides.gote.role === "engine";
    const bothHumans = sides.sente.role === "human" && sides.gote.role === "human";
    // 一時停止が役に立つのは、人の時計が動いている対局（離れても時間切れにしない）と、AI 同士の対局
    // （止めて局面を見る）だけ。人の時間が無制限なら止めても得るものが無く、ヒントの「止める」と紛れる。
    const canPause =
        bothEngines ||
        (["sente", "gote"] as const).some(
            (side) => sides[side].role === "human" && timeSettings[side].enabled,
        );
    // 待ったは「自分の指した手」を取り消す操作。自分がまだ指していない（相手の初手だけ）なら使えない。
    // 数えるのは、この対局で指した手だけ（引き継いだ棋譜の手は戻さない）。
    const playedMoves = moves.length - play.startPly;
    const hasOwnMove = bothHumans ? playedMoves >= 1 : playedMoves >= 2;
    const canUndo = hasOwnMove && !bothEngines && sides[position.turn].role === "human";
    // スマホでは等幅で 1 段に収める（狭い幅で投了だけ 2 段目に落ちないように）。
    const itemClass = compact ? "flex-1 px-2" : "";
    // 文字を大きくする設定で 1 行に入らなければ折り返し、画面を横に広げない。
    const rowClass = cn("flex w-full flex-wrap items-center gap-2", className);

    if (play.phase === "paused") {
        return (
            <div className={rowClass}>
                <Button
                    data-usage-action="play.resume"
                    type="button"
                    className={cn("min-h-10", PLAY_PRIMARY_BUTTON, itemClass)}
                    onClick={() => void play.startMatch()}
                >
                    {t("match.playControls.resumeButton")}
                </Button>
                <ConfirmButton
                    label={t("match.playControls.quitButton")}
                    title={t("match.playControls.quitTitle")}
                    description={t(
                        play.saved
                            ? "match.playControls.quitSavedDescription"
                            : "match.playControls.quitDescription",
                    )}
                    actionLabel={t("common.cancelButton")}
                    onConfirm={play.newGame}
                    onOpenChange={play.setQuitConfirmOpen}
                    // 止めている間の選択肢はこの 2 つだけなので、離さずに並べる（投了のように右端へ寄せない）。
                    className={itemClass}
                />
            </div>
        );
    }
    if (play.phase !== "playing") return null;

    // ヒントの「読みを止める」も 1 段に収める。パスと一時停止が両方あるときだけ、さらに詰める。
    const hasPass = shouldRenderPassButton && position.passRights != null;
    const crowded = compact && Boolean(extra) && (canPause || hasPass);
    return (
        <div
            className={cn(
                rowClass,
                crowded &&
                    (canPause && hasPass
                        ? "max-[419px]:gap-1 max-[419px]:[&_button]:px-0.5 max-[419px]:[&_button]:text-xs"
                        : "max-[359px]:[&_button]:px-1 max-[359px]:[&_button]:text-xs"),
            )}
        >
            {!bothEngines && (
                <Button
                    data-usage-action="play.undo"
                    type="button"
                    variant="outline"
                    className={cn(PLAY_OUTLINE_BUTTON, itemClass)}
                    onClick={handleUndo}
                    disabled={!canUndo}
                >
                    {t("match.playControls.undoButton")}
                </Button>
            )}
            {extra}
            {shouldRenderPassButton && position.passRights && (
                <PassButton
                    canPass={canMakePassMove}
                    disabledReason={passButtonDisabledReason}
                    onPass={handlePassMove}
                    remainingPassRights={position.passRights[position.turn]}
                    showConfirmDialog={shouldShowPassConfirm}
                    compact={compact}
                    className={crowded ? "max-[419px]:h-10 max-[419px]:min-w-10" : undefined}
                />
            )}
            {canPause && (
                <Button
                    data-usage-action="play.pause"
                    type="button"
                    variant="outline"
                    className={cn(PLAY_OUTLINE_BUTTON, itemClass)}
                    onClick={pauseAutoPlay}
                >
                    {t("match.playControls.pauseButton")}
                </Button>
            )}
            {!bothEngines && (
                <ConfirmButton
                    label={t("match.playControls.resignButton")}
                    title={t("match.playControls.resignTitle")}
                    description={t("match.playControls.resignDescription")}
                    actionLabel={t("match.playControls.resignConfirmButton")}
                    onConfirm={handleResign}
                    className={cn(
                        itemClass,
                        compact
                            ? "ml-2 border-destructive/40 text-destructive hover:text-destructive"
                            : "ml-auto",
                    )}
                />
            )}
        </div>
    );
}

const FLIP_SIZE_CLASS = {
    md: { button: "h-8 w-8", icon: "h-[18px] w-[18px]" },
    lg: { button: "h-9 w-9", icon: "h-[22px] w-[22px]" },
} as const;

/**
 * 盤の横の操作（盤の向きと着手音）。どの対局の組み合わせでも同じ 2 つを同じ大きさで置く
 * （組み合わせや段階でボタンが出たり消えたりすると、どこへ行ったか分からなくなる）。
 */
export function PlayBoardTools({
    className,
    size = "md",
}: {
    className?: string;
    size?: "md" | "lg";
}): ReactElement {
    const { flipBoard, onFlipBoardChange } = useMatchState();
    const flipSize = FLIP_SIZE_CLASS[size];
    return (
        <div className={cn("flex shrink-0 items-center gap-1", className)}>
            <button
                data-usage-action="play.flip_board"
                type="button"
                onClick={() => onFlipBoardChange(!flipBoard)}
                aria-pressed={flipBoard}
                aria-label={t("match.playControls.flipBoardButton")}
                title={t("match.playControls.flipBoardButton")}
                className={cn(
                    "flex shrink-0 items-center justify-center rounded-md border border-border text-wafuu-sumi transition-colors hover:bg-wafuu-washi-warm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    flipSize.button,
                    flipBoard ? "bg-wafuu-kin/20" : "bg-card",
                )}
            >
                <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className={flipSize.icon}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                >
                    <path d="M7 4v16" />
                    <path d="m3 8 4-4 4 4" />
                    <path d="M17 20V4" />
                    <path d="m21 16-4 4-4-4" />
                </svg>
            </button>
            <SoundToggle size={size} />
        </div>
    );
}

/** 開始局面の編集中に出す欄（編集を終える操作と、短い説明）。 */
export function PlayPositionEditorPanel({
    className,
    hideHeading = false,
    stickyPrimary = false,
}: {
    className?: string;
    /** 見出しを出さない（スマホでは、盤の上に見出しを置く） */
    hideHeading?: boolean;
    /**
     * 「先に指す人」と「この局面に決める」を画面の下端に留める（スマホ）。見出しと説明は出さず、
     * 編集の知らせは留める欄の先頭に出す。
     */
    stickyPrimary?: boolean;
}): ReactElement {
    const { play } = useShogiMatchConfig();
    const { sides, position } = useMatchState();
    // 人 対 人では、どちらも「あなた」になるので、名前は出さず先手・後手の印だけで示す。
    const bothHumans = sides.sente.role === "human" && sides.gote.role === "human";
    // 玉の無い側がある局面では対局できないので、同じ場所の主な操作を研究ノートに替える。
    // 両方の玉が無い局面は、研究ノートにもできない。
    const kinglessSides = sidesWithoutKing(position);
    const playable = kinglessSides.length === 0;
    const openStudy = play?.openStudy ?? null;
    const studyIsPrimary = !playable && openStudy !== null;
    const primaryClass = cn(
        "h-auto min-h-12 flex-1 py-1 text-base font-semibold",
        !playable && "flex-col gap-0.5 whitespace-normal px-3 leading-tight",
        PLAY_PRIMARY_BUTTON,
    );
    const primaryButton = (
        <Button
            type="button"
            size="lg"
            className={primaryClass}
            disabled={!playable && (!studyIsPrimary || kinglessSides.length === 2)}
            onClick={() => (studyIsPrimary ? openStudy() : play?.closePositionEditor())}
        >
            {t(
                studyIsPrimary
                    ? "match.playControls.openInStudyButton"
                    : "match.playControls.confirmPositionButton",
            )}
            {!playable && (
                <span className="text-xs font-normal">
                    {t("match.pieceBox.kinglessNote", {
                        side: kinglessSides
                            .map((side) =>
                                t(side === "sente" ? "common.senteLabel" : "common.goteLabel"),
                            )
                            .join("・"),
                    })}
                </span>
            )}
        </Button>
    );
    const secondaryAction = (
        <div className={cn("flex", stickyPrimary && "px-2 pb-1")}>
            {playable && openStudy ? (
                <Button
                    type="button"
                    variant="outline"
                    className={cn("flex-1", PLAY_OUTLINE_BUTTON)}
                    onClick={() => openStudy()}
                >
                    {t("match.playControls.openInStudyButton")}
                </Button>
            ) : (
                <Button
                    type="button"
                    variant="outline"
                    className={cn("flex-1", PLAY_OUTLINE_BUTTON)}
                    onClick={() => play?.resetToStartpos()}
                >
                    {t("match.playControls.resetPositionButton")}
                </Button>
            )}
        </div>
    );
    // 先後は駒の向きで決まっているので、選ぶのは局面から先に指す対局者（あなた・AI）。
    const firstMover = (
        <fieldset
            className={cn("flex", stickyPrimary ? "flex-wrap items-center gap-2" : "flex-col")}
        >
            <legend
                className={
                    stickyPrimary ? "sr-only" : "pb-1.5 text-xs font-medium text-wafuu-sumi-light"
                }
            >
                {t("match.playControls.firstMoverQuestion")}
            </legend>
            {stickyPrimary && (
                <span aria-hidden className="shrink-0 text-xs font-medium text-wafuu-sumi-light">
                    {t("match.playControls.firstMoverLabel")}
                </span>
            )}
            <ChoiceGroup
                options={(["sente", "gote"] as const).map((side) => {
                    const mark = side === "sente" ? "☗" : "☖";
                    const name = bothHumans ? null : (play?.playerNames[side] ?? null);
                    return {
                        value: side,
                        ariaLabel: t("match.playControls.namedSideOption", {
                            name: name ?? mark,
                            side: t(side === "sente" ? "common.senteLabel" : "common.goteLabel"),
                        }),
                        label: (
                            <>
                                <PlayerIcon
                                    side={side}
                                    isAI={sides[side].role === "engine"}
                                    size="md"
                                />
                                {name && <span className="truncate">{name}</span>}
                            </>
                        ),
                    };
                })}
                value={play?.editTurn ?? null}
                onChange={(side) => play?.setEditTurn(side)}
                size="lg"
                layout="fill"
                className="min-w-[min(100%,12rem)] flex-1 flex-nowrap"
                optionClassName="min-w-0"
            />
        </fieldset>
    );

    if (stickyPrimary) {
        // 盤と持ち駒は 1 画面に入りきらないことがあるので、決める前に確かめる「先に指す人」を決めるボタンと
        // 一緒に下端へ留める。留める欄はレイアウトの縦の列の直下に置く（入れ子にすると、留める範囲が
        // その親の中に限られ、親の先頭にある行を覆ってしまう）。
        return (
            <>
                <section
                    aria-label={t("match.playControls.positionEditSectionLabel")}
                    className={cn(
                        "sticky bottom-0 z-10 flex flex-col gap-2 border-t border-border bg-background pb-2 pt-2",
                        className,
                    )}
                >
                    {/* 知らせ（置けない駒の警告など）を欄の外に置くと、留めた欄の下に隠れる。 */}
                    <PlayMessage />
                    <PieceBoxStatus>{firstMover}</PieceBoxStatus>
                    <div className="flex flex-wrap gap-2">
                        <PieceBoxButton side="top" className="h-12 px-3 text-base" />
                        {primaryButton}
                    </div>
                </section>
                {secondaryAction}
            </>
        );
    }

    return (
        <section
            aria-label={t("match.playControls.positionEditSectionLabel")}
            className={cn("flex flex-col gap-4", className)}
        >
            <div className="flex items-center justify-between gap-3">
                {!hideHeading && (
                    <h1
                        id="play-editor-heading"
                        data-play-heading
                        tabIndex={-1}
                        className={cn(PLAY_HEADING, "outline-none")}
                    >
                        {t("match.playControls.editPositionButton")}
                    </h1>
                )}
                <PieceBoxButton className="ml-auto" />
            </div>
            <PieceBoxStatus>
                <p className="text-sm leading-relaxed text-wafuu-sumi-light">
                    {t("match.playControls.editInstructions")}
                </p>
            </PieceBoxStatus>
            {firstMover}
            {/* 決める操作は、編集と手番を選び終えた後の最後に置く（見た目と Tab の順を合わせる）。 */}
            <div className="flex flex-col gap-2">
                <div className="flex">{primaryButton}</div>
                {secondaryAction}
            </div>
        </section>
    );
}
