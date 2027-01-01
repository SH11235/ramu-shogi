import { t } from "@shogi/i18n";
import type {
    ErrorCode,
    RoomClient,
    RoomClientStatus,
    ServerMessage,
    SnapshotPayload,
} from "@shogi/match-client";
import {
    createRoomClient,
    getPendingJoinId,
    getStoredResumeToken,
    getStoredSeat,
    isResumeTokenRejected,
    removePendingJoinId,
    removeStoredResumeToken,
    removeStoredSeat,
    storePendingJoinId,
    storeSeat,
} from "@shogi/match-client";
import { useEffect, useEffectEvent, useReducer, useRef } from "react";
import { type GameStartSnapshot, snapshotAtGameStart } from "../components/online-game-state";
import { isPresetStartSfen, onlineStartSfenProblem } from "../components/PositionPresetSelector";
import { useUsageTracker } from "../providers/UsageContext";

function errorCodeToMessage(code: ErrorCode): string {
    switch (code) {
        case "ROOM_FULL":
            return t("onlineGame.room.seatTakenError");
        case "ROOM_NOT_FOUND":
            return t("onlineGame.room.notFoundError");
        case "ROOM_FINISHED":
            return t("onlineGame.room.alreadyFinishedError");
        case "ROOM_EXPIRED":
            return t("onlineGame.room.expiredError");
        case "INVALID_TOKEN":
            return t("onlineGame.room.sessionLostError");
        case "DESYNC":
            return t("onlineGame.room.syncError");
        case "ILLEGAL_MOVE":
            return t("onlineGame.room.illegalMoveError");
        case "NOT_YOUR_TURN":
            return t("onlineGame.room.wrongTurnError");
        case "RATE_LIMITED":
            return t("common.rateLimitedError");
        case "SPECTATOR_FORBIDDEN":
            return t("onlineGame.room.spectatorActionError");
        case "ANALYSIS_LIMIT_EXCEEDED":
            return t("onlineGame.room.analysisLimitError");
        case "AI_SUPPORT_DISABLED":
            return t("onlineGame.room.aiSupportDisabledError");
        default:
            return t("onlineGame.room.unknownError");
    }
}

// ─── 参加フォーム状態（内部専用） ────────────────────────────────────────────

type PlayerSeat = "b" | "w";
const PLAYER_SEATS: readonly PlayerSeat[] = ["b", "w"];

type JoinFormState = {
    name: string;
    seat: "b" | "w" | "s";
    isJoining: boolean;
    waitingForJoinReply: boolean;
    unansweredSeats: readonly PlayerSeat[];
    error: string | null;
};

type JoinFormAction =
    | { type: "set_name"; name: string }
    | { type: "start_join"; seat: "b" | "w" | "s" }
    | { type: "joined" }
    | { type: "join_reply_delayed" }
    | { type: "unanswered_seats"; seats: readonly PlayerSeat[] }
    | { type: "error"; message: string }
    | { type: "room_changed" };

function joinFormReducer(state: JoinFormState, action: JoinFormAction): JoinFormState {
    switch (action.type) {
        case "set_name":
            return { ...state, name: action.name };
        case "start_join":
            return {
                ...state,
                seat: action.seat,
                isJoining: true,
                waitingForJoinReply: false,
                error: null,
            };
        case "joined":
            return { ...state, isJoining: false, waitingForJoinReply: false };
        case "join_reply_delayed":
            return { ...state, waitingForJoinReply: true };
        case "unanswered_seats":
            return { ...state, unansweredSeats: action.seats };
        case "error":
            return {
                ...state,
                isJoining: false,
                waitingForJoinReply: false,
                error: action.message,
            };
        case "room_changed":
            return { ...state, isJoining: false, waitingForJoinReply: false, error: null };
    }
}

// ─── ルーム状態（内部専用） ───────────────────────────────────────────────────

interface RoomState {
    snapshot: SnapshotPayload | null;
    joined: boolean;
    connectionLost: boolean;
    reconnecting: boolean;
    localStartSfen: string | null;
    /** サーバーが受理した開始局面 */
    appliedStartSfen: string | null;
    /** 送って、まだ受理されたか分からない開始局面 */
    pendingStartSfen: string | null;
    /** 操作権のある接続から送っても、サーバーが受理しなかった開始局面 */
    rejectedStartSfen: string | null;
    gamePhase: "waiting" | "playing";
    client: RoomClient | null;
    leaveState: LeaveState;
}

/** 待機中に席を離れる要求。failed は、応答が来ないまま待つのをやめた状態 */
type LeaveState = "idle" | "leaving" | "failed";

type RoomAction =
    | { type: "joined" }
    | { type: "snapshot_received"; snapshot: SnapshotPayload }
    | { type: "reconnecting" }
    /** 待機中の画面で開始局面を選んだ。sent は、サーバーへ送ったか */
    | { type: "start_sfen_chosen"; startSfen: string; sent: boolean }
    /** 送った開始局面の答えがそろった */
    | { type: "start_sfen_settled"; rejected: boolean }
    | { type: "settings_updated"; startSfen: string }
    | { type: "game_start"; snapshot: SnapshotPayload | GameStartSnapshot }
    | { type: "connection_failed"; canResume: boolean; initialTimeout: boolean }
    | { type: "client_set"; client: RoomClient }
    | { type: "client_cleared" }
    | { type: "leave"; state: LeaveState }
    | { type: "seat_left" }
    | { type: "room_changed" };

// 空は「SFEN 直接入力」へ切り替えただけで、まだ局面が入力されていない状態。空の開始局面を
// エラーで返すサーバーがあり、待機中の接続はエラーを受けると切れる。オンライン対局で使えない
// 局面はサーバーが黙って捨てるので、送らずに画面で知らせる
function isSendableStartSfen(startSfen: string): boolean {
    return startSfen !== "" && onlineStartSfenProblem(startSfen) === null;
}

const INITIAL_ROOM_STATE: RoomState = {
    snapshot: null,
    joined: false,
    connectionLost: false,
    reconnecting: false,
    localStartSfen: null,
    appliedStartSfen: null,
    pendingStartSfen: null,
    rejectedStartSfen: null,
    gamePhase: "waiting",
    client: null,
    leaveState: "idle",
};

function roomReducer(state: RoomState, action: RoomAction): RoomState {
    switch (action.type) {
        case "joined":
            return { ...state, joined: true };
        case "snapshot_received":
            // snapshot の開始局面がサーバーの今の設定で、切れている間に届かなかった変更もここで追いつく。
            // 相手の出入りや自分の在席の戻りでも届くので、まだ送っていない入力は消さない
            return {
                ...state,
                snapshot: action.snapshot,
                reconnecting: false,
                localStartSfen:
                    state.localStartSfen === state.appliedStartSfen &&
                    state.pendingStartSfen === null
                        ? action.snapshot.settings.startSfen
                        : state.localStartSfen,
                appliedStartSfen: action.snapshot.settings.startSfen,
            };
        case "reconnecting":
            return { ...state, reconnecting: true };
        case "start_sfen_chosen":
            return {
                ...state,
                localStartSfen: action.startSfen,
                pendingStartSfen: action.sent ? action.startSfen : state.pendingStartSfen,
                rejectedStartSfen: null,
            };
        case "start_sfen_settled": {
            const { pendingStartSfen, localStartSfen, appliedStartSfen } = state;
            // 打ち込んだ SFEN は、直して送り直せるように残す
            const keepsInput = action.rejected && !isPresetStartSfen(pendingStartSfen);
            return {
                ...state,
                pendingStartSfen: null,
                rejectedStartSfen: action.rejected ? pendingStartSfen : null,
                // 答えを待つ間に別の入力へ移っていたら、その入力を残す
                localStartSfen:
                    !keepsInput && localStartSfen === pendingStartSfen
                        ? appliedStartSfen
                        : localStartSfen,
            };
        }
        case "settings_updated":
            return {
                ...state,
                // 送った変更の答えがそろうまでは、前に送った局面や相手の変更が先に届いても、選んだ局面を保つ
                localStartSfen:
                    state.pendingStartSfen === null ? action.startSfen : state.localStartSfen,
                rejectedStartSfen: null,
                appliedStartSfen: action.startSfen,
            };
        case "game_start":
            // 待機中の snapshot から引き継ぐのは観戦者数だけ。局面・手番・時計・設定は、
            // 待機中に開始局面が変更されると食い違うので引き継がない
            return {
                ...state,
                gamePhase: "playing",
                leaveState: "idle",
                snapshot: { spectators: state.snapshot?.spectators ?? 0, ...action.snapshot },
            };
        case "connection_failed":
            // 参加済みのままにすると、待機画面は接続の切れた後も対局開始を待つ表示を続ける。
            // 席を持ったまま切れた対局者は、参加し直すと自分の席が埋まっていて相手の席にしか
            // 入れないので、参加フォームへは戻さず、再読み込みで席へ戻る案内に切り替えさせる。
            // snapshot は切れた時点の在席状況なので、表示に使い続けない
            return {
                ...state,
                joined: false,
                leaveState: "idle",
                reconnecting: false,
                pendingStartSfen: null,
                snapshot: null,
                connectionLost: (state.joined || action.initialTimeout) && action.canResume,
            };
        case "client_set":
            return { ...state, client: action.client };
        case "client_cleared":
            return { ...state, client: null };
        case "leave":
            return { ...state, leaveState: action.state };
        case "seat_left":
        case "room_changed":
            return INITIAL_ROOM_STATE;
    }
}

// ─── 待機中の参加者が受け取るメッセージの処理 ─────────────────────────────────

function forgetSeat(roomId: string): void {
    removeStoredResumeToken(roomId);
    removeStoredSeat(roomId);
}

/** 同じ joinId で参加し直しても、席へ戻れないと分かる応答か */
function isJoinRefused(code: ErrorCode): boolean {
    return code === "ROOM_FULL" || code === "ROOM_FINISHED" || isResumeTokenRejected(code);
}

const LEAVE_TIMEOUT_MS = 5_000;
/** 席を離れられなかったことを知らせる長さ。過ぎたら、待っている状態の案内に戻す */
const LEAVE_FAILED_NOTICE_MS = 5_000;

const OPEN_TIMEOUT_MS = 5_000;
/** WebSocket が開いてから、参加・復帰に必要な最初の局面が届くまでの上限 */
const INITIAL_SNAPSHOT_TIMEOUT_MS = 10_000;

/** 開始局面を解釈できない game_start を受けてから、サーバーの snapshot を待つ上限 */
const FULL_SNAPSHOT_TIMEOUT_MS = 15_000;

interface MessageContext {
    client: RoomClient;
    message: ServerMessage;
    stopListening: () => void;
    fail: (message: string, options?: { code?: ErrorCode }) => void;
    /** サーバーが席を空けた */
    finishLeave: () => void;
    /** サーバーが必ず snapshot を返す要求を送る。送る手段が無ければ false を返す */
    requestFullSnapshot: () => boolean;
    /** 指定した時間のうちに stopListening まで進まなければ fail する */
    failAfter: (delayMs: number, message: string) => void;
}

interface ConnectionHandlers {
    onMessage: (context: MessageContext) => void;
}

/** 参加した直後と、待機中に再読み込みして復帰した後とで、対局開始までの処理を共通にする。 */
function createWaitingRoomHandlers({
    roomId,
    seat,
    dispatchRoom,
    dispatchJoin,
    errorMessage,
}: {
    roomId: string;
    seat: "b" | "w" | "s";
    dispatchRoom: (action: RoomAction) => void;
    dispatchJoin: (action: JoinFormAction) => void;
    errorMessage: (code: ErrorCode) => string;
}): ConnectionHandlers {
    // snapshot を待つ間に切れても求め直さない。対局者は RoomClient が snapshot の返る resume で
    // 席へ戻り、観戦者は onOpen で参加し直すので、どちらも応答に snapshot が含まれる
    return {
        onMessage: ({
            client,
            message,
            stopListening,
            fail,
            failAfter,
            finishLeave,
            requestFullSnapshot,
        }) => {
            switch (message.t) {
                case "joined": {
                    // 復帰に使うのは対局者の席だけ。別のタブが保存した席を、観戦で上書きしない
                    if (seat !== "s") storeSeat(roomId, seat);
                    dispatchRoom({ type: "joined" });
                    dispatchJoin({ type: "joined" });
                    break;
                }
                case "snapshot": {
                    dispatchRoom({ type: "snapshot_received", snapshot: message.payload });
                    dispatchRoom({ type: "joined" });
                    dispatchJoin({ type: "joined" });
                    if (message.payload.status !== "waiting") {
                        stopListening();
                        dispatchRoom({ type: "game_start", snapshot: message.payload });
                    } else if (
                        seat !== "s" &&
                        message.payload.players[seat]?.online === false &&
                        !document.hidden
                    ) {
                        // 同じ席を開いた別のタブが閉じると、次の通信まで離席になる。定期の ping を待たない
                        client.ping();
                    }
                    break;
                }
                case "left": {
                    finishLeave();
                    break;
                }
                case "event": {
                    if (message.payload.kind === "settings_updated") {
                        dispatchRoom({
                            type: "settings_updated",
                            startSfen: message.payload.settings.startSfen,
                        });
                    }
                    if (message.payload.kind === "game_start") {
                        const started = snapshotAtGameStart(message.payload);
                        if (started) {
                            stopListening();
                            dispatchRoom({ type: "game_start", snapshot: started });
                            break;
                        }
                        // 開始局面を組み立てられないまま盤面を開くと、サーバーと違う局面から
                        // 指せてしまう。サーバーの snapshot を待ち、届いたらそこから開く
                        if (requestFullSnapshot()) {
                            failAfter(FULL_SNAPSHOT_TIMEOUT_MS, errorCodeToMessage("DESYNC"));
                        } else {
                            fail(errorCodeToMessage("DESYNC"));
                        }
                    }
                    break;
                }
                case "error": {
                    const { code } = message.payload;
                    fail(errorMessage(code), { code });
                    break;
                }
                default:
                    break;
            }
        },
    };
}

// ─── デフォルト WebSocket URL ファクトリ ─────────────────────────────────────

const defaultBuildWsUrl = (roomId: string): string =>
    `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}/api/rooms/${roomId}/ws`;

// ─── フック公開型 ─────────────────────────────────────────────────────────────

interface UseRoomConnectionOptions {
    roomId: string;
    initialName?: string;
    /** WebSocket URL ファクトリ（デフォルト: window.location を使用） */
    buildWsUrl?: (roomId: string) => string;
    /** 席が空いたか、選んだ席が埋まっていて、参加前の画面の席の情報が古くなった */
    onSeatsChanged?: () => void;
    /** 画面を開いたときの部屋の状態。待機中でなければ、画面を見ていなくても席へ戻る */
    roomStatus?: SnapshotPayload["status"];
    /** 画面を開いたときに席に着いている人。返事を受け取れなかった自分の席かを見分けて戻る */
    roomPlayers?: { b: { name: string } | null; w: { name: string } | null };
}

interface UseRoomConnectionReturn {
    // 参加フォーム
    joinName: string;
    setJoinName: (name: string) => void;
    joinSeat: "b" | "w" | "s";
    isJoining: boolean;
    joinError: string | null;
    waitingForJoinReply: boolean;
    /** 参加を送ったまま返事を受け取っていない席。埋まっていても自分の席かもしれず、参加し直すと戻れる */
    unansweredSeats: readonly PlayerSeat[];

    // ルーム状態
    snapshot: SnapshotPayload | null;
    joined: boolean;
    /** 席を持ったまま接続に失敗した。再読み込みすると保存済みのトークンで席へ戻れる */
    connectionLost: boolean;
    /** 待機中に接続が切れてから、つなぎ直して今の部屋の状態が届くまで。席の操作は届かない */
    reconnecting: boolean;
    /** 待機画面で選んでいる開始局面 */
    localStartSfen: string | null;
    /** サーバーが受理している開始局面。対局はこの局面で始まる */
    appliedStartSfen: string | null;
    /** サーバーが受理しなかった開始局面。別の局面を選ぶと null に戻る */
    rejectedStartSfen: string | null;
    gamePhase: "waiting" | "playing";
    client: RoomClient | null;
    leaveState: LeaveState;

    // アクション
    handleJoin: (seatToJoin: "b" | "w" | "s") => void;
    /** 参加した席のまま、サーバーが必ず snapshot を返す要求を送る。送る手段が無ければ false */
    requestFullSnapshot: () => boolean;
    handleUpdateStartSfen: (startSfen: string) => void;
    /** 待機中に席を離れ、参加前の画面へ戻る */
    handleLeave: () => void;
}

// ─── フック本体 ───────────────────────────────────────────────────────────────

export function useRoomConnection({
    roomId,
    initialName = "",
    buildWsUrl = defaultBuildWsUrl,
    onSeatsChanged,
    roomStatus = "waiting",
    roomPlayers,
}: UseRoomConnectionOptions): UseRoomConnectionReturn {
    const [joinForm, dispatchJoin] = useReducer(joinFormReducer, {
        name: initialName,
        seat: "w" as "b" | "w" | "s",
        isJoining: false,
        waitingForJoinReply: false,
        unansweredSeats: [],
        error: null,
    });
    const [roomState, dispatchRoom] = useReducer(roomReducer, INITIAL_ROOM_STATE);
    const track = useUsageTracker();

    const clientRef = useRef<RoomClient | null>(null);
    const disposeConnectionRef = useRef<(() => void) | null>(null);
    const requestFullSnapshotRef = useRef<(() => boolean) | null>(null);
    const leaveRef = useRef<(() => void) | null>(null);
    const wakeRef = useRef<(() => void) | null>(null);
    const chooseStartSfenRef = useRef<((startSfen: string) => void) | null>(null);
    // 表示中の部屋。画面を離れた後は null
    const shownRoomIdRef = useRef<string | null>(null);

    const connectClient = ({
        timeoutMessage,
        seat,
        savedToken = null,
        returningTo = savedToken === null ? undefined : roomStatus,
        onOpen,
        onMessage,
    }: {
        timeoutMessage: string;
        seat: "b" | "w" | "s";
        /** 保存済みのトークンで席へ戻るとき、そのトークン。省くと初めての参加 */
        savedToken?: string | null;
        /** 利用者が押さずに席へ戻るとき、部屋の状態。待機中なら、画面が見えるまでつながない */
        returningTo?: SnapshotPayload["status"];
        onOpen: (client: RoomClient) => void;
    } & ConnectionHandlers): void => {
        disposeConnectionRef.current?.();

        let isDisposed = false;
        let initialTimeout: { run: () => void; delayMs: number } | null = null;
        let initialTimeoutId: ReturnType<typeof setTimeout> | null = null;
        let hasOpened = false;
        const joinsPlayerSeat = seat !== "s" && savedToken === null;
        // この接続の席として保存したトークン。保存領域はタブの間で共有なので、保存済みのものと
        // 違ってきたら、別のタブで席を離れたか、着き直している
        let seatToken = savedToken;
        // この接続の席のトークン。対局中に別のタブが反対の席に着くと保存領域はその席のものに替わるので、
        // 自分の席へ戻るときは保存領域を読み直さずにこれを使う。保存できない環境でも席へ戻れる
        let ownToken = savedToken;
        let joinReplyDelayed = false;
        let failAfterId: ReturnType<typeof setTimeout> | null = null;
        let isListening = true;
        let leaveTimerId: ReturnType<typeof setTimeout> | null = null;
        let leaveRequested = false;
        // つないだ後、サーバーの今の状態を snapshot で受け取ったか
        let isSynced = false;
        let serverStartSfen: string | null = null;
        let pendingStart: {
            startSfen: string;
            /** 送った時点のサーバーの開始局面 */
            previous: string | null;
            /** 変更の後に送った ping の時刻 */
            pingTs: number | null;
            accepted: boolean;
            tookOver: boolean;
        } | null = null;
        // 押した直後に画面を隠しても参加は送る。その後は、画面を見ている間だけ在席を知らせる
        const holdsWhileHidden =
            seat !== "s" && (returningTo === undefined || returningTo === "waiting");
        let hasRequestedSeat = returningTo !== undefined;
        const isIdle = (): boolean =>
            isListening && holdsWhileHidden && hasRequestedSeat && document.hidden;

        const isSeatStored = (token: string | null | undefined): boolean =>
            !!token && getStoredResumeToken(roomId) === token && getStoredSeat(roomId) === seat;
        const seatChangedElsewhere = (): boolean => seatToken !== null && !isSeatStored(seatToken);

        const clearLeaveTimer = (): void => {
            if (leaveTimerId !== null) {
                clearTimeout(leaveTimerId);
                leaveTimerId = null;
            }
        };

        const clearInitialTimeout = (): void => {
            if (initialTimeoutId !== null) {
                clearTimeout(initialTimeoutId);
                initialTimeoutId = null;
            }
            initialTimeout = null;
        };

        // 画面を見ていない間は接続を止めるので、応答が無いとは数えない。戻ったら初めから待つ
        const runInitialTimeout = (): void => {
            if (!initialTimeout) return;
            if (initialTimeoutId !== null) clearTimeout(initialTimeoutId);
            initialTimeoutId = setTimeout(() => {
                initialTimeoutId = null;
                if (isIdle()) return;
                const expired = initialTimeout;
                initialTimeout = null;
                expired?.run();
            }, initialTimeout.delayMs);
        };
        const startInitialTimeout = (run: () => void, delayMs: number): void => {
            initialTimeout = { run, delayMs };
            runInitialTimeout();
        };

        const newClient = createRoomClient({
            wsUrl: buildWsUrl(roomId),
            autoReconnect: true,
            // RoomClient は resume し直せたときにも、再接続を諦めたときにもこれを呼ぶ。
            // 諦めたときだけ状態が disconnected になっている。待機中に諦められたまま参加済みの
            // 表示を続けると、対局が始まっても画面は気づけない
            onReconnect: () => {
                if (isListening && newClient.getStatus() === "disconnected") {
                    track("failure", { kind: "online_connect" });
                    fail(timeoutMessage);
                }
            },
            getResumeToken: () => (isListening && seatChangedElsewhere() ? null : ownToken),
            isIdle,
            onOpen: ({ reconnect }) => {
                if (isDisposed) {
                    return;
                }
                if (isListening && seatChangedElsewhere()) {
                    returnToForm(t("onlineGame.room.seatLeftElsewhereMessage"));
                    return;
                }
                if (!hasOpened) {
                    hasOpened = true;
                    startInitialTimeout(waitForInitialSnapshot, INITIAL_SNAPSHOT_TIMEOUT_MS);
                }
                if (reconnect) return;
                hasRequestedSeat = true;
                onOpen(newClient);
            },
        });

        clientRef.current = newClient;
        // サーバーが必ず snapshot を返すのは、対局者なら lastEventId 0 の resume、観戦者なら参加し直し
        const requestFullSnapshot = (): boolean => {
            if (seat === "s") {
                onOpen(newClient);
                return true;
            }
            if (ownToken === null) return false;
            newClient.resume({ resumeToken: ownToken, lastEventId: 0 });
            return true;
        };
        requestFullSnapshotRef.current = requestFullSnapshot;
        wakeRef.current = () => {
            if (!isListening) return;
            runInitialTimeout();
            newClient.wake();
        };

        const sendStartSfen = (startSfen: string, tookOver: boolean): void => {
            newClient.updateSettings({ startSfen });
            pendingStart = {
                startSfen,
                previous: serverStartSfen,
                pingTs: newClient.ping(),
                accepted: false,
                tookOver,
            };
        };
        chooseStartSfenRef.current = (startSfen) => {
            if (!isListening || !isSynced) return;
            const sent = isSendableStartSfen(startSfen);
            if (sent) sendStartSfen(startSfen, false);
            dispatchRoom({ type: "start_sfen_chosen", startSfen, sent });
        };
        // サーバーは、操作権の無い接続からの変更と、対局を始められない局面を、知らせずに捨てる。
        // 変更の後に送った ping の応答が先に来たら、捨てられている
        const settleStartSfen = (message: ServerMessage): void => {
            if (message.t === "snapshot") {
                serverStartSfen = message.payload.settings.startSfen;
            } else if (message.t === "event" && message.payload.kind === "settings_updated") {
                serverStartSfen = message.payload.settings.startSfen;
            } else if (message.t !== "pong") {
                return;
            }
            const reconnected = message.t === "snapshot" && !isSynced;
            if (message.t === "snapshot") isSynced = true;
            if (!pendingStart) return;
            const { startSfen, previous, pingTs, tookOver } = pendingStart;
            if (serverStartSfen === startSfen) pendingStart.accepted = true;
            const { accepted } = pendingStart;

            if (reconnected) {
                // 切れた接続で送った変更が届いていなければ送り直す。その間に別の変更があれば、そちらに従う
                if (!accepted && serverStartSfen === previous) {
                    sendStartSfen(startSfen, false);
                    return;
                }
            } else if (message.t !== "pong" || message.payload.ts !== pingTs) {
                return;
            } else if (!accepted && !tookOver && ownToken !== null) {
                // 同じ席を開いた別のタブに操作権がある。いま操作しているこの画面へ移してから送り直す
                newClient.resume({ resumeToken: ownToken, lastEventId: 0 });
                sendStartSfen(startSfen, true);
                return;
            }
            pendingStart = null;
            dispatchRoom({ type: "start_sfen_settled", rejected: !reconnected && !accepted });
        };
        leaveRef.current = () => {
            if (!isListening) return;
            leaveRequested = true;
            dispatchRoom({ type: "leave", state: "leaving" });
            newClient.leave();
            clearLeaveTimer();
            leaveTimerId = setTimeout(() => {
                dispatchRoom({ type: "leave", state: "failed" });
                leaveTimerId = setTimeout(() => {
                    leaveTimerId = null;
                    dispatchRoom({ type: "leave", state: "idle" });
                }, LEAVE_FAILED_NOTICE_MS);
            }, LEAVE_TIMEOUT_MS);
        };
        dispatchRoom({ type: "client_set", client: newClient });

        // 席を持たない状態に戻す。先に閉じるだけだと、RoomClient がつなぎ直して参加し直すことがある
        const returnToForm = (messageText: string | null): void => {
            cleanup();
            dispatchRoom({ type: "seat_left" });
            dispatchJoin(
                messageText === null
                    ? { type: "room_changed" }
                    : { type: "error", message: messageText },
            );
            onSeatsChanged?.();
        };

        const finishLeave = (): void => {
            if (!seatChangedElsewhere()) forgetSeat(roomId);
            returnToForm(null);
        };

        const fail = (
            messageText: string,
            { initialTimeout = false, code }: { initialTimeout?: boolean; code?: ErrorCode } = {},
        ): void => {
            if (isDisposed) {
                return;
            }
            if (seatChangedElsewhere()) {
                returnToForm(t("onlineGame.room.seatLeftElsewhereMessage"));
                return;
            }
            if (code !== undefined && isResumeTokenRejected(code)) {
                // 離れた後、left が届く前に切れていた
                if (leaveRequested) {
                    finishLeave();
                    return;
                }
                // 保存済みのトークンの有無で再読み込みの案内を決めるので、先に捨てる
                forgetSeat(roomId);
            }
            dispatchJoin({ type: "error", message: messageText });
            const storedSeat = getStoredSeat(roomId);
            dispatchRoom({
                type: "connection_failed",
                initialTimeout,
                canResume:
                    getStoredResumeToken(roomId) !== null &&
                    (storedSeat === "b" || storedSeat === "w"),
            });
            cleanup();
            if (code === "ROOM_FULL") onSeatsChanged?.();
        };

        const failInitialConnection = (): void => {
            track("failure", { kind: "online_connect" });
            // 保存済みの席に復帰中なら、応答がないだけで他の席を案内しない
            fail(timeoutMessage, { initialTimeout: true });
        };

        const waitForInitialSnapshot = (): void => {
            if (joinsPlayerSeat && !isSeatStored(seatToken)) {
                // サーバーは席の確保後に復帰トークンを返す。受理されたか不明な間は
                // 接続を閉じたり、プレイヤーに別の席を選ばせたりしない。
                joinReplyDelayed = true;
                dispatchJoin({ type: "join_reply_delayed" });
                return;
            }
            failInitialConnection();
        };

        const unsubscribe = newClient.subscribe((message: ServerMessage) => {
            if (isDisposed) {
                return;
            }
            // joined は席の受理だけで、待機や対局を表示する局面はまだ届いていない
            if (message.t === "snapshot") {
                joinReplyDelayed = false;
                clearInitialTimeout();
            }
            if (joinsPlayerSeat && message.t === "joined" && message.payload.seat === seat) {
                ownToken = message.payload.resumeToken ?? null;
            }
            onMessage({
                client: newClient,
                message,
                stopListening: () => {
                    isListening = false;
                    clearInitialTimeout();
                    clearLeaveTimer();
                    if (failAfterId !== null) {
                        clearTimeout(failAfterId);
                        failAfterId = null;
                    }
                    unsubscribe();
                },
                fail,
                finishLeave,
                requestFullSnapshot,
                failAfter: (delayMs, messageText) => {
                    // 切断して要求を送り直しても、待つ時間は最初の要求から数える
                    failAfterId ??= setTimeout(() => fail(messageText), delayMs);
                },
            });
            if (isListening) settleStartSfen(message);
            if (joinsPlayerSeat && message.t === "joined" && message.payload.seat === seat) {
                // RoomClient が復帰トークンを、onMessage が席を保存した後で確認する。
                const { resumeToken = null } = message.payload;
                seatToken = isSeatStored(resumeToken) ? resumeToken : null;
                if (joinReplyDelayed && seatToken === null) {
                    // 遅れて席だけ受理されても、局面が来ず復帰情報も残せない間は待機案内を保つ。
                    dispatchJoin({ type: "join_reply_delayed" });
                } else if (joinReplyDelayed) {
                    joinReplyDelayed = false;
                    if (!initialTimeout) {
                        startInitialTimeout(waitForInitialSnapshot, INITIAL_SNAPSHOT_TIMEOUT_MS);
                    }
                }
            }
        });
        newClient.subscribeStatus((status: RoomClientStatus) => {
            if (status !== "reconnecting" || !isListening) return;
            isSynced = false;
            dispatchRoom({ type: "reconnecting" });
        });

        const cleanup = (): void => {
            if (isDisposed) {
                return;
            }
            isDisposed = true;
            clearInitialTimeout();
            clearLeaveTimer();
            if (failAfterId !== null) {
                clearTimeout(failAfterId);
                failAfterId = null;
            }
            unsubscribe();
            newClient.disconnect();
            if (clientRef.current === newClient) {
                clientRef.current = null;
                requestFullSnapshotRef.current = null;
                leaveRef.current = null;
                wakeRef.current = null;
                chooseStartSfenRef.current = null;
                dispatchRoom({ type: "client_cleared" });
            }
        };

        startInitialTimeout(failInitialConnection, OPEN_TIMEOUT_MS);

        disposeConnectionRef.current = cleanup;
    };

    // ─── WebSocket 接続 + join 送信 ──────────────────────────────────────────

    const refreshUnansweredSeats = (): void => {
        dispatchJoin({
            type: "unanswered_seats",
            seats: PLAYER_SEATS.filter((seat) => getPendingJoinId(roomId, seat) !== null),
        });
    };

    const findUnansweredSeat = (
        players: UseRoomConnectionOptions["roomPlayers"],
    ): { seat: PlayerSeat; name: string } | null => {
        for (const seat of PLAYER_SEATS) {
            const player = players?.[seat];
            if (player && getPendingJoinId(roomId, seat) !== null) {
                return { seat, name: player.name };
            }
        }
        return null;
    };

    const joinSeatAs = (
        seatToJoin: "b" | "w" | "s",
        name: string,
        {
            returningTo,
            watchNameIfRefused,
        }: {
            /** 返事の届いていない席へ戻るときの、部屋の状態。渡すと、席が空いていても新しく参加しない */
            returningTo?: SnapshotPayload["status"];
            /** 観戦を押した人を席へ戻すとき、観戦に使う名前。自分の席でなければ観戦に切り替える */
            watchNameIfRefused?: string;
        } = {},
    ): void => {
        dispatchJoin({ type: "start_join", seat: seatToJoin });

        // 対局者の席は、joined が届く前に切れても同じ値で送り直せば、確保済みの席に戻れる。
        // つなぎ直しを諦めた後の押し直しや再読み込みでも戻れるよう、返事が届くまで同じ値を使う
        let pendingJoin =
            seatToJoin === "s"
                ? null
                : {
                      seat: seatToJoin,
                      joinId: getPendingJoinId(roomId, seatToJoin) ?? crypto.randomUUID(),
                  };
        // 返事が届いていないだけの対局者に観戦の画面を開くと、解析を使ってから席へ戻れる。
        // 自分の席でないと分かるまで、観戦を始めない
        let mayHoldSeat =
            seatToJoin === "s" &&
            PLAYER_SEATS.some((seat) => getPendingJoinId(roomId, seat) !== null);
        const waitingRoom = createWaitingRoomHandlers({
            roomId,
            seat: seatToJoin,
            dispatchRoom,
            dispatchJoin,
            errorMessage: errorCodeToMessage,
        });

        connectClient({
            timeoutMessage: t("onlineGame.room.joinTimeoutError"),
            seat: seatToJoin,
            returningTo,
            onOpen: (client) => {
                if (pendingJoin) {
                    storePendingJoinId(roomId, pendingJoin.seat, pendingJoin.joinId);
                    refreshUnansweredSeats();
                }
                client.join({
                    seat: seatToJoin,
                    name,
                    ...(pendingJoin && {
                        joinId: pendingJoin.joinId,
                        // 埋まっているのを見てから届くまでに空くと、ほかの人の名前で参加してしまう
                        ...(returningTo && { returnOnly: true }),
                    }),
                });
            },
            onMessage: (context) => {
                const { message } = context;
                if (
                    pendingJoin &&
                    (message.t === "joined" ||
                        (message.t === "error" && isJoinRefused(message.payload.code)))
                ) {
                    removePendingJoinId(roomId, pendingJoin.seat);
                    pendingJoin = null;
                    refreshUnansweredSeats();
                    if (message.t === "error" && watchNameIfRefused !== undefined) {
                        joinSeatAs("s", watchNameIfRefused);
                        return;
                    }
                }
                if (mayHoldSeat && message.t !== "error") {
                    if (message.t !== "snapshot") return;
                    const { status, players } = message.payload;
                    const held = status === "finished" ? null : findUnansweredSeat(players);
                    if (held) {
                        joinSeatAs(held.seat, held.name, {
                            returningTo: status,
                            watchNameIfRefused: name,
                        });
                        return;
                    }
                    mayHoldSeat = false;
                    for (const seat of PLAYER_SEATS) removePendingJoinId(roomId, seat);
                    refreshUnansweredSeats();
                }
                waitingRoom.onMessage(context);
            },
        });
    };

    const handleJoin = (seatToJoin: "b" | "w" | "s"): void => {
        // 画面を離れた後に呼ばれて接続を作ると、本人のいない席が残る
        if (joinForm.isJoining || shownRoomIdRef.current !== roomId) return;
        if (!joinForm.name.trim()) {
            dispatchJoin({ type: "error", message: t("onlineGame.room.playerNameRequiredError") });
            return;
        }
        joinSeatAs(seatToJoin, joinForm.name.trim());
    };

    // ─── ページロード時 resume 自動接続・ルームを離れる時の cleanup ─────────

    const connectClientEvent = useEffectEvent(connectClient);
    const refreshUnansweredSeatsEvent = useEffectEvent(refreshUnansweredSeats);
    const returnToUnansweredSeat = useEffectEvent(() => {
        if (roomStatus === "finished") return;
        const held = findUnansweredSeat(roomPlayers);
        if (held) joinSeatAs(held.seat, held.name, { returningTo: roomStatus });
    });

    useEffect(() => {
        // ルーターは roomId だけが変わる遷移でページを作り直さないので、
        // 前のルームの接続と状態が次のルームに残らないようにする
        shownRoomIdRef.current = roomId;
        const leaveRoom = (): void => {
            shownRoomIdRef.current = null;
            disposeConnectionRef.current?.();
            disposeConnectionRef.current = null;
            dispatchRoom({ type: "room_changed" });
            dispatchJoin({ type: "room_changed" });
        };

        refreshUnansweredSeatsEvent();
        const token = getStoredResumeToken(roomId);
        const seat = getStoredSeat(roomId);
        if (!token || (seat !== "b" && seat !== "w")) {
            returnToUnansweredSeat();
            return leaveRoom;
        }

        dispatchJoin({ type: "start_join", seat });

        connectClientEvent({
            timeoutMessage: t("onlineGame.room.rejoinTimeoutError"),
            seat,
            savedToken: token,
            onOpen: (client) => {
                client.resume({ resumeToken: token, lastEventId: 0 });
            },
            ...createWaitingRoomHandlers({
                roomId,
                seat,
                dispatchRoom,
                dispatchJoin,
                errorMessage: () => t("onlineGame.room.rejoinSessionLostError"),
            }),
        });
        return leaveRoom;
    }, [roomId]);

    useEffect(() => {
        const wake = (): void => {
            if (!document.hidden) wakeRef.current?.();
        };
        document.addEventListener("visibilitychange", wake);
        return () => document.removeEventListener("visibilitychange", wake);
    }, []);

    // 別のタブが席を離れると、この画面の接続は、保存済みの席が消えるより先に切られることがある
    const seatsChanged = useEffectEvent(() => onSeatsChanged?.());
    const { connectionLost } = roomState;
    const { seat: joinSeat } = joinForm;
    useEffect(() => {
        if (!connectionLost) return;
        const checkSeat = (): void => {
            if (getStoredResumeToken(roomId) !== null && getStoredSeat(roomId) === joinSeat) return;
            dispatchRoom({ type: "seat_left" });
            dispatchJoin({
                type: "error",
                message: t("onlineGame.room.seatLeftElsewhereMessage"),
            });
            seatsChanged();
        };
        window.addEventListener("storage", checkSeat);
        return () => window.removeEventListener("storage", checkSeat);
    }, [connectionLost, joinSeat, roomId]);

    return {
        joinName: joinForm.name,
        setJoinName: (name) => dispatchJoin({ type: "set_name", name }),
        joinSeat,
        isJoining: joinForm.isJoining,
        joinError: joinForm.error,
        waitingForJoinReply: joinForm.waitingForJoinReply,
        unansweredSeats: joinForm.unansweredSeats,

        snapshot: roomState.snapshot,
        joined: roomState.joined,
        connectionLost,
        reconnecting: roomState.reconnecting,
        localStartSfen: roomState.localStartSfen,
        appliedStartSfen: roomState.appliedStartSfen,
        rejectedStartSfen: roomState.rejectedStartSfen,
        gamePhase: roomState.gamePhase,
        client: roomState.client,
        leaveState: roomState.leaveState,

        handleJoin,
        requestFullSnapshot: () => requestFullSnapshotRef.current?.() ?? false,
        handleUpdateStartSfen: (startSfen) => chooseStartSfenRef.current?.(startSfen),
        handleLeave: () => leaveRef.current?.(),
    };
}
