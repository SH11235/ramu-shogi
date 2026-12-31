import type {
    EventMessage,
    JoinPayload,
    GameResult as ProtocolGameResult,
    RoomEvent as ProtocolRoomEvent,
    ServerMessage as ProtocolServerMessage,
    SnapshotPayload as ProtocolSnapshotPayload,
    SnapshotMessage,
} from "@shogi/match-protocol";

export type { ClientMessage, ClientMessageType, Seat } from "@shogi/match-protocol";

export type GameResult = Omit<ProtocolGameResult, "reason"> & { reason: string };

type WithReceivedResult<T> = T extends { result: ProtocolGameResult }
    ? Omit<T, "result"> & { result: GameResult }
    : T;

export type RoomEvent = WithReceivedResult<ProtocolRoomEvent>;
export type SnapshotPayload = Omit<ProtocolSnapshotPayload, "result"> & { result?: GameResult };
export type ServerMessage =
    | Exclude<ProtocolServerMessage, EventMessage | SnapshotMessage>
    | (Omit<EventMessage, "payload"> & { payload: RoomEvent })
    | (Omit<SnapshotMessage, "payload"> & { payload: SnapshotPayload });

// ─── RoomClient インターフェース ──────────────────────────────────────────
export interface RoomClient {
    join(params: JoinPayload): void;
    /** 待機中に自分の席を空ける。空いたら left が届く */
    leave(): void;
    resume(params: { resumeToken: string; lastEventId: number }): void;
    move(params: { eventId: number; usi: string; sfen: string }): void;
    resign(params: { eventId: number }): void;
    checkmate(params: { eventId: number }): void;
    /** 送った番号を返し、拒まれたときの error の clientMsgId がこの番号になる。送れなければ null */
    consumeAnalysis(params: { eventId: number; ply: number }): number | null;
    updateSettings(params: { startSfen: string }): void;
    ack(params: { lastEventId: number }): void;
    sync(params: { sinceEventId: number }): void;
    /**
     * 送った時刻を返し、応答の pong の ts が同じ値になる。送れなければ null。サーバーは届いた順に
     * 処理するので、pong が届いたら、それより前に送った操作の結果は届き終えている
     */
    ping(): number | null;
    /** isIdle が終わったときに呼ぶ。止めていた接続をするか、すぐ ping を送る */
    wake(): void;

    takebackRequest(params: { eventId: number }): void;
    takebackResponse(params: { eventId: number; accept: boolean }): void;
    takebackCancel(params: { eventId: number }): void;

    subscribe(handler: (msg: ServerMessage) => void): () => void;
    /** 接続状態が変わるたびに、変わった後の状態で呼ばれる。disconnect() による切断は通知しない */
    subscribeStatus(handler: (status: RoomClientStatus) => void): () => void;
    disconnect(): void;
    getStatus(): RoomClientStatus;
}

export type RoomClientStatus = "connecting" | "connected" | "reconnecting" | "disconnected";

export interface RoomClientOpenEvent {
    reconnect: boolean;
}

export interface RoomClientOptions {
    wsUrl: string;
    onOpen?: (event: RoomClientOpenEvent) => void;
    onReconnect?: () => void;
    /**
     * 再接続で席へ戻るのに使うトークン。null を返すと resume せず、新しい接続として onOpen を呼ぶ。
     * 省くと、保存済みのトークンを使う
     */
    getResumeToken?: () => string | null;
    /**
     * 真の間は定期の ping を送らず、接続もしない。つなぐ途中で真になったら、開いても何も送らずに
     * 閉じる。サーバーは最後の通信から在席を決めるので、送り続けると、画面を見ていない人が在席になる
     */
    isIdle?: () => boolean;
    autoReconnect?: boolean;
}
