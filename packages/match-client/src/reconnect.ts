// 自動再接続ロジック（指数バックオフ）と resumeToken/seat の localStorage 管理

import type { ErrorCode } from "@shogi/match-protocol";
import type { Seat } from "./types";

/** バックオフ時間（ms）: 1s → 2s → 4s → 8s → 16s */
const BACKOFF_DELAYS_MS = [1000, 2000, 4000, 8000, 16000] as const;

interface ReconnectManager {
    /** 次の再接続を予約する。最大試行数を超えた場合は onMaxRetriesReached を呼ぶ */
    schedule(connect: () => void): void;
    /** 再接続に成功したときに呼ぶ（試行回数をリセット） */
    reset(): void;
    /** 予約済みの再接続をキャンセルする */
    cancel(): void;
    /** 現在の試行回数 */
    getAttempt(): number;
}

export function createReconnectManager(options: {
    maxRetries: number;
    onAttempt?: (attempt: number, delayMs: number) => void;
    onMaxRetriesReached: () => void;
}): ReconnectManager {
    let attempt = 0;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    return {
        schedule(connect: () => void): void {
            if (attempt >= options.maxRetries) {
                options.onMaxRetriesReached();
                return;
            }

            const delayMs = BACKOFF_DELAYS_MS[Math.min(attempt, BACKOFF_DELAYS_MS.length - 1)];
            options.onAttempt?.(attempt + 1, delayMs);
            attempt++;

            timeoutId = setTimeout(connect, delayMs);
        },

        reset(): void {
            attempt = 0;
            if (timeoutId !== null) {
                clearTimeout(timeoutId);
                timeoutId = null;
            }
        },

        cancel(): void {
            if (timeoutId !== null) {
                clearTimeout(timeoutId);
                timeoutId = null;
            }
        },

        getAttempt(): number {
            return attempt;
        },
    };
}

/** localStorage のキー名 */
function resumeTokenKey(roomId: string): string {
    return `ramu_resume_token_${roomId}`;
}

/** resumeToken を localStorage から取得する */
export function getStoredResumeToken(roomId: string): string | null {
    try {
        return localStorage.getItem(resumeTokenKey(roomId));
    } catch {
        // localStorage が利用できない環境では null を返す
        return null;
    }
}

/** resumeToken を localStorage に保存する */
export function storeResumeToken(roomId: string, token: string): void {
    try {
        localStorage.setItem(resumeTokenKey(roomId), token);
    } catch {
        // 保存できない場合は無視
    }
}

/** resumeToken を localStorage から削除する */
export function removeStoredResumeToken(roomId: string): void {
    try {
        localStorage.removeItem(resumeTokenKey(roomId));
    } catch {
        // 無視
    }
}

// resume にこれらが返ったら、保存済みのトークンでは二度と席へ戻れない。残すと開き直すたびに
// 同じトークンで resume し直して同じエラーになる
const RESUME_TOKEN_REJECTED_CODES: ReadonlySet<ErrorCode> = new Set([
    "INVALID_TOKEN",
    "ROOM_NOT_FOUND",
    "ROOM_EXPIRED",
]);

/** resume への応答が、保存済みの席とトークンを捨てるべきエラーか */
export function isResumeTokenRejected(code: ErrorCode): boolean {
    return RESUME_TOKEN_REJECTED_CODES.has(code);
}

// ─── 参加の返事を待つ joinId の管理 ───────────────────────────────────────────

/** タブの保存領域に書けない環境でも、ページを開いている間は同じ値で参加し直せるようにする */
const unsavedJoinIds = new Map<string, string>();

function pendingJoinIdKey(roomId: string, seat: "b" | "w"): string {
    return `ramu_pending_join_${roomId}_${seat}`;
}

/** 送ったまま joined を受け取っていない参加の joinId。サーバーが席を確保していれば、同じ値で戻れる */
export function getPendingJoinId(roomId: string, seat: "b" | "w"): string | null {
    const key = pendingJoinIdKey(roomId, seat);
    try {
        return unsavedJoinIds.get(key) ?? sessionStorage.getItem(key);
    } catch {
        return unsavedJoinIds.get(key) ?? null;
    }
}

// 別のタブが同じ値で参加し直すと、先のタブに届いたばかりのトークンが無効になるので、タブごとに持つ
export function storePendingJoinId(roomId: string, seat: "b" | "w", joinId: string): void {
    const key = pendingJoinIdKey(roomId, seat);
    try {
        sessionStorage.setItem(key, joinId);
    } catch {
        unsavedJoinIds.set(key, joinId);
    }
}

export function removePendingJoinId(roomId: string, seat: "b" | "w"): void {
    const key = pendingJoinIdKey(roomId, seat);
    unsavedJoinIds.delete(key);
    try {
        sessionStorage.removeItem(key);
    } catch {
        // 無視
    }
}

// ─── seat の localStorage 管理 ────────────────────────────────────────────────

function seatKey(roomId: string): string {
    return `ramu_seat_${roomId}`;
}

/** seat を localStorage から取得する */
export function getStoredSeat(roomId: string): Seat | null {
    try {
        const s = localStorage.getItem(seatKey(roomId));
        if (s === "b" || s === "w" || s === "s") return s;
        return null;
    } catch {
        return null;
    }
}

/** seat を localStorage に保存する */
export function storeSeat(roomId: string, seat: Seat): void {
    try {
        localStorage.setItem(seatKey(roomId), seat);
    } catch {
        // 保存できない場合は無視
    }
}

/** seat を localStorage から削除する */
export function removeStoredSeat(roomId: string): void {
    try {
        localStorage.removeItem(seatKey(roomId));
    } catch {
        // 無視
    }
}
