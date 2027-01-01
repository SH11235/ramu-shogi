import { cn } from "@shogi/design-system";
import type { CSSProperties, ReactElement, ReactNode, RefObject } from "react";
import { STUDY_ACTION_BAR_HEIGHT_PX } from "./StudyActionBar";

/**
 * PC・タブレットの評価値グラフと、その上に重ねるコメント欄。
 *
 * コメント欄は畳んでいる間も描いたままにする（書きかけの保存・別の画面の変更との突き合わせは、
 * 欄が動いていないと進まない）。開いたときだけグラフの上に重ねる（開閉で画面が上下しない）。
 * 重ねている間、下のグラフは操作させない。高さはグラフの欄ちょうどにし、下の欄の見出しを途中で隠さない
 * （グラフを畳んでいる低い画面では、5 行が見える高さを取る）。
 */
function GraphWithComment({
    graphPanel,
    commentBox,
    showsComment,
}: {
    graphPanel: ReactNode;
    commentBox: ReactNode;
    showsComment: boolean;
}): ReactElement {
    return (
        <div className="relative w-0 min-w-full">
            <div inert={showsComment}>{graphPanel}</div>
            <div
                id="study-comment"
                hidden={!showsComment}
                className="absolute inset-x-0 top-0 z-20 h-full min-h-[10.25rem] rounded-xl"
            >
                {commentBox}
            </div>
        </div>
    );
}

/** 編集できない間に、操作を止めて薄くする範囲。 */
function Lockable({
    locked,
    className,
    children,
    ref,
}: {
    locked: boolean;
    className?: string;
    children: ReactNode;
    ref?: RefObject<HTMLDivElement | null>;
}): ReactElement {
    return (
        <div ref={ref} inert={locked} className={cn(className, locked && "opacity-70")}>
            {children}
        </div>
    );
}

/**
 * 編集を止めている理由を、操作を止めた右の列の下端に重ねる。盤と、止めていない書き出しの行を動かさず、覆わない。
 * 画面より長い右の列でも、送った位置によらず見える。
 */
function LockedNotice({
    aboveActionBar = false,
    children,
}: {
    /** 書き出しの行が右の列の下まで続く。 */
    aboveActionBar?: boolean;
    children: ReactNode;
}): ReactElement {
    return (
        <div
            className={cn(
                "pointer-events-none absolute inset-0 -col-end-1 col-start-2 row-start-1 z-30 flex flex-col justify-end",
                aboveActionBar && "row-end-2",
            )}
        >
            <div className="pointer-events-auto sticky bottom-2">{children}</div>
        </div>
    );
}

/**
 * PC（2〜3 列）とタブレットの縦持ち（2 列）の画面。
 *
 * 編集できない間は、盤の下の操作の行（棋譜・局面の書き出し）を除いて操作を止める。
 */
export function StudyDesktopLayout({
    comparing,
    locked,
    lockedNotice,
    actionBar,
    isTablet,
    fitTablet,
    isWide,
    isRoomy,
    boardStatus,
    board,
    fluidBoard,
    boardSectionRef,
    sideColumnRef,
    navBar,
    graphPanel,
    commentBox,
    showsComment,
    candidatesPanel,
    moveList,
}: {
    locked: boolean;
    /** 編集を止めている理由（止めていないときは空）。 */
    lockedNotice: ReactNode;
    comparing: boolean;
    /** 盤の下（局面の移動の下）に置く、棋譜と、いまの局面の操作。 */
    actionBar: ReactNode;
    isTablet: boolean;
    fitTablet: boolean;
    /** 候補手と棋譜を別の列に置く（3 列）。 */
    isWide: boolean;
    /** 3 列のどの列も広く取れる幅。 */
    isRoomy: boolean;
    boardStatus: ReactNode;
    /** 持ち駒を盤の左右に置いた盤（PC）。 */
    board: ReactNode;
    /** 親の幅に合わせて描く盤（タブレット）。 */
    fluidBoard: ReactNode;
    boardSectionRef: RefObject<HTMLDivElement | null>;
    sideColumnRef: RefObject<HTMLDivElement | null>;
    navBar: ReactNode;
    graphPanel: ReactNode;
    commentBox: ReactNode;
    showsComment: boolean;
    candidatesPanel: ReactNode;
    moveList: ReactNode;
}): ReactElement {
    const graphWithComment = (
        <GraphWithComment
            graphPanel={graphPanel}
            commentBox={commentBox}
            showsComment={showsComment}
        />
    );
    if (isTablet) {
        // タブレットの縦持ち: 盤を小さくして左に置き、右に候補手と棋譜の列を並べる。
        return (
            <div className="relative grid grid-cols-[22.5rem_minmax(0,1fr)] items-start gap-3">
                <div className="flex min-w-0 flex-col gap-3">
                    <div className="flex flex-col items-center gap-2">
                        <Lockable
                            locked={locked}
                            className="flex w-full flex-col items-center gap-2"
                        >
                            {boardStatus}
                            {fluidBoard}
                            {navBar}
                        </Lockable>
                        <div className="-mt-1.5 w-full">{actionBar}</div>
                    </div>
                    <Lockable locked={locked}>{graphWithComment}</Lockable>
                </div>
                <Lockable locked={locked} className="flex min-w-0 flex-col gap-3">
                    {candidatesPanel}
                    {moveList}
                </Lockable>
                {lockedNotice && <LockedNotice>{lockedNotice}</LockedNotice>}
            </div>
        );
    }
    // 盤の大きさの決め方は対局画面（PlayPCLayout）に倣う: 高さは画面の高さから、表題の行・盤の上の行・
    // 局面の移動の 266px と、盤の下の操作の行の高さを引いた残りで決める。横は右の列の幅を残す分で
    // 抑える。盤と駒台の幅はマスのおよそ 11.2 倍 + 56px。
    // 3 列では評価値グラフを右の 2 列にまたがる横長の行に出し、その下に 2 列を並べる。2 列は解析の
    // 有無によらず常に並べる（手を送るたびに棋譜の欄が跳ばないように）。
    // マスは、画面に合う大きさ（--study-cell-fit）を px の整数に切り下げる。端数だと罫線の太さが揃わない。
    // 2 列の高さは、画面の高さから表題の行・出典の行などの 9.75rem を引いた全体の残りで決める。
    const columnsClass = fitTablet
        ? comparing
            ? "grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] [--study-board-width:calc(100vw-540px)]"
            : "grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] [--study-board-width:calc(100vw-440px)]"
        : isWide
          ? comparing
              ? isRoomy
                  ? "grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)_25rem] [--study-board-width:calc(min(100vw,1600px)-800px)]"
                  : "grid-cols-[minmax(0,1fr)_260px_19rem] [--study-board-width:calc(100vw-680px)]"
              : isRoomy
                ? "grid-cols-[auto_minmax(300px,1fr)_minmax(260px,300px)] [--study-board-width:calc(min(100vw,1600px)-720px)]"
                : "grid-cols-[auto_minmax(268px,1fr)_272px] [--study-board-width:calc(100vw-652px)]"
          : comparing
            ? "grid-cols-[minmax(0,1fr)_minmax(25rem,0.7fr)] [--study-board-width:calc(100vw-540px)]"
            : "grid-cols-[auto_minmax(0,1fr)] [--study-board-width:calc(100vw-440px)]";
    return (
        <div
            className={cn(
                "relative grid items-start gap-3 [--shogi-cell-size:var(--study-cell-fit)] supports-[width:round(down,1px,1px)]:[--shogi-cell-size:round(down,var(--study-cell-fit),1px)] [--study-cell-fit:clamp(var(--study-min-cell,34px),min(calc((var(--study-board-space,100dvh_-_266px)-var(--study-action-bar-height))/9),calc(var(--study-board-width)/11.2)),72px)]",
                columnsClass,
                isWide &&
                    "h-[var(--study-grid-height,calc(100dvh-9.75rem))] grid-rows-[auto_minmax(0,1fr)]",
                fitTablet && "h-[var(--study-grid-height)] grid-rows-[minmax(0,1fr)_auto]",
            )}
            style={
                { "--study-action-bar-height": `${STUDY_ACTION_BAR_HEIGHT_PX}px` } as CSSProperties
            }
        >
            <div
                // 持ち駒は対局画面と同じく盤の左右に置く（盤の上下を詰めて 1 画面に収める）。
                className={cn(
                    "flex w-fit flex-col items-center gap-2",
                    comparing && "w-full min-w-0",
                    fitTablet && "w-full min-w-0",
                    isWide && "row-span-2",
                )}
            >
                {/* ホイールでの局面の移動は盤と局面の移動の上だけにする（書き出しの行の上で回して、
                    コピーする局面が変わらないように）。 */}
                <Lockable
                    ref={boardSectionRef}
                    locked={locked}
                    className={cn(
                        "flex flex-col items-center gap-2",
                        // 盤より広い手送りの行が列からはみ出さないよう、列の幅まで縮ませる。
                        fitTablet && "w-full min-w-0",
                    )}
                >
                    {boardStatus}
                    {board}
                    {navBar}
                </Lockable>
                {/* 盤の下の行は、局面の移動に寄せて置く（盤の高さを 1px でも多く残す）。 */}
                {!fitTablet && <div className="-mt-1.5 w-full">{actionBar}</div>}
            </div>
            {isWide && (
                <Lockable locked={locked} className="col-span-2 min-w-0">
                    {graphWithComment}
                </Lockable>
            )}
            {/* 右の列は画面の高さに収め、溢れる分は列の中で送る。送る列の端で欄の影やフォーカスの
                枠が切れないよう、内側に余白を取って外側の余白で打ち消す（2 列の上限は、画面の
                高さから表題の行などの 10rem を引き、その余白の上下 0.5rem を足し戻した値。3 列では
                グラフの下の行いっぱいに伸ばす）。 */}
            <div
                ref={sideColumnRef}
                inert={locked}
                className={cn(
                    "relative -m-1 flex min-w-0 flex-col gap-3 overflow-y-auto p-1",
                    isWide
                        ? "min-h-0 self-stretch"
                        : "max-h-[var(--study-grid-height,calc(100dvh-9.5rem))]",
                    fitTablet && "min-h-0 self-stretch",
                    locked && "opacity-70",
                )}
            >
                {!isWide && <div className="shrink-0">{graphWithComment}</div>}
                {/* 3 列では、欄を列の高さまでに抑えて答えだけを送る。 */}
                <div className={cn("flex flex-col", isWide ? "min-h-0" : "shrink-0")}>
                    {candidatesPanel}
                </div>
                {!isWide && (
                    <div
                        className={cn("flex flex-1 flex-col", fitTablet ? "min-h-24" : "min-h-28")}
                    >
                        {moveList}
                    </div>
                )}
            </div>
            {isWide && (
                <Lockable locked={locked} className="flex min-h-0 min-w-0 flex-col self-stretch">
                    {moveList}
                </Lockable>
            )}
            {fitTablet && <div className="col-span-2">{actionBar}</div>}
            {lockedNotice && <LockedNotice aboveActionBar={fitTablet}>{lockedNotice}</LockedNotice>}
        </div>
    );
}
