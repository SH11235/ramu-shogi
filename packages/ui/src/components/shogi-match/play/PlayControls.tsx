/**
 * 対局画面の、盤のまわりの小さな部品（手番の表示、対局中・一時停止中の操作、局面編集の欄）。
 * PC・スマホのレイアウトで共用する。
 */

import type { Player } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement, ReactNode, RefObject } from "react";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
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
import { CloseIcon } from "../../line-icons";
import { Spinner } from "../../spinner";
import { SteadyLabel } from "../../steady-label";
import { FlipBoardButton } from "../components/FlipBoardButton";
import { PassButton } from "../components/PassButton";
import { PlayerIcon } from "../components/PlayerIcon";
import { SoundToggle } from "../components/SoundToggle";
import { useMatchState } from "../contexts/MatchStateContext";
import { useShogiMatchConfig } from "../ShogiMatchContext";
import type { Message } from "../types";
import { matchStartProblem, studyPositionProblem } from "../utils/boardUtils";
import { undoMoveCount } from "../utils/undoMoveCount";
import { PlayLastMoveText, useShownLastMove } from "./PlayLastMove";
import { PieceBoxButton, PieceBoxStatus, UndoEditButton } from "./PlayPieceBox";
import { PLAY_HEADING, PLAY_OUTLINE_BUTTON, PLAY_PRIMARY_BUTTON } from "./playStyles";
import { EDIT_BAR_HEIGHT_PX } from "./useStableBoardMaxWidth";

const MESSAGE_STYLES: Record<Message["type"], string> = {
    error: "text-destructive",
    warning: "text-status-warning",
    success: "text-status-success",
};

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
            {message.text}
        </p>
    );
}

/** 一時停止中、対局をやめても続きから指せることの案内。残せていないときは何も出さない。 */
export function PlayResumeLaterNote({ className }: { className?: string }): ReactElement | null {
    const { play } = useShogiMatchConfig();
    if (play?.phase !== "paused" || !play.saved) return null;
    return (
        <span className={cn("text-xs font-normal text-wafuu-sumi-light", className)}>
            {t("match.playControls.resumeLaterNote")}
        </span>
    );
}

/** 短い形を見せ、読み上げには全文を渡す。 */
function ShortText({ short, full }: { short: ReactNode; full: string }): ReactElement {
    return (
        <>
            <span aria-hidden>{short}</span>
            <span className="sr-only">{full}</span>
        </>
    );
}

/** いまどちらの番か。人 対 AI のときは「あなたの番」「相手が考えています」と書く。 */
export function PlayTurnStatus({
    plies = "count",
    className,
}: {
    /**
     * 手数の出し方。`lastMove` は対局中、手数の代わりに直前の手（「2 ☖3四歩」）を出す（PC）。
     * `none` は出さない（スマホ。直前の手と開始局面の印は手番の行の札に出す）。幅が 100px ほどしか残らないので、
     * 手番・王手・振り駒の結果も短い形で書く。
     */
    plies?: "count" | "lastMove" | "none";
    className?: string;
}): ReactElement {
    const { play } = useShogiMatchConfig();
    const { position, sides, moves } = useMatchState();
    const lastMove = useShownLastMove();
    const phase = play?.phase;
    const narrow = plies === "none";
    const turnIsHuman = sides[position.turn].role === "human";
    const isVsAi = (sides.sente.role === "human") !== (sides.gote.role === "human");
    const nameOf = (side: Player) => t(side === "sente" ? "common.senteLabel" : "common.goteLabel");

    let text: string;
    let shortText: ReactNode = null;
    let tone: "mine" | "theirs" | "plain" = "plain";
    if (phase === "paused") {
        text = t("match.playControls.pausedStatus");
    } else if (phase === "finished") {
        text = t("match.playControls.endedStatus");
    } else if (phase !== "playing" || play?.preparingRematch) {
        text = "";
    } else if (isVsAi) {
        tone = turnIsHuman ? "mine" : "theirs";
        text = t(
            turnIsHuman
                ? "match.playControls.yourTurnStatus"
                : "match.playControls.opponentThinkingStatus",
        );
        shortText = t(
            turnIsHuman
                ? "match.playControls.yourTurnShortLabel"
                : "match.playControls.opponentTurnShortLabel",
        );
        if (play?.startNotice) {
            // 振り駒の結果は、先後が切れないよう先頭に置いて手番と 1 つの文にする。
            const mySide = nameOf(sides.sente.role === "human" ? "sente" : "gote");
            shortText = turnIsHuman
                ? t("match.setup.furigomaYourTurnResult", { side: mySide })
                : t("match.setup.furigomaOpponentTurnResult", { side: mySide });
        }
    } else {
        text = t("match.playControls.sideTurnStatus", { side: nameOf(position.turn) });
        // 王手の札が付けば、名前だけで誰の番かが分かる。
        shortText = play?.inCheck
            ? nameOf(position.turn)
            : t("match.playControls.sideTurnShortLabel", { side: nameOf(position.turn) });
    }

    const toneClass =
        tone === "mine"
            ? "text-wafuu-shu"
            : tone === "theirs"
              ? "text-wafuu-sumi-light"
              : "text-wafuu-sumi";

    if (narrow && phase === "paused") {
        return (
            // 止まっていることを先に示す。案内は、札と時計の間に 1 行で入る幅が残るときだけ添える。
            <output className={cn("@container/paused block min-w-0 flex-1", toneClass, className)}>
                <span className="flex flex-col leading-4">
                    <span className="truncate text-sm font-semibold leading-4">{text}</span>
                    <PlayResumeLaterNote className="leading-4 @max-[12.5rem]/paused:sr-only" />
                </span>
            </output>
        );
    }

    const checkBadge = play?.inCheck && (
        <span className="flex h-7 shrink-0 items-center">
            <span className="whitespace-nowrap rounded bg-wafuu-shu px-1.5 py-0.5 text-xs font-semibold text-wafuu-shu-fg">
                {narrow ? (
                    <ShortText
                        short={t("match.playControls.checkShortLabel")}
                        full={t("match.playControls.checkStatus")}
                    />
                ) : (
                    t("match.playControls.checkStatus")
                )}
            </span>
        </span>
    );

    return (
        // 1 行に保つ。幅が足りないときは、手番の文と知らせの後ろを切り、隣の時計に重ねない。
        <output
            className={cn(
                "flex min-h-7 min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap text-sm font-semibold",
                // 王手の札を先に並べ、並んで入らない手番の文は次の段へ落として隠す（王手を受けるのは手番の側）。
                narrow &&
                    play?.inCheck &&
                    "h-7 flex-row-reverse flex-wrap content-start justify-end *:leading-7",
                toneClass,
                className,
            )}
        >
            {narrow && checkBadge}
            {/* 切るときも頭の 1 文字と「…」は残し、誰の番かを行から読めるようにする。 */}
            {text && (
                <span className="min-w-6 truncate">
                    {narrow && shortText !== null ? (
                        <ShortText short={shortText} full={text} />
                    ) : (
                        text
                    )}
                </span>
            )}
            {play?.startNotice && (
                <span
                    className={
                        narrow
                            ? "sr-only"
                            : "min-w-0 truncate text-xs font-normal text-wafuu-sumi-light"
                    }
                >
                    {play.startNotice}
                </span>
            )}
            {!narrow && checkBadge}
            {/* 広い欄では、知らせと並べると手番の文まで切れるので、手数と直前の手は知らせが消えてから出す。 */}
            {(narrow || !play?.startNotice) &&
            (phase === "playing" || phase === "paused" || phase === "finished") ? (
                plies === "lastMove" && phase !== "finished" && lastMove ? (
                    <PlayLastMoveText move={lastMove} className="shrink-0" />
                ) : narrow ? null : (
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
    ariaLabel,
    title,
    description,
    actionLabel,
    onConfirm,
    onOpenChange,
    disabled,
    className,
}: {
    label: ReactNode;
    /** 見える文字の無いボタン（アイコンだけ）の名前 */
    ariaLabel?: string;
    title: string;
    description: string;
    actionLabel: string;
    onConfirm: () => void;
    onOpenChange?: (open: boolean) => void;
    disabled?: boolean;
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
                    aria-label={ariaLabel}
                    title={ariaLabel}
                    className={cn(PLAY_OUTLINE_BUTTON, className)}
                    disabled={disabled}
                >
                    {label}
                </Button>
            </AlertDialogTrigger>
            {/* 盤を見ながら決められるよう、終局のダイアログと同じ薄い幕にする。 */}
            <AlertDialogContent overlayProps={{ className: "bg-overlay-light backdrop-blur-none" }}>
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
    } = useMatchState();
    const [undoing, setUndoing] = useState(false);
    if (!play) return null;
    const bothEngines = sides.sente.role === "engine" && sides.gote.role === "engine";
    const bothHumans = sides.sente.role === "human" && sides.gote.role === "human";
    // 数えるのは、この対局で指した手だけ（引き継いだ棋譜の手は戻さない）。
    const canUndo =
        undoMoveCount(sides, position.turn, moves.length - play.startPly) > 0 &&
        !play.preparingRematch;
    // スマホでは等幅で 1 段に収める（狭い幅で投了だけ 2 段目に落ちないように）。
    const itemClass = compact ? "min-w-0 flex-1 px-2" : "";
    // 文字を大きくする設定で 1 行に入らなければ折り返し、画面を横に広げない。
    const rowClass = cn("flex w-full flex-wrap items-center gap-2", className);

    const undoButton = bothEngines ? null : (
        <Button
            data-usage-action="play.undo"
            type="button"
            variant="outline"
            className={cn(PLAY_OUTLINE_BUTTON, itemClass, "relative")}
            onClick={() => {
                if (undoing) return;
                setUndoing(true);
                void Promise.resolve(handleUndo()).finally(() => setUndoing(false));
            }}
            disabled={!canUndo || play.phase === "paused"}
            aria-busy={undoing}
        >
            {/* 盤が戻るのは AI の準備を終えてからなので、その間は押せたことを同じ幅のまま示す。 */}
            <span className={undoing ? "opacity-0" : undefined}>
                {t("match.playControls.undoButton")}
            </span>
            {undoing && (
                <span aria-hidden="true" className="absolute inset-0 grid place-items-center">
                    <Spinner size="sm" className="text-current" />
                </span>
            )}
        </Button>
    );

    if (play.phase === "paused") {
        return (
            <div className={rowClass}>
                {/* PC では「待った」を押せないまま残し、押した「一時停止」の場所で再開できるようにする。 */}
                {!compact && undoButton}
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
                    actionLabel={t("match.playControls.quitButton")}
                    onConfirm={play.newGame}
                    onOpenChange={play.setQuitConfirmOpen}
                    // 止めている間の選択肢はこの 2 つだけなので、離さずに並べる（投了のように右端へ寄せない）。
                    className={itemClass}
                />
            </div>
        );
    }
    if (play.phase !== "playing") return null;

    // ヒントの「読みを止める」も 1 段に収める。パスもあるときは、さらに詰める。
    const hasPass = shouldRenderPassButton && position.passRights != null;
    // 人 対 AI では、AI の番の間もあなたの残りを出しておく（番が替わるたびに数が入れ替わらないように）。
    const passOwner = bothHumans ? position.turn : sides.sente.role === "human" ? "sente" : "gote";
    const crowded = compact && Boolean(extra);
    return (
        <div
            className={cn(
                rowClass,
                crowded &&
                    (hasPass
                        ? "max-[419px]:gap-1 max-[419px]:[&_button]:px-0.5 max-[419px]:[&_button]:text-xs max-[419px]:[&_button>span]:mx-0 landscape-phone:max-[720px]:gap-1 landscape-phone:max-[720px]:[&_button]:px-0 landscape-phone:max-[720px]:[&_button]:text-xs"
                        : "max-[359px]:[&_button]:px-1 max-[359px]:[&_button]:text-xs"),
            )}
        >
            {undoButton}
            {extra}
            {shouldRenderPassButton && position.passRights && (
                <PassButton
                    canPass={canMakePassMove}
                    disabledReason={passButtonDisabledReason}
                    onPass={handlePassMove}
                    shownRemaining={compact ? position.passRights[passOwner] : undefined}
                    compact={compact}
                    className={
                        crowded
                            ? "max-[419px]:h-10 max-[419px]:min-w-10 landscape-phone:max-[720px]:h-10 landscape-phone:max-[720px]:min-w-10"
                            : undefined
                    }
                />
            )}
            <Button
                data-usage-action="play.pause"
                type="button"
                variant="outline"
                className={cn(PLAY_OUTLINE_BUTTON, itemClass)}
                onClick={pauseAutoPlay}
                disabled={play.preparingRematch}
            >
                {t("match.playControls.pauseButton")}
            </Button>
            {play.preparingRematch ? (
                <Button
                    data-usage-action="play.rematch_cancel"
                    type="button"
                    variant="outline"
                    className={cn(PLAY_OUTLINE_BUTTON, itemClass, compact ? "ml-2" : "ml-auto")}
                    onClick={play.cancelRematch}
                >
                    {t("common.cancelButton")}
                </Button>
            ) : (
                !bothEngines && (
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
                )
            )}
        </div>
    );
}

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
    return (
        <div className={cn("flex shrink-0 items-center gap-1", className)}>
            <FlipBoardButton
                flipped={flipBoard}
                onFlippedChange={onFlipBoardChange}
                size={size}
                data-usage-action="play.flip_board"
            />
            <SoundToggle size={size} />
        </div>
    );
}

/**
 * 編集を始める前の局面に戻して閉じる。編集が 1 つでもあれば、残らないことを確かめる。
 * アイコンだけのときは「動かす先を押す」のそばに並ぶので、駒を選んでいる間は、その選択をやめる操作にする。
 */
function CancelEditButton({ iconOnly = false }: { iconOnly?: boolean }): ReactElement | null {
    const { play } = useShogiMatchConfig();
    if (!play) return null;
    const label = t("match.positionEditor.cancelEditButton");
    const className = iconOnly ? "h-11 w-11 shrink-0 px-0" : "w-full";
    const content = iconOnly ? <CloseIcon className="h-5 w-5" /> : label;
    const box = play.pieceBox;
    if (iconOnly && box && (box.picked || box.moving)) {
        const releaseLabel = t("match.positionEditor.clearSelectionButton");
        return (
            <Button
                type="button"
                variant="outline"
                aria-label={releaseLabel}
                title={releaseLabel}
                className={cn(PLAY_OUTLINE_BUTTON, className)}
                onClick={box.release}
            >
                {content}
            </Button>
        );
    }
    if (play.hasEdits) {
        return (
            <ConfirmButton
                label={content}
                ariaLabel={iconOnly ? label : undefined}
                title={label}
                description={t(
                    play.studyPosition
                        ? "match.studyPosition.cancelDescription"
                        : "match.positionEditor.cancelEditDescription",
                )}
                actionLabel={label}
                onConfirm={play.cancelPositionEditor}
                className={className}
            />
        );
    }
    return (
        <Button
            type="button"
            variant="outline"
            aria-label={iconOnly ? label : undefined}
            title={iconOnly ? label : undefined}
            className={cn(PLAY_OUTLINE_BUTTON, className)}
            onClick={play.cancelPositionEditor}
        >
            {content}
        </Button>
    );
}

/**
 * 編集の知らせか、対局できない理由を 1 つだけ出す行。文の有無や長さで下の操作を動かさないよう、高さは
 * 1 行分に固定し、2 行になる文は上へ重ねる。
 */
function EditNotice({ id, reason }: { id: string; reason: string | null }): ReactElement {
    const { message } = useMatchState();
    const text = message?.text ?? reason;
    return (
        <div role="status" className="relative h-5">
            {text && (
                <p
                    id={id}
                    className={cn(
                        "pointer-events-none absolute inset-x-0 bottom-0 break-words bg-background text-center text-xs leading-5",
                        message ? MESSAGE_STYLES[message.type] : "text-wafuu-sumi",
                    )}
                >
                    {text}
                </p>
            )}
        </div>
    );
}

/** 局面の編集の見出し。何のために並べているかで変わる。 */
export function usePositionEditorHeading(): string {
    const { play } = useShogiMatchConfig();
    return t(
        play?.studyPosition
            ? "match.studyPosition.heading"
            : "match.playControls.editPositionButton",
    );
}

/** 並べた局面を研究ノートにする、研究ノートの局面を並べる画面でただ 1 つの主ボタン。 */
function CreateStudyButton({
    short,
    noticeId,
    problem,
    className,
}: {
    short: boolean;
    noticeId: string;
    problem: string | null;
    className?: string;
}): ReactElement {
    const { play } = useShogiMatchConfig();
    const creating = play?.studyPosition?.creating === true;
    const label = t("match.studyPosition.createButton");
    const shownLabel = short ? t("study.newNote.submitButton") : label;
    return (
        <Button
            type="button"
            className={cn("font-semibold", PLAY_PRIMARY_BUTTON, className)}
            aria-label={short && !creating ? label : undefined}
            aria-describedby={problem ? noticeId : undefined}
            aria-busy={creating}
            disabled={creating || play?.busy || problem !== null || !play?.openStudy}
            onClick={() => play?.openStudy?.()}
        >
            <SteadyLabel label={shownLabel}>
                {creating && t("study.newNote.creatingLabel")}
            </SteadyLabel>
        </Button>
    );
}

/**
 * 開始局面の編集中に出す欄（駒箱・先に指す人・編集を終える操作）。局面や知らせが変わっても、ボタンの数・
 * 大きさ・場所は変えない（対局できない局面では、主ボタンの色だけが研究ノートへ移る）。
 */
export function PlayPositionEditorPanel({
    className,
    layout = "panel",
}: {
    className?: string;
    /**
     * - `panel`: 盤の横の広い欄（見出しと説明つき）
     * - `column`: 横に倒したスマホの、盤の横の狭く低い欄
     * - `bar`: 盤の下で画面の下端に留める帯。高さは `EDIT_BAR_HEIGHT_PX`
     */
    layout?: "panel" | "column" | "bar";
}): ReactElement {
    const { play } = useShogiMatchConfig();
    const { sides, position } = useMatchState();
    const noticeId = useId();
    // 人 対 人では、どちらも「あなた」になるので、名前は出さず先手・後手の印だけで示す。
    const bothHumans = sides.sente.role === "human" && sides.gote.role === "human";
    const forStudy = Boolean(play?.studyPosition);
    const heading = usePositionEditorHeading();
    const problem = matchStartProblem(position);
    // 盤を読み込む前は駒が 1 枚も無いので、理由を出さない。
    const studyProblem = play?.busy ? null : studyPositionProblem(position);
    const openStudy = play?.openStudy ?? null;
    const canStudy = openStudy !== null && (problem === null || problem.studyable);
    const studyIsPrimary = problem !== null && canStudy;
    const compact = layout !== "panel";
    const buttonClass = cn(
        "h-12 min-w-0 px-1 text-base",
        layout === "bar" ? "flex-1 max-[359px]:text-sm" : "w-full",
    );
    const confirmButton = forStudy ? (
        <CreateStudyButton
            short={layout === "bar"}
            noticeId={noticeId}
            problem={studyProblem}
            className={buttonClass}
        />
    ) : (
        <Button
            type="button"
            className={cn(buttonClass, "font-semibold", PLAY_PRIMARY_BUTTON)}
            aria-label={
                layout === "bar" ? t("match.playControls.confirmPositionButton") : undefined
            }
            aria-describedby={problem ? noticeId : undefined}
            disabled={problem !== null}
            onClick={() => play?.closePositionEditor()}
        >
            {t(
                layout === "bar"
                    ? "match.positionEditor.confirmButton"
                    : "match.playControls.confirmPositionButton",
            )}
        </Button>
    );
    const studyButton = forStudy ? null : (
        <Button
            type="button"
            variant={studyIsPrimary ? "default" : "outline"}
            className={cn(
                buttonClass,
                studyIsPrimary
                    ? cn("border border-transparent", PLAY_PRIMARY_BUTTON)
                    : PLAY_OUTLINE_BUTTON,
            )}
            aria-label={layout === "bar" ? t("match.playControls.openInStudyButton") : undefined}
            aria-describedby={problem ? noticeId : undefined}
            disabled={!canStudy}
            onClick={() => openStudy?.()}
        >
            {t(
                layout === "bar"
                    ? "app.openStudy.compactLabel"
                    : "match.playControls.openInStudyButton",
            )}
        </Button>
    );
    // 先後は駒の向きで決まっているので、選ぶのは局面から先に指す対局者（あなた・AI）。
    const firstMover = (
        <fieldset className={cn("flex", compact ? "items-center gap-2" : "flex-col")}>
            <legend
                className={compact ? "sr-only" : "pb-1.5 text-xs font-medium text-wafuu-sumi-light"}
            >
                {t(
                    forStudy
                        ? "match.studyPosition.turnLabel"
                        : "match.playControls.firstMoverQuestion",
                )}
            </legend>
            {compact && (
                <span
                    aria-hidden
                    className="shrink-0 text-xs font-medium text-wafuu-sumi-light max-[359px]:hidden"
                >
                    {t(
                        forStudy
                            ? "match.studyPosition.turnLabel"
                            : "match.playControls.firstMoverLabel",
                    )}
                </span>
            )}
            <ChoiceGroup
                options={(["sente", "gote"] as const).map((side) => {
                    const mark = side === "sente" ? "☗" : "☖";
                    const sideLabel = t(
                        side === "sente" ? "common.senteLabel" : "common.goteLabel",
                    );
                    const name = forStudy
                        ? sideLabel
                        : bothHumans
                          ? null
                          : (play?.playerNames[side] ?? null);
                    return {
                        value: side,
                        ariaLabel: forStudy
                            ? sideLabel
                            : t("match.playControls.namedSideOption", {
                                  name: name ?? mark,
                                  side: sideLabel,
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
                disabled={play?.studyPosition?.creating}
                size="lg"
                layout="fill"
                className="min-w-0 flex-1 flex-nowrap"
                optionClassName="min-w-0"
            />
        </fieldset>
    );
    const notice = (
        <EditNotice id={noticeId} reason={forStudy ? studyProblem : (problem?.text ?? null)} />
    );
    const sectionLabel = forStudy ? heading : t("match.playControls.positionEditSectionLabel");

    if (layout === "bar") {
        // 留める欄はレイアウトの縦の列の直下に置く（入れ子にすると、留める範囲がその親の中に限られる）。
        return (
            <section
                aria-label={sectionLabel}
                style={{ minHeight: EDIT_BAR_HEIGHT_PX }}
                className={cn(
                    "sticky bottom-0 z-10 mt-auto flex flex-col gap-1 border-t border-border bg-background py-1",
                    className,
                )}
            >
                {notice}
                <div className="flex gap-2">
                    <CancelEditButton iconOnly />
                    <PieceBoxStatus compact className="flex-1">
                        {firstMover}
                    </PieceBoxStatus>
                </div>
                <div className="flex gap-1">
                    <PieceBoxButton side="top" className="h-12 px-2 text-base" />
                    <UndoEditButton className="h-12 w-11" />
                    {studyButton}
                    {confirmButton}
                </div>
            </section>
        );
    }

    if (layout === "column") {
        return (
            <section
                aria-label={sectionLabel}
                className={cn("flex min-w-0 flex-col gap-2", className)}
            >
                <div className="flex gap-1">
                    <PieceBoxButton side="left" className="h-11 min-w-0 flex-1" />
                    <UndoEditButton className="h-11 w-11" />
                    <CancelEditButton iconOnly />
                </div>
                <PieceBoxStatus compact>{firstMover}</PieceBoxStatus>
                <div className="flex flex-col gap-1">
                    {notice}
                    {confirmButton}
                </div>
                {studyButton}
            </section>
        );
    }

    return (
        <section aria-label={sectionLabel} className={cn("flex flex-col gap-4", className)}>
            <div
                className={cn(
                    "flex items-center justify-between gap-3",
                    forStudy && "flex-wrap gap-y-2",
                )}
            >
                <h1
                    id="play-editor-heading"
                    data-play-heading
                    tabIndex={-1}
                    className={cn(
                        PLAY_HEADING,
                        "outline-none max-[999px]:text-xl",
                        forStudy && "w-full",
                    )}
                >
                    {heading}
                </h1>
                <div className={cn("flex gap-2", !forStudy && "ml-auto")}>
                    <UndoEditButton />
                    {/* 欄の端に近い側をそろえて開き、並べた結果が出る盤を隠さない。 */}
                    <PieceBoxButton align={forStudy ? "start" : "end"} />
                </div>
            </div>
            <PieceBoxStatus>
                <p className="text-sm leading-relaxed text-wafuu-sumi-light">
                    {t("match.playControls.editInstructions")}
                </p>
            </PieceBoxStatus>
            {firstMover}
            {/* 決める操作は、編集と手番を選び終えた後の最後に置く（見た目と Tab の順を合わせる）。 */}
            <div className="flex flex-col gap-2">
                {notice}
                {confirmButton}
                {studyButton}
                <CancelEditButton />
            </div>
        </section>
    );
}
