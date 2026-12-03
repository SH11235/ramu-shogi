import type { RoomInfo } from "@shogi/api-contract";
import {
    type GameResult,
    removeStoredResumeToken,
    removeStoredSeat,
    type Seat,
    type SnapshotPayload,
} from "@shogi/match-client";
import {
    ConnectionLostNotice,
    OnlineGameView,
    onlineStartSfenProblem,
    PositionPresetSelector,
    useRoomConnection,
} from "@shogi/ui";
import { isUnlimitedTimeControl } from "@shogi/ui/components/online-game-state";
import { useClipboardCopy } from "@shogi/ui/hooks/useClipboardCopy";
import { getRouteApi, Link, useNavigate, useParams } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { useEffect, useRef, useState } from "react";
import { alertDialog } from "../../components/AppDialogs";
import { HeaderNav } from "../../components/HeaderNav";
import { PageHeader } from "../../components/PageHeader";
import { PAGE_TITLE_CLASS } from "../../components/PageHeading";
import { useAccountNnue } from "../../hooks/useAccountNnue";
import { syncProfileDisplayNameIfNeeded, useAuthSession } from "../../hooks/useAuthSession";
import { getLocalPlayerName, saveLocalPlayerName } from "../../hooks/useLocalPlayerName";
import { useOnlineAnalysis } from "../../hooks/useOnlineAnalysis";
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
            <label htmlFor="room-invite-url" className="text-sm font-medium text-foreground">
                招待リンク
            </label>
            <div className="flex gap-2">
                <input
                    id="room-invite-url"
                    ref={inputRef}
                    readOnly
                    value={inviteUrl}
                    className="flex h-10 min-w-0 flex-1 rounded-md border border-input bg-muted px-3 py-2 text-xs text-muted-foreground"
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
                            コピー済み
                        </span>
                        <span className="col-start-1 row-start-1">
                            {result === "copied" ? "コピー済み" : "コピー"}
                        </span>
                    </span>
                </button>
            </div>
            <p
                role={result === "failed" ? "alert" : undefined}
                aria-hidden={result !== "failed"}
                className={`text-xs text-destructive ${result === "failed" ? "" : "invisible"}`}
            >
                コピーできませんでした。招待リンクを手動でコピーしてください。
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
                            先手（▲）:{" "}
                            {snapshotPlayers.b?.name ?? (
                                <span className="text-muted-foreground">待機中...</span>
                            )}
                        </span>
                        {snapshotPlayers.b?.online && (
                            <span className="text-xs text-status-success">● オンライン</span>
                        )}
                    </div>
                    <div className="flex items-center justify-between">
                        <span className="text-sm font-medium text-wafuu-ai">
                            後手（△）:{" "}
                            {snapshotPlayers.w?.name ?? (
                                <span className="text-muted-foreground">待機中...</span>
                            )}
                        </span>
                        {snapshotPlayers.w?.online && (
                            <span className="text-xs text-status-success">● オンライン</span>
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
                        先手（▲）:{" "}
                        {roomInfoPlayers.b?.name ?? (
                            <span className="text-muted-foreground">待機中...</span>
                        )}
                    </span>
                    {roomInfoPlayers.b && (
                        <span className="text-xs text-muted-foreground">✓ 登録済み</span>
                    )}
                </div>
                <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-wafuu-ai">
                        後手（△）:{" "}
                        {roomInfoPlayers.w?.name ?? (
                            <span className="text-muted-foreground">待機中...</span>
                        )}
                    </span>
                    {roomInfoPlayers.w && (
                        <span className="text-xs text-muted-foreground">✓ 登録済み</span>
                    )}
                </div>
            </div>
        </div>
    );
}

const NAME_SAVE_FAILED = "名前を保存できませんでした。もう一度お試しください";
const SESSION_EXPIRED =
    "ログインの有効期限が切れました。ページを読み込み直して、ログインし直してください";

function isUnauthorized(error: unknown): boolean {
    return error instanceof Error && "status" in error && error.status === 401;
}

// 枠に出る文のうち長いもの。これが収まる高さを枠に取る
const JOIN_MESSAGE_SIZERS = [
    "同期エラーが発生しました。ページを再読み込みしてください",
    "接続タイムアウト。再度お試しください。",
    NAME_SAVE_FAILED,
    SESSION_EXPIRED,
];

function JoinFormSection({
    joinName,
    onJoinNameChange,
    isJoining,
    joinSeat,
    nameSaveError,
    joinError,
    isSeatTaken,
    onJoin,
}: {
    joinName: string;
    onJoinNameChange: (name: string) => void;
    isJoining: boolean;
    joinSeat: "b" | "w" | "s";
    nameSaveError: string | null;
    joinError: string | null;
    isSeatTaken: (seat: "b" | "w") => boolean;
    onJoin: (seat: "b" | "w" | "s") => void;
}): ReactElement {
    const message = nameSaveError ?? joinError;
    return (
        <div className="flex flex-col gap-4 rounded-lg border border-border bg-card p-4">
            <h2 className="text-sm font-semibold text-foreground">参加する</h2>
            <div className="flex flex-col gap-1">
                <label htmlFor="join-name" className="text-sm text-foreground">
                    名前 <span className="text-destructive">*</span>
                </label>
                <input
                    id="join-name"
                    type="text"
                    value={joinName}
                    onChange={(e) => onJoinNameChange(e.target.value)}
                    placeholder="プレイヤー名を入力してください"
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
                            {message}
                        </p>
                    ))}
                    <p
                        id="join-name-hint"
                        className={
                            message ? "sr-only" : "col-start-1 row-start-1 text-muted-foreground"
                        }
                    >
                        相手と観戦する人に表示されます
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
                        ? "接続中..."
                        : isSeatTaken("b")
                          ? "先手（▲）は満席です"
                          : "先手として参加する"}
                </button>
                <button
                    type="button"
                    onClick={() => onJoin("w")}
                    disabled={isJoining || !joinName.trim() || isSeatTaken("w")}
                    className="w-full rounded-lg bg-wafuu-ai py-2.5 text-sm font-semibold text-wafuu-ai-fg shadow hover:opacity-90 disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                    {isJoining && joinSeat === "w"
                        ? "接続中..."
                        : isSeatTaken("w")
                          ? "後手（△）は満席です"
                          : "後手として参加する"}
                </button>
                <button
                    type="button"
                    onClick={() => onJoin("s")}
                    disabled={isJoining || !joinName.trim()}
                    className="w-full rounded-lg bg-secondary py-2.5 text-sm font-semibold text-secondary-foreground shadow-sm hover:bg-secondary/80 disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                    {isJoining && joinSeat === "s" ? "接続中..." : "観戦者として参加する"}
                </button>
            </div>
        </div>
    );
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
                    <span className="text-sm font-semibold text-foreground">開始局面を変更</span>
                    <PositionPresetSelector
                        value={displayStartSfen}
                        onChange={onUpdateStartSfen}
                        problem={
                            startSfenProblem &&
                            `${startSfenProblem}。この局面は相手に送っていません。`
                        }
                    />
                </div>
            )}
            <div className="rounded-lg border border-border bg-card p-4">
                <h2 className="mb-3 text-sm font-semibold text-foreground">対局設定</h2>
                <div className="flex flex-col gap-1 text-sm text-muted-foreground">
                    <div className="flex justify-between">
                        <span>持ち時間</span>
                        <span>{timeControlLabel}</span>
                    </div>
                    <div className="flex justify-between">
                        <span>開始局面</span>
                        <span>{startSfenLabel}</span>
                    </div>
                    {settings.passRights && (
                        <div className="flex justify-between">
                            <span>パス権</span>
                            <span>各 {settings.passRights.initialCount} 回</span>
                        </div>
                    )}
                    {settings.aiSupport && (
                        <div className="flex justify-between">
                            <span>AI サポート</span>
                            <span>
                                ▲{" "}
                                {settings.aiSupport.b.mode === "unlimited"
                                    ? "無制限"
                                    : `${settings.aiSupport.b.limitCount ?? 0} 回`}
                                {" / "}△{" "}
                                {settings.aiSupport.w.mode === "unlimited"
                                    ? "無制限"
                                    : `${settings.aiSupport.w.limitCount ?? 0} 回`}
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
            setNameSaveError(isUnauthorized(saveError) ? SESSION_EXPIRED : NAME_SAVE_FAILED);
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
                    title: "棋譜を開けませんでした",
                    description: error instanceof Error ? error.message : String(error),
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
                        { label: "ラム将棋", to: "/" },
                        { label: "オンライン対局", to: "/online" },
                        { label: "対局の部屋" },
                    ]}
                    right={<HeaderNav />}
                />
                <div className="mx-auto flex max-w-[480px] flex-col gap-5 px-4 py-8">
                    <h1 className={PAGE_TITLE_CLASS}>対局の部屋</h1>
                    <ConnectionLostNotice reason="seat" />
                </div>
            </>
        );
    }

    const timeControlLabel = (() => {
        const tc = roomInfo.settings.timeControl;
        if (isUnlimitedTimeControl(tc)) return "無制限";
        if (tc.type === "byoyomi") {
            const min = tc.initialMs / 60_000;
            const sec = (tc.byoyomiMs ?? 0) / 1000;
            return `${min} 分 + 秒読み ${sec} 秒`;
        }
        const min = tc.initialMs / 60_000;
        const inc = (tc.fischerIncrementMs ?? 0) / 1000;
        return `フィッシャー ${min} 分 + ${inc} 秒`;
    })();

    const displayStartSfen = localStartSfen ?? roomInfo.settings.startSfen;
    const startSfenLabel = (() => {
        const s = appliedStartSfen ?? roomInfo.settings.startSfen;
        const label = (() => {
            if (s === "startpos") return "平手";
            if (s === "handicap:bishop") return "角落ち";
            if (s === "handicap:rook") return "飛車落ち";
            if (s === "handicap:rook-bishop") return "飛車角落ち";
            return "カスタム局面";
        })();
        // SFEN 直接入力に切り替えただけではサーバーの開始局面は変わらない
        return displayStartSfen === "" ? `${label}（SFEN 入力待ち）` : label;
    })();
    const currentStatus = snapshot?.status ?? roomInfo.status;
    const finished = currentStatus === "finished";

    return (
        <>
            <PageHeader
                items={[
                    { label: "ラム将棋", to: "/" },
                    { label: "オンライン対局", to: "/online" },
                    { label: "対局の部屋" },
                ]}
                right={<HeaderNav />}
            />
            <div className="mx-auto flex max-w-[480px] flex-col gap-5 px-4 py-8">
                <h1 className={PAGE_TITLE_CLASS}>
                    {finished ? "この対局は終了しました" : "対局の部屋"}
                </h1>

                {finished ? (
                    <Link to="/online" className="w-fit text-sm text-primary underline">
                        オンライン対局へ戻る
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
                        isSeatTaken={isSeatTaken}
                        onJoin={(seat) => void handleJoinWithProfileSync(seat)}
                    />
                )}

                {!finished && joined && (
                    <div className="rounded-lg border border-status-success-border bg-status-success-bg p-4 text-sm text-status-success">
                        接続しました。対局開始を待っています...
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
