import type { RoomInfo } from "@shogi/api-contract";
import { type SimpleMessageId, t } from "@shogi/i18n";
import {
    type GameResult,
    removeStoredResumeToken,
    removeStoredSeat,
    type Seat,
    type SnapshotPayload,
} from "@shogi/match-client";
import {
    ConnectionLostNotice,
    formatRshogiTimeControl,
    OnlineGameView,
    onlineStartSfenProblem,
    PositionPresetSelector,
    useRoomConnection,
} from "@shogi/ui";
import { isUnlimitedTimeControl } from "@shogi/ui/components/online-game-state";
import { studyErrorText } from "@shogi/ui/components/study-workspace/studyErrorText";
import { useClipboardCopy } from "@shogi/ui/hooks/useClipboardCopy";
import { getRouteApi, Link, useNavigate, useParams } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { useEffect, useRef, useState } from "react";
import { alertDialog } from "../../components/AppDialogs";
import { HeaderNav } from "../../components/HeaderNav";
import { PageHeader } from "../../components/PageHeader";
import { PAGE_TITLE_CLASS, SECTION_TITLE_CLASS } from "../../components/PageHeading";
import { useAccountNnue } from "../../hooks/useAccountNnue";
import { syncProfileDisplayNameIfNeeded, useAuthSession } from "../../hooks/useAuthSession";
import { getLocalPlayerName, saveLocalPlayerName } from "../../hooks/useLocalPlayerName";
import { useOnlineAnalysis } from "../../hooks/useOnlineAnalysis";
import { isUnauthorizedError } from "../../lib/sessionExpiredMessage";
import { usageClient } from "../../platform/usage";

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
    // 狭い幅では URL の全体が入らないので、見分けに使う末尾の部屋の ID が見える位置に寄せておく
    useEffect(() => {
        const input = inputRef.current;
        if (input) input.scrollLeft = input.scrollWidth;
    }, [inviteUrl]);
    return (
        <div className="flex flex-col gap-1">
            <label htmlFor="room-invite-url" className="text-sm font-medium text-wafuu-sumi">
                {t("online.room.inviteLinkLabel")}
            </label>
            <div className="flex gap-2">
                <input
                    id="room-invite-url"
                    ref={inputRef}
                    readOnly
                    value={inviteUrl}
                    className="flex h-10 min-w-0 flex-1 rounded-md border border-input bg-muted px-3 py-2 text-xs text-wafuu-sumi-light"
                />
                <button
                    type="button"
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
                    className="shrink-0 whitespace-nowrap rounded-md bg-secondary px-3 py-2 text-sm font-medium text-secondary-foreground shadow-sm hover:bg-secondary/80 transition-colors"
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
                </button>
            </div>
            <p
                role={result === "failed" ? "alert" : undefined}
                aria-hidden={result !== "failed"}
                className={`text-xs text-destructive ${result === "failed" ? "" : "invisible"}`}
            >
                {t("online.room.inviteCopyError")}
            </p>
        </div>
    );
}

function PlayersStatusSection({
    roomInfoPlayers,
    snapshotPlayers,
}: {
    roomInfoPlayers: RoomInfo["players"];
    snapshotPlayers?: SnapshotPayload["players"] | null;
}): ReactElement {
    // スナップショットがあればリアルタイム情報を優先して表示
    if (snapshotPlayers) {
        return (
            <div className="rounded-lg border border-border bg-card p-4">
                <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                        <span className="text-sm font-medium text-wafuu-shu">
                            {t("online.room.senteSlotLabel")}{" "}
                            {snapshotPlayers.b?.name ?? (
                                <span className="text-wafuu-sumi-light">
                                    {t("online.room.waitingMessage")}
                                </span>
                            )}
                        </span>
                        {snapshotPlayers.b?.online && (
                            <span className="text-xs text-status-success">
                                {t("online.room.onlineStatus")}
                            </span>
                        )}
                    </div>
                    <div className="flex items-center justify-between">
                        <span className="text-sm font-medium text-wafuu-ai">
                            {t("online.room.goteSlotLabel")}{" "}
                            {snapshotPlayers.w?.name ?? (
                                <span className="text-wafuu-sumi-light">
                                    {t("online.room.waitingMessage")}
                                </span>
                            )}
                        </span>
                        {snapshotPlayers.w?.online && (
                            <span className="text-xs text-status-success">
                                {t("online.room.onlineStatus")}
                            </span>
                        )}
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="rounded-lg border border-border bg-card p-4">
            <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-wafuu-shu">
                        {t("online.room.senteSlotLabel")}{" "}
                        {roomInfoPlayers.b?.name ?? (
                            <span className="text-wafuu-sumi-light">
                                {t("online.room.waitingMessage")}
                            </span>
                        )}
                    </span>
                    {roomInfoPlayers.b && (
                        <span className="text-xs text-wafuu-sumi-light">
                            {t("online.room.registeredStatus")}
                        </span>
                    )}
                </div>
                <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-wafuu-ai">
                        {t("online.room.goteSlotLabel")}{" "}
                        {roomInfoPlayers.w?.name ?? (
                            <span className="text-wafuu-sumi-light">
                                {t("online.room.waitingMessage")}
                            </span>
                        )}
                    </span>
                    {roomInfoPlayers.w && (
                        <span className="text-xs text-wafuu-sumi-light">
                            {t("online.room.registeredStatus")}
                        </span>
                    )}
                </div>
            </div>
        </div>
    );
}

// 枠に出る文のうち長いもの。これが収まる高さを枠に取る
const JOIN_MESSAGE_SIZERS = [
    "online.room.syncError",
    "online.room.timeoutError",
    "online.room.saveNameError",
    "online.room.waitingForJoinReplyMessage",
    "common.sessionExpiredError",
] satisfies SimpleMessageId[];

function JoinFormSection({
    joinName,
    onJoinNameChange,
    isJoining,
    joinSeat,
    nameSaveError,
    joinError,
    waitingForJoinReply,
    isSeatTaken,
    onJoin,
}: {
    joinName: string;
    onJoinNameChange: (name: string) => void;
    isJoining: boolean;
    joinSeat: "b" | "w" | "s";
    nameSaveError: string | null;
    joinError: string | null;
    waitingForJoinReply: boolean;
    isSeatTaken: (seat: "b" | "w") => boolean;
    onJoin: (seat: "b" | "w" | "s") => void;
}): ReactElement {
    const message = nameSaveError ?? joinError;
    return (
        <div className="flex flex-col gap-4 rounded-lg border border-border bg-card p-4">
            <h2 className={SECTION_TITLE_CLASS}>{t("online.room.joinHeading")}</h2>
            <div className="flex flex-col gap-1">
                <label htmlFor="join-name" className="text-sm text-wafuu-sumi">
                    {t("online.room.nameLabel")}
                    <span className="text-destructive">*</span>
                </label>
                <input
                    id="join-name"
                    type="text"
                    value={joinName}
                    onChange={(e) => onJoinNameChange(e.target.value)}
                    placeholder={t("online.room.namePlaceholder")}
                    maxLength={20}
                    disabled={isJoining}
                    aria-describedby={
                        nameSaveError ? "join-name-hint join-name-error" : "join-name-hint"
                    }
                    className="flex h-10 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50"
                />
                {/* 名前の説明と失敗の理由を同じ枠で入れ替える。長い理由を見えない形で重ねて高さにし、
                    理由が出てもボタンを動かさない。名前欄に結ぶのは名前の保存に失敗した理由だけ */}
                <div className="grid text-xs">
                    {JOIN_MESSAGE_SIZERS.map((message) => (
                        <p
                            key={message}
                            aria-hidden="true"
                            className="invisible col-start-1 row-start-1"
                        >
                            {t(message)}
                        </p>
                    ))}
                    <p
                        id="join-name-hint"
                        className={
                            message || waitingForJoinReply
                                ? "sr-only"
                                : "col-start-1 row-start-1 text-wafuu-sumi-light"
                        }
                    >
                        {t("online.join.nameHint")}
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
            <div className="flex flex-col gap-2">
                <button
                    type="button"
                    onClick={() => onJoin("b")}
                    disabled={isJoining || !joinName.trim() || isSeatTaken("b")}
                    className="w-full rounded-lg bg-wafuu-shu py-2.5 text-sm font-semibold text-wafuu-shu-fg shadow hover:opacity-90 disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                    {isJoining && joinSeat === "b"
                        ? t("online.room.connectingMessage")
                        : isSeatTaken("b")
                          ? t("online.room.senteFullLabel")
                          : t("online.room.joinSenteButton")}
                </button>
                <button
                    type="button"
                    onClick={() => onJoin("w")}
                    disabled={isJoining || !joinName.trim() || isSeatTaken("w")}
                    className="w-full rounded-lg bg-wafuu-ai py-2.5 text-sm font-semibold text-wafuu-ai-fg shadow hover:opacity-90 disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                    {isJoining && joinSeat === "w"
                        ? t("online.room.connectingMessage")
                        : isSeatTaken("w")
                          ? t("online.room.goteFullLabel")
                          : t("online.room.joinGoteButton")}
                </button>
                <button
                    type="button"
                    onClick={() => onJoin("s")}
                    disabled={isJoining || !joinName.trim()}
                    className="w-full rounded-lg bg-secondary py-2.5 text-sm font-semibold text-secondary-foreground shadow-sm hover:bg-secondary/80 disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                    {isJoining && joinSeat === "s"
                        ? t("online.room.connectingMessage")
                        : t("online.room.joinSpectatorButton")}
                </button>
            </div>
        </div>
    );
}

function formatSupportLimit({
    mode,
    limitCount,
}: NonNullable<RoomInfo["settings"]["aiSupport"]>["b"]): string {
    return mode === "unlimited"
        ? t("online.room.unlimitedSupportLabel")
        : t("online.room.supportCount", { count: limitCount ?? 0 });
}

function GameSettingsSection({
    settings,
    timeControlLabel,
    startSfenLabel,
    joined,
    currentStatus,
    displayStartSfen,
    onUpdateStartSfen,
}: {
    settings: RoomInfo["settings"];
    timeControlLabel: string;
    startSfenLabel: string;
    joined: boolean;
    currentStatus: string;
    displayStartSfen: string;
    onUpdateStartSfen: (sfen: string) => void;
}): ReactElement {
    const startSfenProblem = onlineStartSfenProblem(displayStartSfen);
    return (
        <>
            {joined && currentStatus === "waiting" && (
                <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4">
                    <span className="text-sm font-semibold text-wafuu-sumi">
                        {t("online.room.changeStartPositionButton")}
                    </span>
                    <PositionPresetSelector
                        value={displayStartSfen}
                        onChange={onUpdateStartSfen}
                        problem={
                            startSfenProblem &&
                            t("online.room.invalidStartPosition", { problem: startSfenProblem })
                        }
                    />
                </div>
            )}
            <div className="rounded-lg border border-border bg-card p-4">
                <h2 className={SECTION_TITLE_CLASS}>{t("online.room.settingsHeading")}</h2>
                <div className="flex flex-col gap-1 text-sm text-wafuu-sumi-light">
                    <div className="flex justify-between">
                        <span>{t("online.room.clockLabel")}</span>
                        <span>{timeControlLabel}</span>
                    </div>
                    <div className="flex justify-between">
                        <span>{t("online.room.startPositionLabel")}</span>
                        <span>{startSfenLabel}</span>
                    </div>
                    {settings.passRights && (
                        <div className="flex justify-between">
                            <span>{t("online.room.passRightsLabel")}</span>
                            <span>
                                {t("online.room.passRightsCount", {
                                    count: settings.passRights.initialCount,
                                })}
                            </span>
                        </div>
                    )}
                    {settings.aiSupport && (
                        <div className="flex justify-between">
                            <span>{t("online.room.supportLabel")}</span>
                            <span>
                                {t("online.room.supportLimits", {
                                    sente: formatSupportLimit(settings.aiSupport.b),
                                    gote: formatSupportLimit(settings.aiSupport.w),
                                })}
                            </span>
                        </div>
                    )}
                </div>
            </div>
        </>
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

/** ルームの表示も観戦の表記にそろえる。時計の設定値は表示用にだけ秒へ換算する。 */
function formatRoomTimeControl(clock: RoomInfo["settings"]["timeControl"]): string {
    if (isUnlimitedTimeControl(clock)) return t("online.room.unlimitedClockLabel");
    const mainSeconds = clock.initialMs / 1000;
    return clock.type === "byoyomi"
        ? formatRshogiTimeControl({
              kind: "countdown",
              mainSeconds,
              byoyomiSeconds: (clock.byoyomiMs ?? 0) / 1000,
          })
        : formatRshogiTimeControl({
              kind: "fischer",
              mainSeconds,
              byoyomiSeconds: 0,
              incrementSeconds: (clock.fischerIncrementMs ?? 0) / 1000,
          });
}

export default function RoomPage(): ReactElement {
    const { roomId } = useParams({ from: "/online/$roomId" });
    const roomInfo = routeApi.useLoaderData() as RoomInfo;
    const { session } = useAuthSession();
    const nnueAccount = useAccountNnue();

    const navigate = useNavigate();
    // 「棋譜を開く」で棋譜のページを開けるか確かめている間だけ持つ
    const openingReviewRef = useRef<{ roomId: string; controller: AbortController } | null>(null);
    const didAutofillNameRef = useRef(false);
    const [nameSaveError, setNameSaveError] = useState<string | null>(null);
    const [isPreparingJoin, setIsPreparingJoin] = useState(false);
    const [pendingJoinSeat, setPendingJoinSeat] = useState<"b" | "w" | "s" | null>(null);
    // 参加のフォームから対局者として参加を求めた部屋。切れたあとの再接続や、別の部屋への自動の復帰は数えない
    const joinRequestedRef = useRef<string | null>(null);

    const {
        joinName,
        setJoinName,
        joinSeat,
        isJoining,
        joinError,
        waitingForJoinReply,
        snapshot,
        joined,
        connectionLost,
        localStartSfen,
        appliedStartSfen,
        gamePhase,
        client,
        handleJoin,
        requestFullSnapshot,
        handleUpdateStartSfen,
    } = useRoomConnection({ roomId });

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

        const isNotAuthenticated = !session?.authenticated;
        try {
            if (isNotAuthenticated) saveLocalPlayerName(trimmedName);
            await syncProfileDisplayNameIfNeeded(session, trimmedName);
            // 観戦（"s"）は対局への参加として数えない。参加はサーバーが受け付けた時点で数える
            joinRequestedRef.current = seat !== "s" ? roomId : null;
            handleJoin(seat);
            // ここから先の「接続中」は useRoomConnection が持つ。残すと、接続に失敗して
            // 参加フォームへ戻ったときに入力もボタンも無効のままになる
            setIsPreparingJoin(false);
            setPendingJoinSeat(null);
        } catch (saveError) {
            setNameSaveError(
                isUnauthorizedError(saveError)
                    ? t("common.sessionExpiredError")
                    : t("online.room.saveNameError"),
            );
            setIsPreparingJoin(false);
            setPendingJoinSeat(null);
        }
    }

    // 確かめている間に画面を離れたら、応答が来ても遷移しない
    useEffect(() => {
        return () => {
            const opening = openingReviewRef.current;
            if (opening?.roomId === roomId) opening.controller.abort();
        };
    }, [roomId]);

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
        const forgetSeat = (): void => {
            removeStoredResumeToken(roomId);
            removeStoredSeat(roomId);
        };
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

    // ─── ヘルパー ──────────────────────────────────────────────────────────────

    function isSeatTaken(seat: "b" | "w"): boolean {
        return (snapshot?.players ?? roomInfo?.players)?.[seat] != null;
    }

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
                onStartReview={(data) => void handleStartReview(data)}
                onExit={() => {
                    openingReviewRef.current?.controller.abort();
                    removeStoredResumeToken(roomId);
                    removeStoredSeat(roomId);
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

    const timeControlLabel = formatRoomTimeControl(roomInfo.settings.timeControl);

    const displayStartSfen = localStartSfen ?? roomInfo.settings.startSfen;
    const startSfenLabel = (() => {
        const s = appliedStartSfen ?? roomInfo.settings.startSfen;
        const label = (() => {
            if (s === "startpos") return t("online.room.hirateLabel");
            if (s === "handicap:bishop") return t("online.room.bishopHandicapLabel");
            if (s === "handicap:rook") return t("online.room.rookHandicapLabel");
            if (s === "handicap:rook-bishop") return t("online.room.twoPieceHandicapLabel");
            return t("online.room.customPositionLabel");
        })();
        // SFEN 直接入力に切り替えただけではサーバーの開始局面は変わらない
        return displayStartSfen === ""
            ? t("online.room.waitingForSfen", { position: label })
            : label;
    })();
    const currentStatus = snapshot?.status ?? roomInfo.status;
    const finished = currentStatus === "finished";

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
                <h1 className={PAGE_TITLE_CLASS}>
                    {finished ? t("online.room.finishedHeading") : t("online.room.heading")}
                </h1>

                {finished ? (
                    <Link to="/online" className="w-fit text-sm text-primary underline">
                        {t("online.room.backToLobbyLink")}
                    </Link>
                ) : (
                    <InviteLinkSection key={roomId} inviteUrl={inviteUrl} />
                )}

                <PlayersStatusSection
                    roomInfoPlayers={roomInfo.players}
                    snapshotPlayers={snapshot?.players}
                />

                {!finished && !joined && (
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
                        isSeatTaken={isSeatTaken}
                        onJoin={(seat) => void handleJoinWithProfileSync(seat)}
                    />
                )}

                {!finished && joined && (
                    <div className="rounded-lg border border-status-success-border bg-status-success-bg p-4 text-sm text-status-success">
                        {waitingForJoinReply
                            ? t("online.room.waitingForJoinReplyMessage")
                            : t("online.room.connectedMessage")}
                    </div>
                )}

                <GameSettingsSection
                    settings={roomInfo.settings}
                    timeControlLabel={timeControlLabel}
                    startSfenLabel={startSfenLabel}
                    joined={joined}
                    currentStatus={currentStatus}
                    displayStartSfen={displayStartSfen}
                    onUpdateStartSfen={handleUpdateStartSfen}
                />
            </div>
        </>
    );
}
