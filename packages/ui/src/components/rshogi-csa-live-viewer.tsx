import { getLocale, type SimpleMessageId, t, tRich } from "@shogi/i18n";

/**
 * rshogi 進行中対局 (live spectate) viewer。
 *
 * 静的単局 viewer (`RshogiCsaViewer`) と異なり、`subscribeRshogiLiveGame` を介して
 * WebSocket で server から snapshot + broadcast move を受信し、画面を逐次更新する。
 *
 * - snapshot でも broadcast move でも、棋譜は initialReview の更新として渡し、`<ShogiMatch>` は作り直さない
 *   (つなぎ直しても、見ている手・盤の反転・開いたシートが残る)。
 * - 対局者・時計・手数・接続状態は上部のブロードキャスト・スコアボードに集約表示する。
 * - clock countdown は server の残時間を anchor に local timer で補間し、毎手の
 *   `##[CLOCK]` で権威値へ再同期する (旧 server は `T` から暫定計算)。
 * - 終局時に最終結果を表示する。
 */

import { Slot } from "@radix-ui/react-slot";
import {
    CSA_MATE_EVAL_THRESHOLD,
    isCheckmate,
    type Player,
    parseCsaGameRecord,
    parseStudySfen,
    replayMoves,
} from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import {
    type FetchRshogiGameOptions,
    fetchRshogiGame,
    type RshogiClockKind,
    type RshogiGame,
    type RshogiGameMeta,
    RshogiGameNotFoundError,
    type RshogiGameResult,
    type RshogiLiveCallbacks,
    type RshogiLiveConnectionState,
    RshogiLiveGameNotFoundError,
    type RshogiLiveMove,
    RshogiLiveReconnectLimitError,
    RshogiLiveRoomFullError,
    type RshogiLiveSession,
    type RshogiLiveSnapshot,
    type RshogiLiveStaticFallbackReason,
    type RshogiTimeControl,
    subscribeRshogiLiveGame,
} from "@shogi/match-client";
import { Fragment, type ReactElement, type ReactNode, useEffect, useRef, useState } from "react";
import { useScreenWakeLock } from "../hooks/useScreenWakeLock";
import { convertPvToDisplay } from "../notation/moveDisplay";
import { Button } from "./button";
import { cardVariants } from "./card";
import { NavRecordsIcon } from "./line-icons";
import { MobileGameInfo } from "./mobile-game-info";
import { MobileReviewActionButton } from "./mobile-review-action";
import { resolveDisplayedResult, rshogiReviewRecord } from "./rshogi-csa-result";
import { isRshogiDraw, rshogiResultReason } from "./rshogi-csa-result-label";
import { formatRshogiTimeControl } from "./rshogi-csa-time-control";
import {
    ClockGauge,
    formatThinkingTime,
    isLowTime,
    LiveEvalBar,
    LiveMoveFlow,
    remainingRatio,
} from "./rshogi-live-status";
import {
    type PlayFromPosition,
    PlayFromPositionButton,
    useShownPosition,
} from "./rshogi-play-from-position";
import { ShogiMatch } from "./shogi-match";
import type { ReviewMoveEval } from "./shogi-match/hooks/useKifuImportExport";
import { useViewerColumns } from "./shogi-match/hooks/useMediaQuery";
import { useMoveDisplayNotation } from "./shogi-match/hooks/useMoveNotation";
import type { EngineOption } from "./shogi-match/types";
import { csaParseIssueText } from "./shogi-match/utils/csaParseErrorText";
import { MATE_WITHOUT_PLY } from "./shogi-match/utils/kifFormat";
import { csaAnnotationsToMoveData } from "./shogi-match/utils/kifuImport";
import { WinnerMark } from "./winner-mark";

interface RshogiCsaLiveViewerProps {
    gameId: string;
    /** 保存済み棋譜の表示へ進むリンク。画面側のルーターから渡す。 */
    savedRecordLink?: ReactElement<{ children?: ReactNode }>;
    /** 観戦の一覧へのリンク。始まらない対局の案内に添える。 */
    listLink?: ReactElement;
    engineOptions: EngineOption[];
    manifestUrl: string;
    /** rshogi 観戦 WS のベース URL (例: `wss://csa.example.com`)。空のときは MVP のフォールバックモード。 */
    apiBaseUrl?: string;
    /** 主にテスト・SSR で静的 fallback の fetch を差し替えるためのフック */
    fetchOverride?: FetchRshogiGameOptions["fetchImpl"];
    /** ヘッダ等の追加レイアウト要素 */
    header?: ReactNode;
    aiIconUrl?: string;
    fetchLegalMoves?: React.ComponentProps<typeof ShogiMatch>["fetchLegalMoves"];
    onRequestNnueFilePath?: React.ComponentProps<typeof ShogiMatch>["onRequestNnueFilePath"];
    isDevMode?: boolean;
    /**
     * 「この局面から対局」を押したときに、いま表示している局面（現在の手数まで。分岐を見て
     * いればその分岐の手順まで）を受け取る。指定したときだけボタンを出す（PC は観戦情報の上、スマホは対局情報のシートの下端）。
     */
    onPlayFromPosition?: (position: PlayFromPosition) => void;
}

/**
 * client 側で保持する時計状態。
 *
 * `sente` / `gote` は **本体残時間 (ms)**。server の `remaining_main_ms` と同義で、
 * 秒読みは含まない (server は秒読み残量を persist しない)。秒読みフェーズに入った
 * かどうかは per-side の `*InByoyomi` フラグで表す。秒読みは毎手 full リセットされ
 * 持続量の概念が無いため、残量ではなくフラグだけを保持し、表示時に full から
 * anchor 補間する ({@link computeRemaining})。
 */
export interface LiveClocks {
    /** 先手の本体残時間 (ms、秒読み中は 0)。 */
    sente: number;
    /** 後手の本体残時間 (ms、秒読み中は 0)。 */
    gote: number;
    /** wire 上の手番 (= server `current_turn()`)。 */
    sideToMove: "sente" | "gote";
    /** 先手が秒読みフェーズに入っているか。 */
    senteInByoyomi: boolean;
    /** 後手が秒読みフェーズに入っているか。 */
    goteInByoyomi: boolean;
}

interface LiveState {
    /** 最新 snapshot (= 直近の `onSnapshot` で受け取った全置換状態)。 */
    snapshot: RshogiLiveSnapshot | null;
    /** snapshot 後に到着した broadcast move を含む累計 moves。 */
    moves: string[];
    /**
     * `moves` と同順・同長の各手付随情報 (先手視点 eval / 消費秒)。
     * `initialReview.moveData` としてそのまま `<ShogiMatch>` に渡し、棋譜評価値
     * カラム・評価値グラフを点灯させる。scoreboard 用の latest-only 値 (latestEvalCp)
     * とは独立に、全手分を保持する。
     */
    moveEvals: (ReviewMoveEval | undefined)[];
    /** 表示中の対局結果 (終局後)。 */
    result?: RshogiGameResult;
    /** 終局結果の確定時に判定した、詰まされた側。 */
    checkmatedSide?: Player;
    /** 最後に server から受け取った clock 状態 (本体残時間 + 秒読みフラグ)。 */
    clocks: LiveClocks | null;
    /** clock を local timer で減算するための anchor (ms epoch)。 */
    clockAnchorAtMs: number | null;
    connectionState: RshogiLiveConnectionState;
    /** 直近の (致命的でない) エラー文言。 */
    lastError?: string;
    /** 最後に評価値を付けた手の評価値 (wire 値)。コメントの無い対局では undefined のまま。 */
    latestEvalCp?: number;
    /** 直近手の消費秒数 (`,T` 由来)。旧サーバや未着手時は undefined。 */
    lastMoveElapsedSec?: number;
    /** 手番側が考え始めた時刻 (ms epoch)。途中から見始めた手番では分からないので undefined。 */
    thinkingSinceMs?: number;
    /** live 観戦から静的終局表示へ切り替える fallback の状態。 */
    staticFallback?: StaticFallbackState;
    savedRecordReady?: boolean;
}

type StaticFallbackState =
    | { status: "loading"; reason: RshogiLiveStaticFallbackReason }
    | {
          status: "ready";
          checkmatedSide?: Player;
          reason: RshogiLiveStaticFallbackReason;
          game: RshogiGame;
          /** 保存済み棋譜の開始局面の SFEN。平手なら `"startpos"`。 */
          startSfen: string;
          moves: string[];
          /** 保存済み棋譜のコメントから取った評価値・読み筋・消費時間。 */
          moveData: (ReviewMoveEval | undefined)[];
      }
    | { status: "not-found"; reason: RshogiLiveStaticFallbackReason }
    | { status: "error"; reason: RshogiLiveStaticFallbackReason; errorMessage: string };

const initialLiveState: LiveState = {
    snapshot: null,
    moves: [],
    moveEvals: [],
    clocks: null,
    clockAnchorAtMs: null,
    connectionState: "connecting",
};

/** snapshot の局面に受信済みの増分手を適用し、詰まされた側を求める。 */
export function deriveLiveCheckmatedSide(
    snapshot: RshogiLiveSnapshot | null,
    moves: string[],
): Player | undefined {
    if (!snapshot) return undefined;
    const replay = replayMoves(
        moves.slice(snapshot.moves.length),
        { validateTurn: true },
        snapshot.state,
    );
    return replay.errors.length === 0 && isCheckmate(replay.state) ? replay.state.turn : undefined;
}

/**
 * 詰みを表すセンチネル (サーバ `build_floodgate_comment` は詰みを ±100000 で符号化)。
 * 終局済み棋譜の読み込み (`parseCsaGameRecord`) と同じしきい値を使う。
 */
const MATE_EVAL_SENTINEL = CSA_MATE_EVAL_THRESHOLD;

/** snapshot の `moveDetails` から、最後に付いた評価値と直近消費秒を求める。 */
export function summarizeMoveDetails(moveDetails: RshogiLiveMove[]): {
    latestEvalCp?: number;
    lastMoveElapsedSec?: number;
} {
    let latestEvalCp: number | undefined;
    for (const { comment } of moveDetails) latestEvalCp = comment?.evalCp ?? latestEvalCp;
    return { latestEvalCp, lastMoveElapsedSec: moveDetails.at(-1)?.elapsedSec };
}

/** CSA のセンチネル ±100000 を手数不明の mate に変換する。 */
function wireEvalToReviewEval(
    evalCp: number | undefined,
): Pick<ReviewMoveEval, "evalCp" | "evalMate"> {
    if (evalCp === undefined) return {};
    if (evalCp >= MATE_EVAL_SENTINEL) return { evalMate: MATE_WITHOUT_PLY };
    if (evalCp <= -MATE_EVAL_SENTINEL) return { evalMate: -MATE_WITHOUT_PLY };
    return { evalCp };
}

/**
 * elapsedSec と wire eval (先手視点) から `initialReview.moveData` の 1 手分を作る
 * (両方無ければ undefined)。moves と同じ index で対応する。
 * 詰みセンチネルは手数不明の mate として扱い、手数を捏造しない。
 */
function toMoveEval(
    elapsedSec: number,
    comment?: RshogiLiveMove["comment"],
): ReviewMoveEval | undefined {
    const elapsedMs = elapsedSec > 0 ? elapsedSec * 1000 : undefined;
    const evalCp = comment?.evalCp;
    if (elapsedMs === undefined && evalCp === undefined) return undefined;
    return { elapsedMs, ...wireEvalToReviewEval(evalCp), pv: comment?.usiPv };
}

/** snapshot の moveDetails を moves と同順・同長の付随情報配列 (moveData) に変換する。 */
export function moveDetailsToEvals(details: RshogiLiveMove[]): (ReviewMoveEval | undefined)[] {
    return details.map((d) => toMoveEval(d.elapsedSec, d.comment));
}

/**
 * broadcast move 到着時に付随情報配列へ 1 手を追加する。
 * この時点では消費秒のみ確定し、eval は直後の onMoveComment で後追いで書き込む。
 */
export function appendMoveEval(
    prev: (ReviewMoveEval | undefined)[],
    elapsedSec: number,
): (ReviewMoveEval | undefined)[] {
    return [...prev, toMoveEval(elapsedSec)];
}

/**
 * onMoveComment 到着時に該当 ply の付随情報へ eval (先手視点) を後追いで書き込む。
 * live stream の `'` コメント行は直前 move に属し、match-client は onMove 後にだけ
 * onMoveComment を発火する契約。したがって該当 index は通常 onMove で作成済み。
 * ply は 1 始まり。範囲外・eval 無しコメントは配列を据え置く (消費秒は保持)。
 * 詰みセンチネルは snapshot 経路と同じく手数不明の mate として扱う。
 */
export function setMoveEvalAtPly(
    prev: (ReviewMoveEval | undefined)[],
    ply: number,
    comment: { evalCp?: number; usiPv?: string[] },
): (ReviewMoveEval | undefined)[] {
    const idx = ply - 1;
    if (comment.evalCp === undefined || idx < 0 || idx >= prev.length) return prev;
    const evalData = wireEvalToReviewEval(comment.evalCp);
    const next = prev.slice();
    next[idx] = {
        ...next[idx],
        evalCp: evalData.evalCp,
        evalMate: evalData.evalMate,
        pv: comment.usiPv ?? prev[idx]?.pv,
    };
    return next;
}

const formatMs = (ms: number): string => {
    if (!Number.isFinite(ms) || ms <= 0) return "00:00";
    const totalSec = Math.floor(ms / 1000);
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return `${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
};

/**
 * 秒読み残時間 (ms) を `m:ss` に整形する。
 *
 * 本体時計 (`formatMs`) は floor だが、秒読みは「あと N 秒」という残数表示のため
 * 秒部分を ceil にする (full 10 秒の秒読み開始直後に 9 と出さない)。ただし
 * 59.999 秒を 1:00 とは表示せず、分境界は実ミリ秒が到達したときだけ繰り上げる。
 * 実際の time-up 判定は server 側で行われ end 行として届くので、client 表示は
 * 0 でクランプするだけ。
 */
export const formatByoyomiClock = (ms: number): string => {
    const clampedMs = Number.isFinite(ms) ? Math.max(0, ms) : 0;
    const min = Math.floor(clampedMs / 60_000);
    const secWithinMinute = Math.ceil((clampedMs - min * 60_000) / 1000);
    // 分は実ミリ秒の境界でだけ繰り上げるため、59.999 秒の ceil が 60 になっても
    // 1:00 とは表示せず 0:59 に留める。
    const sec = Math.min(59, secWithinMinute);
    return `${min}:${String(sec).padStart(2, "0")}`;
};

/** live scoreboard に表示する時間ルール。一覧・単局と同じ書き方にする。 */
export const formatLiveTimeControl = formatRshogiTimeControl;

/** timeControl から秒読みの full 量 (ms) を取り出す (ms 粒度優先、無ければ秒→ms)。 */
function byoyomiFullMs(timeControl: RshogiTimeControl | undefined): number {
    if (!timeControl) return 0;
    return timeControl.byoyomiMilliseconds ?? (timeControl.byoyomiSeconds ?? 0) * 1000;
}

/** timeControl から本体の持ち時間 (ms) を取り出す。 */
function mainTimeFullMs(timeControl: RshogiTimeControl | undefined): number {
    return (timeControl?.mainSeconds ?? 0) * 1000;
}

/** 秒読みを持ちうる方式かどうか。fischer は含めない。 */
function supportsByoyomiPhase(kind: RshogiClockKind | undefined): boolean {
    return kind === "countdown" || kind === "countdown_msec" || kind === "stopwatch";
}

/**
 * ある側の本体残時間 + timeControl から「秒読みフェーズに入っているか」を導出する。
 *
 * 本体 0 かつ秒読みを持ちうる方式かつ byoyomi>0 のときだけ true。snapshot / onClock の
 * resync 経路で使い、遅れて参加した観戦者が秒読み中の局面を即座に秒読み表示できる
 * ようにする。stopwatch はサーバの分単位秒読みを秒へ正規化した値で扱う。
 * fischer / sudden-death (byoyomi 0) は常に false。
 */
export function deriveInByoyomi(
    mainMs: number,
    timeControl: RshogiTimeControl | undefined,
): boolean {
    return mainMs <= 0 && supportsByoyomiPhase(timeControl?.kind) && byoyomiFullMs(timeControl) > 0;
}

/**
 * broadcast move 1 手を時計状態に適用する純関数 (kind ごとのルールを server
 * `game/clock.rs` に合わせる)。`onMove` から呼び、unit テスト可能にするため純関数化。
 *
 * `elapsedSec` は wire の `,T<sec>` (server 計算・秒切り捨て済みの権威ある経過秒) を
 * 渡す。従来の実装は local wall-clock 経過を引いていたため、時間切れで 00:00 に
 * 張り付いたり fischer 増分が反映されなかった。ここで authoritative elapsed を
 * 使うのが本 fix の要点。秒切り捨て由来の最大 1 秒のドリフトは許容し、snapshot
 * resync (`onClock`) が上書き補正する。
 *
 * - fischer:  mover.main = max(0, main - elapsedSec*1000) + increment*1000
 *             (`FischerClock::consume` の post-increment のミラー。なお inc>0 の
 *              fischer で broadcast される手は必ず elapsed <= main なので、
 *              max(0, …) の clamp が効く「本体 0 からの回復」はサーバ上は到達
 *              しない防御的ケース)。
 * - countdown / countdown_msec:
 *             本体内なら減算。超過したら本体 0 で秒読みへ移行 (byoyomi>0 のときだけ
 *             `inByoyomi` を立てる)。秒読みは毎手 full リセットのため持続量は保持しない。
 *             既知の制約: countdown_msec は wire の `,T<sec>` が秒切り捨てのため、
 *             ms 粒度の秒読み移行判定に最大 1 秒未満の誤差が出る (snapshot resync
 *             でのみ補正)。
 * - stopwatch: floor(elapsedSec/60)*60000 を減算 (分単位切り捨て。elapsed 59s → 消費 0)。
 *             本体を使い切ったら byoyomi>0 のときだけ秒読みフェーズへ移行する。
 *             サーバの StopWatchClock は byoyomi_minutes を持つため、client 側では
 *             timeControl.byoyomiSeconds (分→秒へ正規化済み) を full 量として扱う。
 * - sudden-death (byoyomi 0 / increment 無し) / kind 不明: 0 でクランプするだけ
 *   (`inByoyomi` は立てない)。
 */
export function applyMoveToClocks(
    clocks: LiveClocks,
    timeControl: RshogiTimeControl | undefined,
    moverSide: "sente" | "gote",
    elapsedSec: number,
): LiveClocks {
    const kind = timeControl?.kind;
    const elapsedMs = Math.max(0, elapsedSec) * 1000;
    const main = moverSide === "sente" ? clocks.sente : clocks.gote;
    const alreadyInByoyomi = moverSide === "sente" ? clocks.senteInByoyomi : clocks.goteInByoyomi;

    let nextMain: number;
    let nextInByoyomi: boolean;
    if (kind === "fischer") {
        const incMs = (timeControl?.incrementSeconds ?? 0) * 1000;
        nextMain = Math.max(0, main - elapsedMs) + incMs;
        nextInByoyomi = false;
    } else if (kind === "stopwatch") {
        const consumedMs = Math.floor(Math.max(0, elapsedSec) / 60) * 60_000;
        nextMain = alreadyInByoyomi ? 0 : Math.max(0, main - consumedMs);
        nextInByoyomi = nextMain <= 0 && byoyomiFullMs(timeControl) > 0;
    } else {
        // countdown / countdown_msec / sudden-death / kind 不明。
        // 既に秒読みなら本体は 0 のまま (秒読みは毎手 full リセットで持続量を保持しない)、
        // そうでなければ本体から減算する。本体が 0 に達したら (ちょうど使い切りも含め)
        // byoyomi>0 のときだけ秒読みフェーズへ移行する ({@link deriveInByoyomi} と同義)。
        nextMain = alreadyInByoyomi ? 0 : Math.max(0, main - elapsedMs);
        nextInByoyomi = nextMain <= 0 && byoyomiFullMs(timeControl) > 0;
    }

    const nextSide: "sente" | "gote" = moverSide === "sente" ? "gote" : "sente";
    return {
        sente: moverSide === "sente" ? nextMain : clocks.sente,
        gote: moverSide === "gote" ? nextMain : clocks.gote,
        sideToMove: nextSide,
        senteInByoyomi: moverSide === "sente" ? nextInByoyomi : clocks.senteInByoyomi,
        goteInByoyomi: moverSide === "gote" ? nextInByoyomi : clocks.goteInByoyomi,
    };
}

const CONNECTION_LABEL: Record<RshogiLiveConnectionState, SimpleMessageId> = {
    connecting: "viewer.live.connectingLabel",
    connected: "viewer.live.watchingLabel",
    reconnecting: "viewer.live.reconnectingLabel",
    closed: "viewer.live.disconnectedLabel",
};

const CONNECTION_BADGE_CLASS: Record<RshogiLiveConnectionState, string> = {
    connecting: "bg-wafuu-kincha/30 text-wafuu-sumi",
    connected: "bg-wafuu-ai/20 text-wafuu-ai",
    reconnecting: "bg-wafuu-kincha/40 text-wafuu-sumi",
    closed: "bg-muted text-wafuu-sumi-light",
};

/** 対局者の並びに添える状態。見ている対局に変わりがなければ null。 */
const liveStatusText = (
    connectionState: RshogiLiveConnectionState,
    waiting: boolean,
): string | null => {
    if (connectionState !== "connected") return t(CONNECTION_LABEL[connectionState]);
    return waiting ? t("viewer.live.waitingToStartLabel") : null;
};

const formatResultText = (meta: RshogiGameMeta | undefined, result: RshogiGameResult): string => {
    const winnerLabel =
        result.winner === "sente"
            ? meta?.senteName
                ? t("viewer.record.senteWinnerLabel", { name: meta.senteName })
                : t("viewer.live.senteWinnerLabel")
            : result.winner === "gote"
              ? meta?.goteName
                  ? t("viewer.record.goteWinnerLabel", { name: meta.goteName })
                  : t("viewer.live.goteWinnerLabel")
              : isRshogiDraw(result)
                ? t("viewer.live.drawLabel")
                : t("viewer.result.finishedLabel");
    return t("viewer.live.resultLabel", { winnerLabel, reason: rshogiResultReason(result) });
};

/** 開始待ちの案内と、観戦の一覧へのリンク。 */
function WaitingHint({ listLink }: { listLink?: ReactElement }): ReactElement {
    return (
        <span className="flex min-w-0 items-center justify-center gap-2 text-xs text-wafuu-sumi-light">
            <span className="min-w-0 truncate landscape-phone:whitespace-normal">
                {t("viewer.live.notStartingHint")}
            </span>
            {listLink && (
                <Slot className="relative flex-none text-wafuu-ai underline underline-offset-2 after:absolute after:-inset-x-1 after:-inset-y-2.5 hover:text-wafuu-ai-light">
                    {listLink}
                </Slot>
            )}
        </span>
    );
}

/** スコアボード片側分の表示用残時間 (本体 or 秒読み)。 */
interface SideRemaining {
    /** 本体残時間 (ms、秒読み中は 0)。 */
    mainMs: number;
    /** 秒読み残 (ms)。秒読みフェーズのときだけ設定する (非秒読み時は undefined)。 */
    byoyomiMs?: number;
    /** 秒読みフェーズか (true のとき byoyomiMs を表示する)。 */
    inByoyomi: boolean;
}

/** 1 側分の表示残時間を求める (手番側のみ anchor 補間で減算する)。 */
function sideRemaining(
    main: number,
    inByoyomi: boolean,
    isActive: boolean,
    elapsedSinceAnchor: number,
    timeControl: RshogiTimeControl | undefined,
): SideRemaining {
    const elapsed = isActive ? elapsedSinceAnchor : 0;
    // 考えている途中で本体を使い切ったら、次の手を待たずに秒読みへ移る。
    if (inByoyomi || (isActive && deriveInByoyomi(main - elapsed, timeControl))) {
        // 実際の time-up は server が判定し end 行で届くため、client は 0 でクランプする。
        const byoyomiElapsed = inByoyomi ? elapsed : elapsed - main;
        return {
            mainMs: 0,
            byoyomiMs: Math.max(0, byoyomiFullMs(timeControl) - byoyomiElapsed),
            inByoyomi: true,
        };
    }
    return { mainMs: Math.max(0, main - elapsed), inByoyomi: false };
}

/**
 * 同じ手番の途中で時計を受け取り直したときの anchor を求める。
 * server が送る本体残は着手時に確定した値で、考慮中の経過も秒読みの残量も含まない。
 * 値が変わっていなければ、手元で数えていた開始時刻を引き継ぐ。
 */
export function resyncClockAnchor(
    prevClocks: LiveClocks | null,
    prevAnchorAtMs: number | null,
    next: LiveClocks,
    nowMs: number,
): number {
    const side = next.sideToMove;
    if (!prevClocks || prevAnchorAtMs === null || prevClocks.sideToMove !== side) return nowMs;
    if (next[side] === prevClocks[side]) return prevAnchorAtMs;
    const inByoyomi = side === "sente" ? next.senteInByoyomi : next.goteInByoyomi;
    return inByoyomi ? Math.min(nowMs, prevAnchorAtMs + prevClocks[side]) : nowMs;
}

/**
 * 手番側だけ 1Hz 補間で減算した先手・後手の表示残時間を求める。
 *
 * 秒読みフェーズ (`*InByoyomi`) の側は本体 0 の代わりに秒読み残 (`byoyomiMs`) を返す。
 * 補間はあくまで手 (move) 間の見た目のためで、権威ある値は次の move / snapshot で
 * 上書きされる。`timeControl` は秒読みの full 量を知るために渡す。
 */
export function computeRemaining(
    clocks: LiveClocks | null,
    elapsedSinceAnchor: number,
    timeControl?: RshogiTimeControl,
): { sente: SideRemaining; gote: SideRemaining } {
    if (!clocks) {
        return {
            sente: { mainMs: 0, inByoyomi: false },
            gote: { mainMs: 0, inByoyomi: false },
        };
    }
    return {
        sente: sideRemaining(
            clocks.sente,
            clocks.senteInByoyomi,
            clocks.sideToMove === "sente",
            elapsedSinceAnchor,
            timeControl,
        ),
        gote: sideRemaining(
            clocks.gote,
            clocks.goteInByoyomi,
            clocks.sideToMove === "gote",
            elapsedSinceAnchor,
            timeControl,
        ),
    };
}

/** 残り時間の割合。秒読み中は秒読みの、そうでなければ本体の持ち時間に対する割合。 */
function clockRatio(
    remaining: SideRemaining,
    timeControl: RshogiTimeControl | undefined,
): number | undefined {
    return remaining.inByoyomi
        ? remainingRatio(remaining.byoyomiMs ?? 0, byoyomiFullMs(timeControl))
        : remainingRatio(remaining.mainMs, mainTimeFullMs(timeControl));
}

/** スコアボードの片側 (対局者名 + 残り時間)。 */
function ScoreboardSide({
    side,
    name,
    remaining,
    timeControl,
    active,
    won,
    finished,
    clockHidden = false,
}: {
    side: "sente" | "gote";
    name: string;
    /** 表示用残時間 (本体 or 秒読み)。 */
    remaining: SideRemaining;
    timeControl: RshogiTimeControl | undefined;
    active: boolean;
    won: boolean;
    /** 終局後。止まった時計は、残りが少なくても朱にしない。 */
    finished: boolean;
    /** 時計の値が無い（対局が始まる前）。場所は取ったまま見せない（始まったときに動かないように）。 */
    clockHidden?: boolean;
}): ReactElement {
    const isSente = side === "sente";
    const sideLabel = isSente ? t("common.senteLabel") : t("common.goteLabel");
    const ratio = clockRatio(remaining, timeControl);
    const low = !finished && isLowTime(ratio, remaining.inByoyomi);
    return (
        <div
            data-side={side}
            className={cn("flex min-w-0 flex-col gap-1.5", isSente ? "items-start" : "items-end")}
        >
            <div
                className={cn(
                    "flex max-w-full items-baseline gap-1.5",
                    !isSente && "flex-row-reverse",
                )}
            >
                <span
                    className={cn(
                        "flex-none text-lg leading-6",
                        isSente ? "text-wafuu-shu" : "text-wafuu-ai",
                    )}
                    aria-hidden="true"
                >
                    {isSente ? "☗" : "☖"}
                </span>
                <span className="min-w-0 truncate text-base font-medium leading-6 text-wafuu-sumi">
                    {name || sideLabel}
                </span>
                {name && (
                    // 狭い幅では、先後の文字を出すと名前が切れる。先後は駒の印でも分かる。
                    <span className="flex-none text-xs text-wafuu-sumi-light max-[1279px]:sr-only">
                        {sideLabel}
                    </span>
                )}
                {won && <WinnerMark />}
            </div>
            <div className={cn("flex w-36 flex-col gap-1.5", clockHidden && "invisible")}>
                {/* 本体の表示と秒読みの表示で、枠の高さと幅を変えない。 */}
                <div
                    className={cn(
                        "flex h-8 items-center justify-between gap-1.5 whitespace-nowrap rounded-md font-mono text-2xl leading-none",
                        !isSente && "flex-row-reverse",
                        remaining.inByoyomi && "px-2",
                        active ? "font-semibold" : "font-normal",
                        remaining.inByoyomi && active
                            ? "bg-wafuu-shu text-wafuu-shu-fg"
                            : low
                              ? "text-wafuu-shu"
                              : active
                                ? "text-wafuu-sumi"
                                : "text-wafuu-sumi-light",
                    )}
                >
                    {active && <span className="sr-only">{t("viewer.live.activeTurnLabel")}</span>}
                    {remaining.inByoyomi ? (
                        <>
                            <span>{formatByoyomiClock(remaining.byoyomiMs ?? 0)}</span>
                            <span className="font-sans text-xs font-semibold">
                                {t("viewer.live.byoyomiLabel")}
                            </span>
                        </>
                    ) : (
                        <span>{formatMs(remaining.mainMs)}</span>
                    )}
                </div>
                <ClockGauge
                    ratio={ratio}
                    low={low}
                    active={active}
                    alignEnd={!isSente}
                    className="h-1 w-full"
                />
            </div>
        </div>
    );
}

/** 対局者・時計・手数・接続状態・形勢を対面表示するブロードキャスト・スコアボード。 */
export function RshogiLiveScoreboard({
    meta,
    startSfen,
    moves,
    clocks,
    elapsedSinceAnchor,
    connectionState,
    result,
    latestEvalCp,
    lastMoveElapsedSec,
    thinkingMs,
    waiting = false,
    archived = false,
    notice,
    onReconnect,
    listLink,
}: {
    meta: RshogiGameMeta;
    startSfen: string;
    moves: string[];
    clocks: LiveState["clocks"];
    elapsedSinceAnchor: number;
    connectionState: RshogiLiveConnectionState;
    result?: RshogiGameResult;
    /** 最後に評価値を付けた手の評価値 (wire 値)。無ければ形勢の帯を出さない。 */
    latestEvalCp?: number;
    /** 直近手の消費秒数。無ければ非表示。 */
    lastMoveElapsedSec?: number;
    /** 手番側が考えている時間。分からなければ非表示。 */
    thinkingMs?: number;
    /** 対局がまだ始まっていない（LIVE ではなく「開始待ち」と出す）。 */
    waiting?: boolean;
    /** 保存済みの棋譜を出している（接続の状態は出さない）。 */
    archived?: boolean;
    /** 接続が切れた理由。考慮中の表示の場所に出す。 */
    notice?: string;
    /** つなぎ直す操作。接続が切れて、自動ではつなぎ直さないときだけ渡す。 */
    onReconnect?: () => void;
    /** 観戦の一覧へのリンク。開始待ちの案内に添える。 */
    listLink?: ReactElement;
}): ReactElement {
    const remaining = computeRemaining(clocks, elapsedSinceAnchor, meta.timeControl);
    const finished = archived || result !== undefined;
    // 終わった対局は勝った側の印で分かるので、状態は出さない。
    const status = finished ? null : liveStatusText(connectionState, waiting);
    const renderSide = (side: "sente" | "gote") => (
        <ScoreboardSide
            side={side}
            name={side === "sente" ? meta.senteName : meta.goteName}
            remaining={remaining[side]}
            timeControl={meta.timeControl}
            active={!finished && clocks?.sideToMove === side}
            won={result?.winner === side}
            finished={finished}
            clockHidden={clocks === null}
        />
    );
    return (
        <section
            aria-label={t("viewer.live.scoreboardLabel")}
            className={cn(
                cardVariants({ variant: "washi", elevation: "raised" }),
                "grid grid-cols-[minmax(11rem,1fr)_minmax(0,28rem)_minmax(11rem,1fr)] items-center gap-x-4 px-4 py-3",
                // 狭い幅では中央を詰め、長い名前に譲る。終局後は勝ちの印の分も空ける。
                finished
                    ? "max-[1279px]:grid-cols-[minmax(11rem,1fr)_minmax(0,17rem)_minmax(11rem,1fr)]"
                    : "max-[1279px]:grid-cols-[minmax(11rem,1fr)_minmax(0,22rem)_minmax(11rem,1fr)]",
            )}
        >
            {renderSide("sente")}
            <div className="flex min-w-0 flex-col items-center gap-1.5">
                <div className="flex h-6 max-w-full items-center gap-3 whitespace-nowrap">
                    <span className="flex-none font-mono text-base font-semibold text-wafuu-sumi">
                        {tRich("viewer.live.moveCountLabel", {
                            count: moves.length,
                            unit: (chunks) => (
                                <span
                                    key="unit"
                                    className="ml-0.5 font-sans text-xs font-normal text-wafuu-sumi-light"
                                >
                                    {chunks}
                                </span>
                            ),
                        })}
                    </span>
                    {!finished && !status && (
                        <span className="inline-flex flex-none items-center gap-1.5 text-xs font-bold tracking-wider text-wafuu-shu">
                            <span
                                className="h-1.5 w-1.5 rounded-full bg-wafuu-shu animate-pulse motion-reduce:animate-none"
                                aria-hidden="true"
                            />
                            LIVE
                        </span>
                    )}
                    {status && (
                        <span className="flex-none text-xs font-semibold text-wafuu-sumi">
                            {status}
                        </span>
                    )}
                    {onReconnect && (
                        // 行の高さ (24px) を変えずに、押せる高さを取る。
                        <Button className="-my-1 h-8 flex-none px-3 text-xs" onClick={onReconnect}>
                            {t("viewer.live.reconnectButton")}
                        </Button>
                    )}
                    {meta.timeControl && (
                        <span className="min-w-0 truncate text-xs text-wafuu-sumi-light">
                            {formatLiveTimeControl(meta.timeControl)}
                        </span>
                    )}
                </div>
                {waiting && !onReconnect ? (
                    <div className="flex h-5 max-w-full">
                        <WaitingHint listLink={listLink} />
                    </div>
                ) : notice ? (
                    <p className="h-5 max-w-full truncate text-xs leading-5" title={notice}>
                        {notice}
                    </p>
                ) : (
                    <LiveMoveFlow
                        startSfen={startSfen}
                        moves={moves}
                        lastMoveElapsedSec={lastMoveElapsedSec}
                        thinkingSide={clocks?.sideToMove}
                        thinkingMs={thinkingMs}
                        finished={finished}
                    />
                )}
                <LiveEvalBar value={wireEvalToReviewEval(latestEvalCp)} showScore />
            </div>
            {renderSide("gote")}
        </section>
    );
}

/**
 * スマホの盤の上に出す、対局者と残り時間。スマホのレイアウトにはスコアボード（reviewTopContent）の
 * 場所が無いので、対局者・時計・接続の状態をここに詰める（盤を最初の画面に収めるため小さく）。
 */
export function RshogiLiveMobileHeader({
    meta,
    clocks,
    elapsedSinceAnchor,
    connectionState,
    result,
    latestEvalCp,
    thinkingMs,
    waiting = false,
    archived = false,
    notice,
    onReconnect,
}: {
    meta: RshogiGameMeta;
    /** 無ければ（開始前・終局後）残り時間を出さず、名前に幅を譲る。 */
    clocks: LiveState["clocks"];
    elapsedSinceAnchor: number;
    connectionState: RshogiLiveConnectionState;
    result?: RshogiGameResult;
    /** 最後に評価値を付けた手の評価値 (wire 値)。 */
    latestEvalCp?: number;
    /** 手番側が考えている時間。分からなければ非表示。 */
    thinkingMs?: number;
    /** 対局がまだ始まっていない（「開始待ち」と出す）。 */
    waiting?: boolean;
    /** 保存済みの棋譜を出している（接続の状態は出さない）。 */
    archived?: boolean;
    /** 接続が切れた理由。盤を動かさないよう、しばらくの間だけ重ねて出す。 */
    notice?: string;
    /** つなぎ直す操作。接続が切れて、自動ではつなぎ直さないときだけ渡す。 */
    onReconnect?: () => void;
}): ReactElement {
    const remaining = computeRemaining(clocks, elapsedSinceAnchor, meta.timeControl);
    const finished = archived || result !== undefined;
    // 終わった対局は勝った側の印で分かるので、状態は出さない。
    const status = finished ? null : liveStatusText(connectionState, waiting);
    // 状態は行を足さずに先手の行へ添える（つながり直すたびに盤が上下に動かないように）。
    // 切れたときは「再接続」のボタンの中に出し、名前に幅を譲る。
    // 勝った側の無い終局も、同じ場所に出す。
    const drawn = result && isRshogiDraw(result);
    const inlineStatus = onReconnect
        ? null
        : finished && !result?.winner
          ? t(drawn ? "viewer.live.drawLabel" : "viewer.result.finishedLabel")
          : status;
    const renderSide = (side: "sente" | "gote") => {
        const isSente = side === "sente";
        const own = remaining[side];
        const active = !finished && clocks?.sideToMove === side;
        const ratio = clockRatio(own, meta.timeControl);
        const low = isLowTime(ratio, own.inByoyomi);
        const thinking = active && !status && thinkingMs !== undefined;
        return (
            <span data-side={side} className="flex h-5 min-w-0 items-center gap-1">
                <span
                    className={cn("flex-none", isSente ? "text-wafuu-shu" : "text-wafuu-ai")}
                    aria-hidden="true"
                >
                    {isSente ? "☗" : "☖"}
                </span>
                <span className="sr-only">
                    {isSente ? t("common.senteLabel") : t("common.goteLabel")}
                </span>
                <span className="min-w-0 truncate font-semibold">
                    {(isSente ? meta.senteName : meta.goteName) ||
                        (isSente ? t("common.senteLabel") : t("common.goteLabel"))}
                </span>
                {result?.winner === side && <WinnerMark />}
                {isSente && inlineStatus && (
                    <span className="ml-auto flex-none text-xs text-wafuu-sumi-light">
                        {inlineStatus}
                    </span>
                )}
                {thinking && (
                    <span className="ml-auto flex-none text-wafuu-sumi-light">
                        {/* 英語の秒読みは「Byoyomi」が長く、両方出すと短い名前まで切れる。 */}
                        <span className={cn(own.inByoyomi && getLocale() === "en" && "sr-only")}>
                            {t("viewer.live.thinkingLabel")}{" "}
                        </span>
                        <span className="font-mono">{formatThinkingTime(thinkingMs)}</span>
                    </span>
                )}
                {clocks && (
                    <span
                        className={cn(
                            "relative h-5 flex-none font-mono",
                            thinking || (isSente && inlineStatus) ? "ml-2" : "ml-auto",
                            active ? "font-bold" : "font-normal",
                            low
                                ? "text-wafuu-shu"
                                : active
                                  ? "text-wafuu-sumi"
                                  : "text-wafuu-sumi-light",
                        )}
                    >
                        {active && (
                            <span className="sr-only">{t("viewer.live.activeTurnLabel")}</span>
                        )}
                        {own.inByoyomi ? (
                            <span
                                className={cn(
                                    "block px-1",
                                    active &&
                                        "mt-px rounded-sm bg-wafuu-shu leading-4 text-wafuu-shu-fg",
                                )}
                            >
                                {t("viewer.live.byoyomiClockLabel", {
                                    time: formatByoyomiClock(own.byoyomiMs ?? 0),
                                })}
                            </span>
                        ) : (
                            formatMs(own.mainMs)
                        )}
                        <ClockGauge
                            ratio={ratio}
                            low={low}
                            active={active}
                            className="absolute inset-x-0 bottom-0 h-0.5"
                        />
                    </span>
                )}
            </span>
        );
    };
    return (
        <section
            aria-label={t("viewer.live.playerClocksLabel")}
            className="relative flex min-w-0 flex-col gap-0.5 text-xs leading-5 text-wafuu-sumi"
        >
            <div className="flex min-w-0 items-center gap-2">
                <div className="flex min-w-0 flex-1 flex-col">
                    {renderSide("sente")}
                    {renderSide("gote")}
                </div>
                {onReconnect && (
                    <Button
                        variant="outline"
                        className="h-10 shrink-0 flex-col px-2 text-xs leading-4"
                        onClick={onReconnect}
                    >
                        <span className="font-normal text-wafuu-sumi-light">{status}</span>
                        <span className="text-wafuu-shu">{t("viewer.live.reconnectButton")}</span>
                    </Button>
                )}
            </div>
            {/* 評価値が無い間も場所を取り、始まったときや終わったときに盤を動かさない。 */}
            <LiveEvalBar value={wireEvalToReviewEval(latestEvalCp)} />
            {onReconnect && notice && (
                // 横向きの狭い右列では、すぐ下の行の右に反転や設定のボタンが並ぶので、左に細く出して隠さない。
                <PassingNotice
                    key={notice}
                    text={notice}
                    className="absolute right-0 top-full z-30 mt-1 max-w-56 landscape-phone:left-0 landscape-phone:right-auto landscape-phone:max-w-40"
                />
            )}
        </section>
    );
}

const NOTICE_MS = 6000;

/** 観戦のつなぎ先から届いた失敗を、表示言語の文にする。訳した文の無い失敗は、内容を console にだけ残す。 */
function streamErrorText(error: unknown): string {
    if (error instanceof RshogiLiveRoomFullError) return t("core.live.roomFullError");
    if (error instanceof RshogiLiveReconnectLimitError) return t("core.live.reconnectLimitError");
    if (error instanceof RshogiLiveGameNotFoundError) return t("core.live.gameNotFoundError");
    console.error("ライブ観戦の受信に失敗", error);
    const detail = csaParseIssueText(error);
    return detail === null
        ? t("viewer.live.receiveError")
        : t("viewer.live.streamError", { detail });
}

/** 盤を隠し続けないよう、しばらくで消える文。重ねる位置は `className` で渡す。 */
function PassingNotice({
    text,
    className,
}: {
    text: string;
    className: string;
}): ReactElement | null {
    const [shown, setShown] = useState(true);
    useEffect(() => {
        const timer = setTimeout(() => setShown(false), NOTICE_MS);
        return () => clearTimeout(timer);
    }, []);
    return shown ? (
        <p
            role="alert"
            className={cn(
                "pointer-events-none w-max rounded-md border border-border bg-card px-2 py-1 shadow-popover",
                className,
            )}
        >
            {text}
        </p>
    ) : null;
}

/** 対局者の名前。盤の上の行では長い名前を省略するので、対局情報のシートに全文を出す。 */
function RshogiLivePlayerNames({ meta }: { meta: RshogiGameMeta }): ReactElement {
    return (
        <section
            aria-label={t("viewer.record.playersLabel")}
            className="flex flex-col gap-1 text-sm font-semibold text-wafuu-sumi"
        >
            {(["sente", "gote"] as const).map((side) => (
                <p key={side} className="[overflow-wrap:anywhere]">
                    <span
                        aria-hidden="true"
                        className={side === "sente" ? "text-wafuu-shu" : "text-wafuu-ai"}
                    >
                        {side === "sente" ? "☗" : "☖"}
                    </span>
                    <span className="sr-only">
                        {t(side === "sente" ? "common.senteLabel" : "common.goteLabel")}
                    </span>{" "}
                    {(side === "sente" ? meta.senteName : meta.goteName) || (
                        <span aria-hidden="true">
                            {t(side === "sente" ? "common.senteLabel" : "common.goteLabel")}
                        </span>
                    )}
                </p>
            ))}
        </section>
    );
}

/** 読み筋の付いた最後の手の手数。まだ無ければ 0。 */
function lastLinePly(moves: string[], moveEvals: (ReviewMoveEval | undefined)[]): number {
    let ply = moves.length;
    while (ply > 0 && !moveEvals[ply - 1]?.pv?.length) ply -= 1;
    return ply;
}

/**
 * 最後に届いた読み筋。棋譜の欄と同じ表記で 2 行まで出す（全文は棋譜の▾で開く）。
 * 届く前から同じ高さを取り、時計の更新ごとに棋譜を再生し直さないよう、独立した部品にする。
 */
function LatestLine({
    startSfen,
    moves,
    moveEvals,
}: {
    startSfen: string;
    moves: string[];
    moveEvals: (ReviewMoveEval | undefined)[];
}): ReactElement {
    const notation = useMoveDisplayNotation();
    const ply = lastLinePly(moves, moveEvals);
    const line = (() => {
        if (ply === 0) return [];
        const { state, errors } = replayMoves(
            moves.slice(0, ply),
            { validateTurn: true },
            startSfen === "startpos" ? undefined : parseStudySfen(startSfen),
        );
        if (errors.length > 0) return [];
        return convertPvToDisplay(moveEvals[ply - 1]?.pv ?? [], state, notation, moves[ply - 1]);
    })();
    return (
        <div className="flex flex-col gap-1">
            <span className="text-xs text-wafuu-sumi-light">
                {line.length > 0
                    ? t("viewer.live.pvAtMoveHeading", { ply })
                    : t("viewer.live.principalVariationLabel")}
            </span>
            <p
                className="line-clamp-2 h-10 font-mono text-xs leading-5"
                title={line.map((move) => move.displayText).join(" ") || undefined}
            >
                {line.length > 0 ? (
                    line.map((move) => (
                        <Fragment key={move.offset}>
                            <span
                                className={cn(
                                    "whitespace-nowrap",
                                    move.turn === "sente" ? "text-wafuu-shu" : "text-wafuu-ai",
                                )}
                            >
                                {move.displayText}
                            </span>{" "}
                        </Fragment>
                    ))
                ) : (
                    <span className="text-wafuu-sumi-light">-</span>
                )}
            </p>
        </div>
    );
}

/**
 * 持ち時間・最新の読み筋・最終結果を表示する補助パネル (名前/時計はスコアボードに集約)。
 * 後から届くものほど下に置き、読んでいる行を動かさない。
 */
export function RshogiLiveMetaPanel({
    meta,
    result,
    latestLine,
    savedRecordLink,
}: {
    meta: RshogiGameMeta;
    result?: RshogiGameResult;
    /** 観戦中の手順と、各手の読み筋。渡さなければ読み筋の欄を出さない。 */
    latestLine?: {
        startSfen: string;
        moves: string[];
        moveEvals: (ReviewMoveEval | undefined)[];
    };
    savedRecordLink?: ReactElement;
}): ReactElement {
    return (
        <section
            aria-label={t("viewer.live.infoLabel")}
            className="flex flex-col gap-3 rounded-lg border border-border bg-wafuu-washi-warm p-3 text-sm text-wafuu-sumi"
        >
            <p className="text-xs text-wafuu-sumi-light">
                {t("viewer.record.timeControlLabel", {
                    control: meta.timeControl
                        ? formatLiveTimeControl(meta.timeControl)
                        : t("viewer.metadata.unknownLabel"),
                })}
            </p>
            {latestLine && <LatestLine {...latestLine} />}
            {(result || savedRecordLink) && (
                <div className="flex min-h-10 flex-wrap items-center justify-between gap-2 text-sm font-bold text-wafuu-sumi">
                    <span>
                        {result ? formatResultText(meta, result) : t("viewer.result.finishedLabel")}
                    </span>
                    {savedRecordLink && (
                        <Button asChild variant="outline" size="sm">
                            {savedRecordLink}
                        </Button>
                    )}
                </div>
            )}
        </section>
    );
}

/**
 * スマホの盤の下の操作の行に置く、保存済みの棋譜へのリンク。終局の後に現れてもほかの操作が動かないよう、
 * 出る前から同じ幅の場所を取る。
 */
function SavedRecordAction({
    link,
    ready,
}: {
    link: ReactElement<{ children?: ReactNode }>;
    ready: boolean;
}): ReactElement {
    if (!ready) return <span aria-hidden="true" className="h-11 min-w-0 flex-1 basis-0" />;
    return (
        <MobileReviewActionButton
            link={link}
            tone="primary"
            icon={<NavRecordsIcon className="h-5 w-5" />}
            label={link.props.children}
        />
    );
}

export function RshogiCsaLiveViewer(props: RshogiCsaLiveViewerProps): ReactElement {
    // 別の対局に替わったときだけ、前の対局の状態を捨てる。
    return <LiveViewer key={`${props.apiBaseUrl ?? ""} ${props.gameId}`} {...props} />;
}

function LiveViewer({
    gameId,
    savedRecordLink,
    listLink,
    engineOptions,
    manifestUrl,
    apiBaseUrl,
    fetchOverride,
    header,
    aiIconUrl,
    fetchLegalMoves,
    onRequestNnueFilePath,
    isDevMode,
    onPlayFromPosition,
}: RshogiCsaLiveViewerProps): ReactElement {
    const [state, setState] = useState<LiveState>(initialLiveState);
    // 新しい値にすると、購読をやり直す。
    const [request, setRequest] = useState({ gameId });
    const columns = useViewerColumns();
    // 「この局面から対局」で引き継ぐ、いま盤に出ている局面。
    const hasSavedRecordLink = Boolean(savedRecordLink);
    const shownPosition = useShownPosition();
    /** 現在の購読セッション。終局時に明示 disconnect して再接続を止めるために保持する。 */
    const sessionRef = useRef<RshogiLiveSession | null>(null);
    /** clock countdown 用の現在時刻 (1Hz 更新)。 */
    const [tickMs, setTickMs] = useState<number>(() => Date.now());

    useEffect(() => {
        const { gameId } = request;
        let staticFallbackController: AbortController | null = null;
        // 対局が始まっていない部屋（空の snapshot）を見たら、同じ ID の保存済み棋譜があるか確かめる。
        // 終わった対局のライブ URL を開いた場合などは、保存済み棋譜を出す。無ければ開始を待つ
        // （対局者が入る前の部屋を先に開いている場合があるので、見つからなくても誤りとは出さない）。
        let notStartedProbe: AbortController | null = null;
        let archiveProbe: AbortController | null = null;
        let archiveRetry: ReturnType<typeof setTimeout> | undefined;
        const readSavedGame = (signal: AbortSignal) =>
            fetchRshogiGame(gameId, { baseUrl: apiBaseUrl, fetchImpl: fetchOverride, signal });
        // ライブから終局したときは見ていた局面を保ち、保存が確認できた場合だけ棋譜リンクを出す。
        const probeFinishedRecord = () => {
            if (!apiBaseUrl || staticFallbackController || archiveProbe) return;
            const controller = new AbortController();
            archiveProbe = controller;
            const check = async (retryOnNotFound: boolean): Promise<void> => {
                try {
                    const game = await readSavedGame(controller.signal);
                    if (controller.signal.aborted || game.meta.gameId !== gameId) return;
                    parseCsaGameRecord(game.csa);
                    setState((prev) => ({ ...prev, savedRecordReady: true }));
                } catch (error) {
                    if (
                        !controller.signal.aborted &&
                        retryOnNotFound &&
                        error instanceof RshogiGameNotFoundError
                    ) {
                        archiveRetry = setTimeout(() => void check(false), 1500);
                    }
                }
            };
            void check(true);
        };
        // 局面か指し手が届いた（ライブの対局が始まっている）。確認中なら、その結果は捨てる。
        let liveStarted = false;
        const markLiveStarted = () => {
            liveStarted = true;
            notStartedProbe?.abort();
        };
        const probeArchivedGame = () => {
            if (notStartedProbe || staticFallbackController || liveStarted) return;
            const controller = new AbortController();
            notStartedProbe = controller;
            void (async () => {
                let game: RshogiGame;
                try {
                    game = await readSavedGame(controller.signal);
                } catch {
                    return;
                }
                if (controller.signal.aborted || liveStarted || staticFallbackController) return;
                // 中継していない対局の棋譜。ライブの接続は閉じ、保存済み棋譜を出す。
                staticFallbackController = controller;
                session?.disconnect();
                setState((prev) => ({ ...prev, connectionState: "closed", lastError: undefined }));
                showStaticGame("not-started", game);
            })();
        };
        // 取得した保存済み棋譜を読み、静的表示へ切り替える。
        const showStaticGame = (reason: RshogiLiveStaticFallbackReason, game: RshogiGame) => {
            let startSfen: string;
            let checkmatedSide: Player | undefined;
            let moves: string[];
            let moveData: (ReviewMoveEval | undefined)[];
            try {
                const record = parseCsaGameRecord(game.csa);
                startSfen = record.startSfen;
                checkmatedSide = record.checkmatedSide;
                moves = record.moves;
                moveData = csaAnnotationsToMoveData(record.annotations);
            } catch (parseError) {
                console.error("保存済みの棋譜の解析に失敗", parseError);
                const detail = csaParseIssueText(parseError);
                const errorMessage =
                    detail === null
                        ? t("viewer.live.recordLoadError")
                        : t("viewer.live.recordParseError", { detail });
                setState((prev) => ({
                    ...prev,
                    staticFallback:
                        prev.snapshot && reason === "terminal-snapshot"
                            ? undefined
                            : {
                                  status: "error",
                                  reason,
                                  errorMessage,
                              },
                }));
                return;
            }
            setState((prev) => ({
                ...prev,
                staticFallback: {
                    status: "ready",
                    reason,
                    game,
                    startSfen,
                    checkmatedSide,
                    moves,
                    moveData,
                },
            }));
        };
        const loadStaticFallback = (reason: RshogiLiveStaticFallbackReason) => {
            if (staticFallbackController) return;
            staticFallbackController = new AbortController();
            setState((prev) => ({
                ...prev,
                connectionState: "closed",
                staticFallback: { status: "loading", reason },
                lastError: undefined,
            }));
            void (async () => {
                const controller = staticFallbackController;
                if (!controller) return;
                try {
                    const game = await readSavedGame(controller.signal);
                    if (controller.signal.aborted) return;
                    showStaticGame(reason, game);
                } catch (error) {
                    if (controller.signal.aborted) return;
                    if (error instanceof RshogiGameNotFoundError) {
                        setState((prev) => ({
                            ...prev,
                            // 棋譜つき terminal snapshot を表示中の一時的 404 のみ非表示
                            // (snapshot 表示を維持)。0手 snapshot や reconnect 上限起因の
                            // 404 は not-found を表示する。
                            staticFallback:
                                prev.snapshot &&
                                reason === "terminal-snapshot" &&
                                prev.snapshot.moves.length > 0
                                    ? undefined
                                    : { status: "not-found", reason },
                        }));
                        return;
                    }
                    console.error("保存済みの棋譜の取得に失敗", error);
                    setState((prev) => ({
                        ...prev,
                        staticFallback:
                            prev.snapshot && reason === "terminal-snapshot"
                                ? undefined
                                : {
                                      status: "error",
                                      reason,
                                      errorMessage: t("viewer.live.recordLoadError"),
                                  },
                    }));
                }
            })();
        };
        const callbacks: RshogiLiveCallbacks = {
            onSnapshot(snapshot) {
                if (snapshot.notStarted) probeArchivedGame();
                else markLiveStarted();
                const summary = summarizeMoveDetails(snapshot.moveDetails);
                const timeControl = snapshot.meta.timeControl;
                // 本体残 0 かつ秒読み方式なら、遅れて参加した観戦者にも
                // 秒読み表示を即座に出せるよう inByoyomi を派生する。
                const clocks: LiveClocks = {
                    sente: snapshot.clocks.sente,
                    gote: snapshot.clocks.gote,
                    sideToMove: snapshot.clocks.sideToMove,
                    senteInByoyomi: deriveInByoyomi(snapshot.clocks.sente, timeControl),
                    goteInByoyomi: deriveInByoyomi(snapshot.clocks.gote, timeControl),
                };
                const nowMs = Date.now();
                setState((prev) => ({
                    ...prev,
                    snapshot,
                    moves: snapshot.moves,
                    // snapshot は全置換。全手分の付随情報 (moveData) も moveDetails から再導出。
                    moveEvals: moveDetailsToEvals(snapshot.moveDetails),
                    result: snapshot.finalResult ?? prev.result,
                    checkmatedSide:
                        (snapshot.finalResult ?? prev.result)
                            ? deriveLiveCheckmatedSide(snapshot, snapshot.moves)
                            : undefined,
                    clocks,
                    // 開始前の空の時計からは、開始時刻を引き継がない。
                    clockAnchorAtMs:
                        prev.moves.length === snapshot.moves.length &&
                        !(prev.snapshot?.notStarted && prev.moves.length === 0)
                            ? resyncClockAnchor(prev.clocks, prev.clockAnchorAtMs, clocks, nowMs)
                            : nowMs,
                    lastError: undefined,
                    // snapshot は全置換なので eval/消費秒も moveDetails から再導出する。
                    latestEvalCp: summary.latestEvalCp,
                    lastMoveElapsedSec: summary.lastMoveElapsedSec,
                    // つながり直しても手が進んでいなければ、同じ手番を考え続けている。
                    thinkingSinceMs:
                        prev.moves.length === snapshot.moves.length
                            ? prev.thinkingSinceMs
                            : undefined,
                }));
            },
            onMove({ csaMove, elapsedSec }) {
                markLiveStarted();
                setState((prev) => {
                    const timeControl = prev.snapshot?.meta.timeControl;
                    return {
                        ...prev,
                        moves: [...prev.moves, csaMove],
                        // 新規手を付随情報配列にも追加 (この時点では消費秒のみ、eval は後追い)。
                        moveEvals: appendMoveEval(prev.moveEvals, elapsedSec),
                        // broadcast move 到着時は旧サーバー互換のため、手番側 (= mover) の
                        // 時計を T<elapsedSec> から暫定更新する。新サーバーでは直後の
                        // ##[CLOCK] → onClock が ms 粒度の権威値で上書きする。
                        clocks: prev.clocks
                            ? applyMoveToClocks(
                                  prev.clocks,
                                  timeControl,
                                  prev.clocks.sideToMove,
                                  elapsedSec,
                              )
                            : prev.clocks,
                        clockAnchorAtMs: Date.now(),
                        lastMoveElapsedSec: elapsedSec,
                        thinkingSinceMs: Date.now(),
                    };
                });
            },
            onMoveComment({ ply, comment }) {
                setState((prev) => ({
                    ...prev,
                    latestEvalCp: comment.evalCp ?? prev.latestEvalCp,
                    // 該当 ply の付随情報へ eval を後追いで書き込む (scoreboard とは独立)。
                    moveEvals: setMoveEvalAtPly(prev.moveEvals, ply, comment),
                }));
            },
            onClock({ remainingMs, sideToMove }) {
                setState((prev) => {
                    // snapshot 完了直後と各 broadcast move 直後に届く権威時計で再同期する。
                    // prev.snapshot から timeControl を引き、本体残 0 の秒読み局面も即座に
                    // 秒読み表示へ乗せる。旧サーバーでは snapshot 時だけ呼ばれ、各 move は
                    // applyMoveToClocks の暫定計算を継続するため後方互換を保つ。
                    const timeControl = prev.snapshot?.meta.timeControl;
                    const clocks: LiveClocks = {
                        sente: remainingMs.sente,
                        gote: remainingMs.gote,
                        sideToMove,
                        senteInByoyomi: deriveInByoyomi(remainingMs.sente, timeControl),
                        goteInByoyomi: deriveInByoyomi(remainingMs.gote, timeControl),
                    };
                    return {
                        ...prev,
                        clocks,
                        clockAnchorAtMs: resyncClockAnchor(
                            prev.clocks,
                            prev.clockAnchorAtMs,
                            clocks,
                            Date.now(),
                        ),
                    };
                });
            },
            onEnd(result) {
                if (hasSavedRecordLink) probeFinishedRecord();
                setState((prev) => ({
                    ...prev,
                    result,
                    // terminal snapshot で判定済みなら、その結果を再利用する。
                    checkmatedSide: prev.result
                        ? prev.checkmatedSide
                        : deriveLiveCheckmatedSide(prev.snapshot, prev.moves),
                }));
            },
            onConnectionState(connState) {
                setState((prev) => ({ ...prev, connectionState: connState }));
            },
            onError(err) {
                const lastError = streamErrorText(err);
                setState((prev) => ({
                    ...prev,
                    ...(prev.staticFallback?.status === "loading" &&
                    prev.staticFallback.reason === "terminal-snapshot"
                        ? {}
                        : {
                              lastError,
                          }),
                }));
            },
            onStaticFallbackRequested(reason) {
                loadStaticFallback(reason);
            },
        };
        let session: RshogiLiveSession | null = null;
        try {
            session = subscribeRshogiLiveGame(gameId, { apiBaseUrl }, callbacks);
        } catch (err) {
            const lastError = streamErrorText(err);
            setState((prev) => ({
                ...prev,
                lastError,
                connectionState: "closed",
            }));
        }
        sessionRef.current = session;
        return () => {
            staticFallbackController?.abort();
            notStartedProbe?.abort();
            archiveProbe?.abort();
            clearTimeout(archiveRetry);
            session?.disconnect();
            sessionRef.current = null;
        };
    }, [request, apiBaseUrl, fetchOverride, hasSavedRecordLink]);

    // 終局が確定したら購読を明示的に閉じる。終局済 DO は「接続成功→即 close」を
    // 繰り返すことがあり、これを止めないと connected↔reconnecting を往復し続ける。
    useEffect(() => {
        if (state.result) {
            sessionRef.current?.disconnect();
        }
    }, [state.result]);

    // 対局がまだ始まっていない部屋を見ている（指し手が届けば始まったとみなす）。
    const waitingForStart =
        state.snapshot?.notStarted === true && state.moves.length === 0 && !state.result;

    // 進行中の対局を見ている間は、画面が消えてロックされないようにする。つながらなかった
    // （局面を一度も受け取れずに閉じた）ときは、エラーの画面なので消灯を止めない。
    useScreenWakeLock(
        !state.result &&
            !state.staticFallback &&
            state.snapshot !== null &&
            !waitingForStart &&
            state.connectionState !== "closed",
    );

    // 時計を表示しない開始待ちと、終局後・時計の未取得時は補間の再描画を止める。接続が切れた後は、
    // 指し手が届かず残り時間が分からないので、切れたときの時計のまま止める。
    const disconnected = state.connectionState === "closed";
    useEffect(() => {
        if (waitingForStart || state.result || !state.clocks || disconnected) return;
        const id = setInterval(() => {
            setTickMs(Date.now());
        }, 500);
        return () => {
            clearInterval(id);
        };
    }, [waitingForStart, state.result, state.clocks, disconnected]);

    const elapsedSinceAnchor =
        state.clockAnchorAtMs !== null ? Math.max(0, tickMs - state.clockAnchorAtMs) : 0;
    const thinkingMs =
        state.thinkingSinceMs !== undefined && !disconnected
            ? Math.max(0, tickMs - state.thinkingSinceMs)
            : undefined;

    // つなぎ直しても、局面・時計・見ている手は残す。
    const reconnect =
        apiBaseUrl && disconnected && !state.result
            ? () => {
                  setState((prev) => ({
                      ...prev,
                      connectionState: "connecting",
                      lastError: undefined,
                      staticFallback: undefined,
                  }));
                  setRequest({ gameId });
              }
            : undefined;

    const renderPlayAction = (startSfen: string): ReactElement | undefined =>
        onPlayFromPosition && (
            <PlayFromPositionButton
                onClick={() => onPlayFromPosition(shownPosition.getShownPosition(startSfen))}
            />
        );
    const sheetInfo = (meta: RshogiGameMeta, gameInfo: ReactElement): ReactElement => (
        <div className="flex flex-col gap-3">
            <RshogiLivePlayerNames meta={meta} />
            {gameInfo}
        </div>
    );
    // 2 列の幅では、対局情報もシートの中に出る。
    const leftInfo = (meta: RshogiGameMeta, gameInfo: ReactElement): ReactElement =>
        columns === "two" ? sheetInfo(meta, gameInfo) : gameInfo;
    const renderMobileGameInfo = (
        meta: RshogiGameMeta,
        gameInfo: ReactElement,
        playAction: ReactElement | undefined,
        recordReady: boolean,
    ): ReactElement => (
        <>
            <MobileGameInfo footer={playAction}>{sheetInfo(meta, gameInfo)}</MobileGameInfo>
            {savedRecordLink && <SavedRecordAction link={savedRecordLink} ready={recordReady} />}
        </>
    );
    // 3 列の幅では対局情報の結果の隣、2 列の幅では盤の上の行、スマホでは盤の下の操作の行に出す。
    const infoRecordLink = columns === "three" ? savedRecordLink : undefined;
    const rowRecordLink = columns === "two" && savedRecordLink && (
        <Button asChild variant="outline" className="h-8 px-3">
            {savedRecordLink}
        </Button>
    );

    if (state.staticFallback?.status === "ready") {
        const { game, startSfen, moves, moveData, checkmatedSide } = state.staticFallback;
        const result = resolveDisplayedResult(game.meta.result, checkmatedSide);
        const finished =
            result !== undefined ||
            game.meta.endedAtMs !== undefined ||
            state.staticFallback.reason === "terminal-snapshot";
        const gameInfo = (
            <RshogiLiveMetaPanel
                meta={game.meta}
                result={result}
                savedRecordLink={finished ? infoRecordLink : undefined}
            />
        );
        const playAction = renderPlayAction(startSfen);
        return (
            <div className="flex flex-col gap-2" data-static-fallback={state.staticFallback.reason}>
                {header}
                <ShogiMatch
                    engineOptions={engineOptions}
                    manifestUrl={manifestUrl}
                    aiIconUrl={aiIconUrl}
                    fetchLegalMoves={fetchLegalMoves}
                    onRequestNnueFilePath={onRequestNnueFilePath}
                    isDevMode={isDevMode}
                    defaultSides={{
                        sente: { role: "human" },
                        gote: { role: "human" },
                    }}
                    // 保存済み棋譜に切り替えても評価値・消費時間を落とさない。
                    initialReview={{
                        sfen: startSfen,
                        moves,
                        moveData,
                        source: game,
                        record: rshogiReviewRecord(game.meta, startSfen, moves.length),
                    }}
                    reviewMode={true}
                    spectateMode={true}
                    // 棋譜を見るだけの画面なので、対局開始・棋譜読込・局面編集などは出さない。
                    viewerMode={true}
                    onPositionSnapshot={shownPosition.handlePositionSnapshot}
                    mobileHeaderContent={
                        <RshogiLiveMobileHeader
                            meta={game.meta}
                            clocks={null}
                            elapsedSinceAnchor={0}
                            connectionState="closed"
                            result={result}
                            archived
                        />
                    }
                    // 観戦中と同じ場所を取り、保存済みの棋譜に替わっても盤を動かさない。
                    reviewTopContent={
                        <RshogiLiveScoreboard
                            meta={game.meta}
                            startSfen={startSfen}
                            moves={moves}
                            clocks={null}
                            elapsedSinceAnchor={0}
                            connectionState="closed"
                            result={result}
                            archived
                        />
                    }
                    reviewLeftContent={leftInfo(game.meta, gameInfo)}
                    reviewPrimaryAction={finished && rowRecordLink}
                    reviewSecondaryActions={playAction}
                    mobileReviewActions={renderMobileGameInfo(
                        game.meta,
                        gameInfo,
                        playAction,
                        finished,
                    )}
                />
            </div>
        );
    }

    const displayedResult = resolveDisplayedResult(state.result, state.checkmatedSide, "live");
    if (!state.snapshot) {
        // 初回 snapshot 受信前のローディング表示。
        // `packages/ui/AGENTS.md` の規約に従い、コンポーネント自身は margin
        // (`mx-auto` 等) を持たず、配置は親側に任せる。
        // 対局が無いときの案内は、保存済みの棋譜を探した結果のほうに出す。
        const gameMissing = state.staticFallback?.reason === "not-found";
        return (
            <div className="flex max-w-[480px] flex-col gap-2 px-4 py-10 text-sm text-wafuu-sumi-light">
                {header}
                {!gameMissing && (
                    <div className="flex items-center gap-2">
                        <span
                            className={`rounded px-2 py-0.5 text-xs ${CONNECTION_BADGE_CLASS[state.connectionState]}`}
                        >
                            {t(CONNECTION_LABEL[state.connectionState])}
                        </span>
                    </div>
                )}
                {state.connectionState !== "closed" && !state.staticFallback && (
                    <p>{t("viewer.live.waitingForPositionMessage")}</p>
                )}
                {state.staticFallback?.status === "loading" && (
                    <p>{t("viewer.live.loadingRecordMessage")}</p>
                )}
                {/* つなぎ直しの上限では、終局したとは限らない。 */}
                {state.staticFallback?.status === "not-found" &&
                    state.staticFallback.reason !== "reconnect-limit-reached" && (
                        <p className={gameMissing ? "text-wafuu-sumi" : "text-destructive"}>
                            {gameMissing
                                ? t("viewer.live.gameMissingMessage")
                                : t("viewer.live.finishedRecordMissingMessage")}
                        </p>
                    )}
                {state.staticFallback?.status === "error" && (
                    <p className="text-destructive">{state.staticFallback.errorMessage}</p>
                )}
                {state.lastError && !gameMissing && (
                    <p className="text-destructive">
                        {t("viewer.live.errorLabel", { detail: state.lastError })}
                    </p>
                )}
                <div className="flex flex-wrap gap-2">
                    {gameMissing && listLink && (
                        <Button asChild variant="outline" size="sm">
                            {listLink}
                        </Button>
                    )}
                    {reconnect && (
                        <Button variant="outline" size="sm" onClick={reconnect}>
                            {t(gameMissing ? "common.retryButton" : "viewer.live.reconnectButton")}
                        </Button>
                    )}
                </div>
            </div>
        );
    }

    const meta = state.snapshot.meta;
    const liveStartSfen = state.snapshot.startSfen;
    const recordReady = state.savedRecordReady === true;
    const gameInfo = (
        <RshogiLiveMetaPanel
            meta={meta}
            result={displayedResult}
            latestLine={{
                startSfen: liveStartSfen,
                moves: state.moves,
                moveEvals: state.moveEvals,
            }}
            savedRecordLink={recordReady ? infoRecordLink : undefined}
        />
    );
    const playAction = renderPlayAction(liveStartSfen);
    const notice = reconnect && state.lastError;
    // 指し手の無い棋譜の欄に出す文。PC の開始待ちの案内はスコアボードに出る。
    const emptyNote =
        displayedResult && state.staticFallback?.status === "not-found" ? (
            <span className="line-clamp-2 text-xs leading-4">
                {t("viewer.live.unsavedRecordMessage", {
                    resultText: formatResultText(meta, displayedResult),
                })}
            </span>
        ) : waitingForStart && !reconnect && columns === "stacked" ? (
            <WaitingHint listLink={listLink} />
        ) : undefined;

    return (
        <div className="flex flex-col gap-2">
            {header}
            <ShogiMatch
                engineOptions={engineOptions}
                manifestUrl={manifestUrl}
                aiIconUrl={aiIconUrl}
                fetchLegalMoves={fetchLegalMoves}
                onRequestNnueFilePath={onRequestNnueFilePath}
                isDevMode={isDevMode}
                defaultSides={{
                    sente: { role: "human" },
                    gote: { role: "human" },
                }}
                initialReview={{
                    // 後手番開始・駒落ち・途中局面からの対局では、平手ではない。
                    sfen: liveStartSfen,
                    record: rshogiReviewRecord(
                        meta,
                        liveStartSfen,
                        state.moves.length,
                        state.result,
                    ),
                    moves: state.moves,
                    // 各手の評価値・消費秒。棋譜評価値カラム・評価値グラフを点灯させる。
                    moveData: state.moveEvals,
                    source: state.snapshot,
                }}
                reviewMode={true}
                // 観戦は表示設定を別名前空間で扱い、棋譜評価値カラムを既定 ON にする。
                spectateMode={true}
                mobileHeaderContent={
                    <RshogiLiveMobileHeader
                        meta={meta}
                        // 始まる前は時計の値が無い（0 のまま）。終局後は止まった時計より名前を読ませる。
                        clocks={waitingForStart || state.result ? null : state.clocks}
                        elapsedSinceAnchor={elapsedSinceAnchor}
                        connectionState={state.connectionState}
                        result={state.result}
                        latestEvalCp={state.latestEvalCp}
                        thinkingMs={thinkingMs}
                        waiting={waitingForStart}
                        notice={notice}
                        onReconnect={reconnect}
                    />
                }
                reviewTopContent={
                    <RshogiLiveScoreboard
                        meta={meta}
                        startSfen={liveStartSfen}
                        moves={state.moves}
                        // 始まる前は時計の値が無い（0 のまま）ので出さない。
                        clocks={waitingForStart ? null : state.clocks}
                        elapsedSinceAnchor={elapsedSinceAnchor}
                        connectionState={state.connectionState}
                        result={state.result}
                        latestEvalCp={state.latestEvalCp}
                        lastMoveElapsedSec={state.lastMoveElapsedSec}
                        thinkingMs={thinkingMs}
                        waiting={waitingForStart}
                        notice={notice}
                        onReconnect={reconnect}
                        listLink={listLink}
                    />
                }
                // 観戦は見るだけの画面なので、対局開始・棋譜読込・局面編集などは出さない。
                viewerMode={true}
                onPositionSnapshot={shownPosition.handlePositionSnapshot}
                reviewEmptyNote={emptyNote}
                mobileReviewActions={renderMobileGameInfo(meta, gameInfo, playAction, recordReady)}
                reviewLeftContent={leftInfo(meta, gameInfo)}
                reviewPrimaryAction={recordReady && rowRecordLink}
                reviewSecondaryActions={playAction}
            />
        </div>
    );
}
