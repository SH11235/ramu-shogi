// サーバーが発行する部屋の ID は英数字 6 文字。それ以外の ID の部屋は存在しない
const ROOM_ID_RE = /^[A-Za-z0-9]{6}$/;
const INVITE_PATH_RE = /\/online\/([^/?#\s]+)/;

export type RoomIdInputResult =
    | { kind: "empty" }
    | { kind: "ok"; roomId: string }
    | { kind: "invalid"; message: string };

/** 参加の欄に入れた招待リンクか ID から、部屋の ID を取り出す。 */
export function parseRoomIdInput(input: string): RoomIdInputResult {
    const text = input.trim();
    if (!text) return { kind: "empty" };
    const fromUrl = INVITE_PATH_RE.exec(text)?.[1];
    const candidate = fromUrl ?? text;
    if (ROOM_ID_RE.test(candidate)) return { kind: "ok", roomId: candidate };
    return {
        kind: "invalid",
        message: fromUrl
            ? "招待リンクの形ではありません。届いたリンクをそのまま貼り付けてください"
            : "招待リンクか、英数字 6 文字の ID を入れてください",
    };
}
