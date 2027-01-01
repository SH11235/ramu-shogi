import type { RoomInfo } from "@shogi/api-contract";
import { cn } from "@shogi/design-system";
import { type SimpleMessageId, t } from "@shogi/i18n";
import {
    type GameResult,
    getStoredSeat,
    removeStoredResumeToken,
    removeStoredSeat,
    type Seat,
} from "@shogi/match-client";
import {
    ConnectionLostNotice,
    OnlineGameView,
    onlineStartSfenProblem,
    PositionPresetSelector,
    useRoomConnection,
} from "@shogi/ui";
import { Button } from "@shogi/ui/components/button";
import { useClipboardCopy } from "@shogi/ui/hooks/useClipboardCopy";
import { studyErrorText } from "@shogi/ui/study/errors";
import { getRouteApi, Link, useNavigate, useParams, useRouter } from "@tanstack/react-router";
import type { ReactElement, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { alertDialog } from "../../components/AppDialogs";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PAGE_TITLE_CLASS } from "../../components/PageHeading";
import { useAccountNnue } from "../../hooks/useAccountNnue";
import { syncProfileDisplayNameIfNeeded, useAuthSession } from "../../hooks/useAuthSession";
import { getLocalPlayerName, saveLocalPlayerName } from "../../hooks/useLocalPlayerName";
import { useOnlineAnalysis } from "../../hooks/useOnlineAnalysis";
import { isUnauthorizedError } from "../../lib/sessionExpiredMessage";
import { usageClient } from "../../platform/usage";
import { MessageSizers } from "./MessageSizers";
import { RoomSettingsSummary } from "./RoomSettingsSummary";

const nnueManifestUrl: string = (() => {
    const value = import.meta.env.VITE_NNUE_MANIFEST_URL as string | undefined;
    if (!value) {
        throw new Error("VITE_NNUE_MANIFEST_URL is required.");
    }
    return value;
})();

// ─── ルートAPI（loaderData アクセス用） ──────────────────────────────────────

const routeApi = getRouteApi("/online/$roomId");

// ─── サブコンポーネント ───────────────────────────────────────────────────────

function InviteLinkSection({ inviteUrl }: { inviteUrl: string }): ReactElement {
    const inputRef = useRef<HTMLInputElement>(null);
    const { result, copy } = useClipboardCopy();
    const failed = result === "failed";
    // 狭い幅では URL の全体が入らないので、見分けに使う末尾の部屋の ID が見える位置に寄せておく
    useEffect(() => {
        const input = inputRef.current;
        if (input) input.scrollLeft = input.scrollWidth;
    }, [inviteUrl]);
    return (
        <div className="flex flex-col gap-1">
            {/* 失敗の文は題と入れ替える。長いほうの高さを初めから取り、押しても欄とボタンを動かさない */}
            <div className="grid items-end">
                <label
                    htmlFor="room-invite-url"
                    className={cn(
                        "col-start-1 row-start-1 text-sm font-medium text-wafuu-sumi",
                        failed && "opacity-0",
                    )}
                >
                    {t("online.room.inviteLinkLabel")}
                </label>
                <p
                    role={failed ? "alert" : undefined}
                    aria-hidden={!failed}
                    className={cn(
                        "col-start-1 row-start-1 text-xs text-destructive",
                        !failed && "invisible",
                    )}
                >
                    {t("online.room.inviteCopyError")}
                </p>
            </div>
            <div className="flex gap-2">
                <input
                    id="room-invite-url"
                    ref={inputRef}
                    readOnly
                    value={inviteUrl}
                    className="flex h-10 min-w-0 flex-1 rounded-md border border-input bg-muted px-3 py-2 text-xs text-wafuu-sumi-light"
                />
                <Button
                    type="button"
                    className="shrink-0"
                    onClick={(event) => {
                        const previousFocus = document.activeElement;
                        const button = event.currentTarget;
                        void copy(inviteUrl, () => {
                            if (
                                document.activeElement !== previousFocus &&
                                document.activeElement !== button
                            )
                                return;
                            inputRef.current?.focus();
                            inputRef.current?.select();
                        });
                    }}
                >
                    {/* 成功の文言の幅を初めから取り、押しても URL の欄を縮めない */}
                    <span className="grid text-center">
                        <span aria-hidden="true" className="invisible col-start-1 row-start-1">
                            {t("online.room.copiedStatus")}
                        </span>
                        <span className="col-start-1 row-start-1">
                            {result === "copied"
                                ? t("online.room.copiedStatus")
                                : t("common.copyButton")}
                        </span>
                    </span>
                </Button>
            </div>
        </div>
    );
}

type RoomPlayer = { name: string; online: boolean } | null;

function presenceLabel(player: NonNullable<RoomPlayer>): string {
    return player.online ? t("online.room.presentLabel") : t("online.room.awayLabel");
}

/** 対局者の欄。children は、同じ箱の下の行に置く待機中の案内と操作 */
function PlayersStatusSection({
    players,
    showsPresence,
    presenceStale = false,
    children,
}: {
    players: { b: RoomPlayer; w: RoomPlayer };
    showsPresence: boolean;
    /** 接続が切れて、今の在席が分からない。場所は残し、名前の切れ方を変えない */
    presenceStale?: boolean;
    children?: ReactNode;
}): ReactElement {
    const row = (player: RoomPlayer, label: string, labelClass: string): ReactElement => (
        <div className="flex h-7 items-center gap-2 text-sm">
            <span className={cn("shrink-0 font-medium", labelClass)}>{label}</span>
            {player ? (
                <span className="min-w-0 truncate font-medium text-wafuu-sumi">{player.name}</span>
            ) : (
                <span className="text-wafuu-sumi-light">{t("online.room.openSeatLabel")}</span>
            )}
            {player && showsPresence && (
                <span
                    className={cn(
                        "ml-auto shrink-0 text-xs",
                        player.online ? "text-status-success" : "text-wafuu-sumi-light",
                        presenceStale && "invisible",
                    )}
                >
                    {presenceLabel(player)}
                </span>
            )}
        </div>
    );
    return (
        <div className="rounded-lg border border-border bg-card px-3">
            <div className="py-1">
                {row(players.b, t("online.room.senteSlotLabel"), "text-wafuu-shu")}
                {row(players.w, t("online.room.goteSlotLabel"), "text-wafuu-ai")}
            </div>
            {children}
        </div>
    );
}

// 待機中の案内の枠に出る文。これが収まる高さを枠に取る
const WAITING_MESSAGE_SIZERS = [
    "onlineGame.connection.reconnectingMessage",
    "online.room.connectedMessage",
    "online.room.waitingForReturnMessage",
    "online.room.leavingSeatMessage",
    "online.room.leaveSeatError",
] satisfies SimpleMessageId[];

function WaitingStatusRow({
    message,
    failed,
    canLeave,
    onLeave,
}: {
    message: SimpleMessageId;
    failed: boolean;
    canLeave: boolean;
    /** 観戦者は席を持たないので省く */
    onLeave?: () => void;
}): ReactElement {
    return (
        <div className="flex min-h-12 items-center gap-3 border-t border-border py-1.5">
            {/* 折り返しの決まりを枠に付け、高さを決める文と見せる文を同じ行数にする */}
            <div className="grid min-w-0 flex-1 items-center text-balance text-xs [word-break:auto-phrase]">
                <MessageSizers messages={WAITING_MESSAGE_SIZERS.map((id) => t(id))} />
                <p
                    role="status"
                    className={cn(
                        "col-start-1 row-start-1",
                        failed ? "text-destructive" : "text-wafuu-sumi-light",
                    )}
                >
                    {t(message)}
                </p>
            </div>
            {onLeave && (
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="shrink-0"
                    disabled={!canLeave}
                    onClick={onLeave}
                >
                    {t("online.room.leaveSeatButton")}
                </Button>
            )}
        </div>
    );
}

// 枠に出る文のうち長いもの。これが収まる高さを枠に取る
const JOIN_MESSAGE_SIZERS = [
    "online.room.syncError",
    "online.room.timeoutError",
    "online.room.saveNameError",
    "online.room.waitingForJoinReplyMessage",
    "online.room.nameRequiredMessage",
    "onlineGame.room.seatLeftElsewhereMessage",
    "common.sessionExpiredError",
] satisfies SimpleMessageId[];

function SeatButton({
    side,
    player,
    rejoinable,
    connecting,
    disabled,
    describedBy,
    onJoin,
}: {
    side: "b" | "w";
    player: RoomPlayer;
    /** 埋まっていても、返事を受け取れなかった自分の席かもしれない */
    rejoinable: boolean;
    connecting: boolean;
    disabled: boolean;
    describedBy: string | undefined;
    onJoin: () => void;
}): ReactElement {
    const joinLabel =
        side === "b" ? t("online.room.joinAsSenteButton") : t("online.room.joinAsGoteButton");
    const seatLabel = side === "b" ? t("common.senteLabel") : t("common.goteLabel");
    const taken = player !== null && !rejoinable;
    return (
        <Button
            type="button"
            variant={taken ? "outline" : "secondary"}
            disabled={disabled || taken}
            aria-describedby={describedBy}
            onClick={onJoin}
            className={cn(
                "h-14 min-w-0 flex-col gap-0.5 px-2 py-1",
                // 埋まった席は、押せないことより誰がいるかを読ませる
                taken && "disabled:opacity-100",
            )}
        >
            <span className="font-semibold">
                {connecting ? t("online.room.connectingMessage") : taken ? seatLabel : joinLabel}
            </span>
            <span className="flex w-full min-w-0 justify-center gap-1.5 text-xs font-normal text-wafuu-sumi-light">
                {player ? (
                    <>
                        <span className="min-w-0 truncate">{player.name}</span>
                        <span className="shrink-0">{presenceLabel(player)}</span>
                    </>
                ) : (
                    t("online.room.openSeatLabel")
                )}
            </span>
        </Button>
    );
}

function JoinFormSection({
    joinName,
    onJoinNameChange,
    isJoining,
    joinSeat,
    nameSaveError,
    joinError,
    waitingForJoinReply,
    unansweredSeats,
    players,
    onJoin,
}: {
    joinName: string;
    onJoinNameChange: (name: string) => void;
    isJoining: boolean;
    joinSeat: "b" | "w" | "s";
    nameSaveError: string | null;
    joinError: string | null;
    waitingForJoinReply: boolean;
    unansweredSeats: readonly ("b" | "w")[];
    players: { b: RoomPlayer; w: RoomPlayer };
    onJoin: (seat: "b" | "w" | "s") => void;
}): ReactElement {
    const nameInputRef = useRef<HTMLInputElement>(null);
    const [triedWithoutName, setTriedWithoutName] = useState(false);
    const nameMissing = !joinName.trim();
    // 開いた時点では誤りとして見せず、参加しようとしてから赤くする
    const nameRefused = nameMissing && triedWithoutName;
    // 名前を求める文が出ているあいだは、前に断られた理由より今直すべきことを出す
    const message = nameMissing ? null : (nameSaveError ?? joinError);
    const describedBy = nameMissing ? "join-name-hint" : undefined;
    const join = (seat: "b" | "w" | "s") => {
        if (!nameMissing) {
            onJoin(seat);
            return;
        }
        setTriedWithoutName(true);
        nameInputRef.current?.focus();
    };
    const seatButton = (side: "b" | "w"): ReactElement => (
        <SeatButton
            side={side}
            player={players[side]}
            rejoinable={unansweredSeats.includes(side)}
            connecting={isJoining && joinSeat === side}
            disabled={isJoining}
            describedBy={describedBy}
            onJoin={() => join(side)}
        />
    );
    return (
        <section aria-labelledby="join-heading" className="flex flex-col gap-3">
            <h2 id="join-heading" className="sr-only">
                {t("online.room.joinHeading")}
            </h2>
            <div className="flex flex-col gap-1">
                <label htmlFor="join-name" className="text-sm font-medium text-wafuu-sumi">
                    {t("online.room.nameLabel")}
                    <span className="text-destructive">*</span>
                </label>
                <input
                    ref={nameInputRef}
                    id="join-name"
                    type="text"
                    value={joinName}
                    onChange={(e) => {
                        setTriedWithoutName(false);
                        onJoinNameChange(e.target.value);
                    }}
                    aria-invalid={nameRefused || undefined}
                    placeholder={t("online.room.namePlaceholder")}
                    maxLength={20}
                    disabled={isJoining}
                    aria-describedby={
                        message && nameSaveError
                            ? "join-name-hint join-name-error"
                            : "join-name-hint"
                    }
                    className="flex h-10 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50"
                />
                {/* 名前の説明・名前を求める文・失敗の理由を同じ枠で入れ替える。長い文を見えない形で重ねて
                    高さにし、文が替わってもボタンを動かさない。名前欄に結ぶのは名前の保存に失敗した理由だけ */}
                <div className="grid text-xs">
                    <MessageSizers messages={JOIN_MESSAGE_SIZERS.map((id) => t(id))} />
                    <p
                        id="join-name-hint"
                        className={
                            message || waitingForJoinReply
                                ? "sr-only"
                                : cn(
                                      "col-start-1 row-start-1",
                                      nameRefused ? "text-destructive" : "text-wafuu-sumi-light",
                                  )
                        }
                    >
                        {nameMissing
                            ? t("online.room.nameRequiredMessage")
                            : t("online.join.nameHint")}
                    </p>
                    <p role="status" className="col-start-1 row-start-1 text-wafuu-sumi-light">
                        {waitingForJoinReply &&
                            !message &&
                            t("online.room.waitingForJoinReplyMessage")}
                    </p>
                    <p
                        id="join-name-error"
                        aria-live="assertive"
                        aria-atomic="true"
                        className="col-start-1 row-start-1 text-destructive"
                    >
                        {message}
                    </p>
                </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
                {seatButton("b")}
                {seatButton("w")}
                <Button
                    type="button"
                    variant="ghost"
                    disabled={isJoining}
                    aria-describedby={describedBy}
                    onClick={() => join("s")}
                    className="col-span-2"
                >
                    {isJoining && joinSeat === "s"
                        ? t("online.room.connectingMessage")
                        : t("online.room.watchButton")}
                </Button>
            </div>
        </section>
    );
}

/**
 * 棋譜のページ（/games/$gameId）をいま開けるか。開けるのは参加したときのアカウントでログイン中の
 * 対局者だけで、画面のログイン状態は失効やアカウントの切り替えを映さないので、サーバーに聞く。
 */
async function canOpenGameRecord(gameRecordId: string, signal: AbortSignal): Promise<boolean> {
    try {
        const response = await fetch(`/api/games/${encodeURIComponent(gameRecordId)}`, {
            credentials: "same-origin",
            signal,
        });
        return response.ok;
    } catch {
        return false;
    }
}

// ─── ページコンポーネント ──────────────────────────────────────────────────────

export default function RoomPage(): ReactElement {
    const { roomId } = useParams({ from: "/online/$roomId" });
    const roomInfo = routeApi.useLoaderData() as RoomInfo;
    const { session } = useAuthSession();
    const nnueAccount = useAccountNnue();

    const navigate = useNavigate();
    const router = useRouter();
    // 「棋譜を開く」で棋譜のページを開けるか確かめている間だけ持つ
    const openingReviewRef = useRef<{ roomId: string; controller: AbortController } | null>(null);
    const didAutofillNameRef = useRef(false);
    const [nameSaveError, setNameSaveError] = useState<string | null>(null);
    const [isPreparingJoin, setIsPreparingJoin] = useState(false);
    const [pendingJoinSeat, setPendingJoinSeat] = useState<"b" | "w" | "s" | null>(null);
    // 名前を保存している間だけ持つ参加の要求。部屋を離れると中止する
    const joinRequestRef = useRef<AbortController | null>(null);
    // 参加のフォームから対局者として参加を求めた部屋。切れたあとの再接続や、別の部屋への自動の復帰は数えない
    const joinRequestedRef = useRef<string | null>(null);

    const {
        joinName,
        setJoinName,
        joinSeat,
        isJoining,
        joinError,
        waitingForJoinReply,
        unansweredSeats,
        snapshot,
        joined,
        connectionLost,
        localStartSfen,
        appliedStartSfen,
        gamePhase,
        client,
        reconnecting,
        rejectedStartSfen,
        handleJoin,
        requestFullSnapshot,
        handleUpdateStartSfen,
        leaveState,
        handleLeave,
    } = useRoomConnection({
        roomId,
        roomStatus: roomInfo.status,
        roomPlayers: roomInfo.players,
        onSeatsChanged: () => void router.invalidate(),
    });

    useEffect(() => {
        if (didAutofillNameRef.current || joined) return;

        const autofillName = session?.authenticated
            ? session.user.displayName
            : getLocalPlayerName();

        if (!autofillName.trim() || joinName.trim()) return;
        setJoinName(autofillName);
        didAutofillNameRef.current = true;
    }, [joined, joinName, session, setJoinName]);

    useEffect(() => {
        if (joinRequestedRef.current !== roomId) {
            joinRequestedRef.current = null;
            return;
        }
        if (!joined) return;
        joinRequestedRef.current = null;
        usageClient.track("online_room", { action: "join" });
    }, [joined, roomId]);

    async function handleJoinWithProfileSync(seat: "b" | "w" | "s"): Promise<void> {
        const trimmedName = joinName.trim();
        if (!trimmedName) return;

        setNameSaveError(null);
        setIsPreparingJoin(true);
        setPendingJoinSeat(seat);

        const request = new AbortController();
        joinRequestRef.current = request;
        const isNotAuthenticated = !session?.authenticated;
        try {
            if (isNotAuthenticated) saveLocalPlayerName(trimmedName);
            await syncProfileDisplayNameIfNeeded(session, trimmedName);
            // 保存を待つ間に部屋を離れていたら、本人のいない席に着かない
            if (request.signal.aborted) return;
            // 観戦（"s"）は対局への参加として数えない。参加はサーバーが受け付けた時点で数える
            joinRequestedRef.current = seat !== "s" ? roomId : null;
            handleJoin(seat);
            // ここから先の「接続中」は useRoomConnection が持つ。残すと、接続に失敗して
            // 参加フォームへ戻ったときに入力もボタンも無効のままになる
            setIsPreparingJoin(false);
            setPendingJoinSeat(null);
        } catch (saveError) {
            if (request.signal.aborted) return;
            setNameSaveError(
                isUnauthorizedError(saveError)
                    ? t("common.sessionExpiredError")
                    : t("online.room.saveNameError"),
            );
            setIsPreparingJoin(false);
            setPendingJoinSeat(null);
        }
    }

    useEffect(() => {
        return () => {
            joinRequestRef.current?.abort();
            setIsPreparingJoin(false);
            setPendingJoinSeat(null);
            setNameSaveError(null);
            // 確かめている間に画面を離れたら、応答が来ても遷移しない
            const opening = openingReviewRef.current;
            if (opening?.roomId === roomId) opening.controller.abort();
        };
    }, [roomId]);

    /** 同じブラウザの別のタブが対局中の席は、観戦や反対の席のこのタブを終えても残す */
    function forgetSeat(): void {
        if (getStoredSeat(roomId) !== joinSeat) return;
        removeStoredResumeToken(roomId);
        removeStoredSeat(roomId);
    }

    async function handleStartReview(data: {
        sfen: string;
        moves: string[];
        gameRecordId: string | null;
        moveElapsedMs?: number[];
        playerNames: { b: string; w: string };
        result: GameResult;
    }): Promise<void> {
        // 確かめている間にもう一度押されても、遷移を 2 回起こさない
        if (openingReviewRef.current) return;
        const opening = { roomId, controller: new AbortController() };
        openingReviewRef.current = opening;
        const { signal } = opening.controller;
        try {
            const { gameRecordId } = data;
            const canOpen =
                gameRecordId !== null &&
                joinSeat !== "s" &&
                (await canOpenGameRecord(gameRecordId, signal));
            if (signal.aborted) return;
            if (gameRecordId && canOpen) {
                // 保存された棋譜のページへ。解析や検討は、そこから研究ノートで行う。
                forgetSeat();
                void navigate({ to: "/games/$gameId", params: { gameId: gameRecordId } });
                return;
            }
            const { openStudyFromGameRecord, openStudyAtLastMove } = await import(
                "../../lib/studyEntry"
            );
            if (signal.aborted) return;
            const { studyId } = await openStudyFromGameRecord(
                {
                    id: null,
                    initialSfen: data.sfen,
                    moves: data.moves,
                    metadata: { moveElapsedMs: data.moveElapsedMs },
                    participants: [
                        { seat: "b", displayNameSnapshot: data.playerNames.b },
                        { seat: "w", displayNameSnapshot: data.playerNames.w },
                    ],
                    result: data.result,
                    startedAt: null,
                },
                { shouldCreate: () => !signal.aborted },
            );
            if (signal.aborted) return;
            await openStudyAtLastMove(studyId);
            if (signal.aborted) return;
            await navigate({ to: "/studies/$studyId", params: { studyId } });
            forgetSeat();
        } catch (error) {
            if (!signal.aborted) {
                void alertDialog({
                    title: t("online.room.openRecordError"),
                    description: studyErrorText(error),
                });
            }
        } finally {
            if (openingReviewRef.current === opening) openingReviewRef.current = null;
        }
    }

    const aiSupport = roomInfo.settings.aiSupport;
    const analysis = useOnlineAnalysis(
        aiSupport?.searchDepth ?? null,
        aiSupport?.searchTimeMs ?? null,
        roomInfo.settings.passRights,
    );
    const inviteUrl =
        typeof window !== "undefined" ? `${window.location.origin}/online/${roomId}` : "";

    // ─── レンダリング ──────────────────────────────────────────────────────────

    // 対局フェーズ: OnlineGameView にインプレース切り替え（WebSocket 維持）
    if (gamePhase === "playing" && snapshot && client) {
        return (
            <OnlineGameView
                key={roomId}
                client={client}
                snapshot={snapshot}
                seat={joinSeat as Seat}
                requestFullSnapshot={requestFullSnapshot}
                roomId={roomId}
                analysis={analysis}
                manifestUrl={nnueManifestUrl}
                nnueAccount={nnueAccount}
                aiIconUrl={`${import.meta.env.BASE_URL}ramu.jpeg`}
                onStartReview={(data) => void handleStartReview(data)}
                onExit={() => {
                    openingReviewRef.current?.controller.abort();
                    forgetSeat();
                    void navigate({ to: "/" });
                }}
            />
        );
    }

    if (connectionLost) {
        return (
            <>
                <PageHeader
                    items={[
                        { label: t("seo.siteName"), to: "/" },
                        { label: t("seo.feature.online.label"), to: "/online" },
                        { label: t("online.room.heading") },
                    ]}
                    right={<HeaderNav />}
                />
                <div className="mx-auto flex max-w-[480px] flex-col gap-5 px-4 py-8">
                    <h1 className={PAGE_TITLE_CLASS}>{t("online.room.heading")}</h1>
                    <ConnectionLostNotice reason="seat" />
                </div>
            </>
        );
    }

    const displayStartSfen = localStartSfen ?? roomInfo.settings.startSfen;
    const currentStartSfen = appliedStartSfen ?? roomInfo.settings.startSfen;
    const startSfenLabel = (() => {
        if (currentStartSfen === "startpos") return t("online.room.hirateLabel");
        if (currentStartSfen === "handicap:bishop") return t("online.room.bishopHandicapLabel");
        if (currentStartSfen === "handicap:rook") return t("online.room.rookHandicapLabel");
        if (currentStartSfen === "handicap:rook-bishop")
            return t("online.room.twoPieceHandicapLabel");
        return t("online.room.customPositionLabel");
    })();
    // 終局した部屋は、参加中なら上の対局画面で開く
    const finished = roomInfo.status === "finished";
    const players = snapshot?.players ?? roomInfo.players;
    const waiting = joined && !finished;
    const startSfenProblem = onlineStartSfenProblem(displayStartSfen);
    const opponent = joinSeat === "s" ? null : players[joinSeat === "b" ? "w" : "b"];
    const waitingMessage: SimpleMessageId = waitingForJoinReply
        ? "online.room.waitingForJoinReplyMessage"
        : reconnecting
          ? "onlineGame.connection.reconnectingMessage"
          : leaveState === "failed"
            ? "online.room.leaveSeatError"
            : leaveState === "leaving"
              ? "online.room.leavingSeatMessage"
              : opponent?.online === false
                ? "online.room.waitingForReturnMessage"
                : "online.room.connectedMessage";

    return (
        <>
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/" },
                    { label: t("seo.feature.online.label"), to: "/online" },
                    { label: t("online.room.heading") },
                ]}
                right={<HeaderNav />}
            />
            {waiting ? (
                <PageContainer
                    width="standard"
                    className="gap-x-8 gap-y-3 py-3 [@media(max-height:600px)]:gap-y-2 md:grid md:grid-cols-2 md:py-4 landscape-phone:grid landscape-phone:grid-cols-2 landscape-phone:gap-x-6 landscape-phone:gap-y-2 landscape-phone:py-3"
                >
                    <h1 className={cn(PAGE_TITLE_CLASS, "col-span-full")}>
                        {t("online.room.heading")}
                    </h1>
                    <div className="flex min-w-0 flex-col gap-3 [@media(max-height:600px)]:gap-2">
                        <InviteLinkSection key={roomId} inviteUrl={inviteUrl} />
                        <PlayersStatusSection
                            players={players}
                            showsPresence
                            presenceStale={reconnecting}
                        >
                            <WaitingStatusRow
                                message={waitingMessage}
                                failed={waitingMessage === "online.room.leaveSeatError"}
                                canLeave={!reconnecting && leaveState !== "leaving"}
                                onLeave={joinSeat === "s" ? undefined : handleLeave}
                            />
                        </PlayersStatusSection>
                    </div>
                    <div className="flex min-w-0 flex-col gap-3 [@media(max-height:600px)]:gap-2">
                        <RoomSettingsSummary
                            settings={roomInfo.settings}
                            startSfenLabel={joinSeat === "s" ? startSfenLabel : null}
                        />
                        {/* 選ぶ局面と入力の誤りで高さが変わるので、最後に置く */}
                        {joinSeat !== "s" && (
                            <div className="flex flex-col gap-1">
                                <div className="flex items-baseline justify-between gap-2">
                                    <span className="shrink-0 text-sm font-medium text-wafuu-sumi">
                                        {t("online.room.changeStartPositionButton")}
                                    </span>
                                    {/* 選んだ局面をサーバーが受理するまで、対局に使う局面を示す */}
                                    {displayStartSfen !== currentStartSfen && (
                                        // すぐ受理されるときに、一瞬だけ出て消えないよう遅らせる
                                        <span className="min-w-0 truncate text-xs text-wafuu-sumi-light animate-in fade-in duration-150 delay-300 fill-mode-backwards motion-reduce:animate-none">
                                            {t("online.room.currentStartPosition", {
                                                position: startSfenLabel,
                                            })}
                                        </span>
                                    )}
                                </div>
                                <PositionPresetSelector
                                    value={displayStartSfen}
                                    onChange={handleUpdateStartSfen}
                                    // 届かない変更を選ばせない。snapshot が届くまでは、今の開始局面も分からない
                                    disabled={reconnecting || snapshot === null}
                                    problem={
                                        startSfenProblem
                                            ? t("online.room.invalidStartPosition", {
                                                  problem: startSfenProblem,
                                              })
                                            : rejectedStartSfen !== null
                                              ? t("online.room.startPositionNotChangedError")
                                              : null
                                    }
                                />
                            </div>
                        )}
                    </div>
                </PageContainer>
            ) : (
                <PageContainer
                    width="form"
                    className="gap-4 py-4 landscape-phone:grid landscape-phone:max-w-[960px] landscape-phone:grid-cols-2 landscape-phone:gap-x-6 landscape-phone:py-3"
                >
                    <div className="flex min-w-0 flex-col gap-3">
                        <h1 className={PAGE_TITLE_CLASS}>
                            {finished ? t("online.room.finishedHeading") : t("online.room.heading")}
                        </h1>
                        {finished && (
                            <Link to="/online" className="w-fit text-sm text-primary underline">
                                {t("online.room.backToLobbyLink")}
                            </Link>
                        )}
                        <RoomSettingsSummary
                            settings={roomInfo.settings}
                            startSfenLabel={startSfenLabel}
                        />
                        {!finished && !players.b && !players.w && (
                            <p className="text-balance text-sm text-wafuu-sumi-light [word-break:auto-phrase]">
                                {t("online.room.chooseSeatMessage")}
                            </p>
                        )}
                    </div>
                    {finished ? (
                        <PlayersStatusSection players={players} showsPresence={false} />
                    ) : (
                        <JoinFormSection
                            joinName={joinName}
                            onJoinNameChange={(name) => {
                                setNameSaveError(null);
                                setJoinName(name);
                            }}
                            isJoining={isJoining || isPreparingJoin}
                            joinSeat={pendingJoinSeat ?? joinSeat}
                            nameSaveError={nameSaveError}
                            joinError={joinError}
                            waitingForJoinReply={waitingForJoinReply}
                            unansweredSeats={unansweredSeats}
                            players={players}
                            onJoin={(seat) => void handleJoinWithProfileSync(seat)}
                        />
                    )}
                </PageContainer>
            )}
        </>
    );
}
