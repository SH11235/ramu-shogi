import { splitLocalePrefix } from "@shogi/i18n";

// サーバーが発行する部屋の ID は英数字 6 文字。それ以外の ID の部屋は存在しない
const ROOM_ID_RE = /^[A-Za-z0-9]{6}$/;
const INVITE_PATH_RE = /^\/online\/([A-Za-z0-9]{6})\/?$/;
// 同じ形でも、部屋ではない画面のパス
const RESERVED_IDS = new Set(["create"]);

export type RoomIdInputResult =
    | { kind: "empty" }
    | { kind: "ok"; roomId: string }
    | { kind: "invalid"; message: string };

const INVALID_ID_MESSAGE = "英数字 6 文字を入れると参加できます";
const INVALID_LINK_MESSAGE = "届いた招待リンクを貼ると参加できます";

function roomIdFromLink(text: string): string | null {
    // スキームを省いたリンク（example.com/online/…）も、ホストから始まるものとして読む
    const withScheme =
        /^[a-z][a-z0-9+.-]*:\/\//i.test(text) || text.startsWith("/") ? text : `https://${text}`;
    let url: URL;
    try {
        url = new URL(withScheme, "https://invalid.invalid");
    } catch {
        return null;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    // pathname は「..」などを畳んだ後のものなので、ブラウザで開いたときに着く部屋と一致する
    // 表示言語の接頭辞 (`/en/online/…`) のついたリンクも同じ部屋を指す
    const id = INVITE_PATH_RE.exec(splitLocalePrefix(url.pathname).path)?.[1];
    return id && !RESERVED_IDS.has(id) ? id : null;
}

/** 参加の欄に入れた招待リンクか ID から、部屋の ID を取り出す。 */
export function parseRoomIdInput(input: string): RoomIdInputResult {
    const text = input.trim();
    if (!text) return { kind: "empty" };
    if (!text.includes("/")) {
        return ROOM_ID_RE.test(text) && !RESERVED_IDS.has(text)
            ? { kind: "ok", roomId: text }
            : { kind: "invalid", message: INVALID_ID_MESSAGE };
    }
    const fromLink = roomIdFromLink(text);
    return fromLink
        ? { kind: "ok", roomId: fromLink }
        : { kind: "invalid", message: INVALID_LINK_MESSAGE };
}
