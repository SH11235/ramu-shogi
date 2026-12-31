/**
 * 別のページで選んだものを、対局ページ（`/play`）へ引き継ぐ。見ていた局面（棋譜ビューアの
 * 「この局面から対局」など）か、一覧で選んだ指しかけの対局か、開始局面の編集を開く指定の、どれか一つ。
 *
 * 手順は長くなりうるので URL には載せず、同じタブの sessionStorage に置く。渡す側が置いてから
 * `/play` へ移り、`/play` は開くときに読む。`/play` を開き直したときに前の引き継ぎがまた出てこないよう、
 * 盤に読み込み終えたとき（`App`）と、`/play` 以外の画面へ移ったとき（`router`）に `clearPlayHandoff` で消す。
 * 開いた時点で消さないのは、Wasm が 404 だと盤の準備ができる前にページごと読み直すため。
 */

import type { PlayFromPosition } from "@shogi/ui";

const POSITION_KEY = "ramu_review_kifu";
const RESUME_KEY = "ramu-resume-game";
const EDITOR_KEY = "ramu-open-position-editor";

/** 引き継ぐ局面を置く。置けなかったら（ストレージが使えない等）false。 */
export function savePlayHandoff(position: PlayFromPosition): boolean {
    clearPlayHandoff();
    try {
        window.sessionStorage.setItem(
            POSITION_KEY,
            JSON.stringify({ sfen: position.sfen, moves: position.moves }),
        );
        return true;
    } catch {
        return false;
    }
}

/** 引き継がれた局面を読む（消さない）。無い・壊れているときは undefined。 */
export function readPlayHandoff(): PlayFromPosition | undefined {
    try {
        const raw = window.sessionStorage.getItem(POSITION_KEY);
        if (!raw) return undefined;
        const parsed: unknown = JSON.parse(raw);
        if (parsed === null || typeof parsed !== "object") return undefined;
        const { sfen, moves } = parsed as { sfen?: unknown; moves?: unknown };
        if (typeof sfen !== "string" || sfen.trim() === "") return undefined;
        if (!Array.isArray(moves) || !moves.every((move) => typeof move === "string")) {
            return undefined;
        }
        return { sfen, moves };
    } catch {
        return undefined;
    }
}

/** 一覧で選んだ対局の続きを、次に開く対局画面で始める。 */
export function requestResume(id: string): void {
    clearPlayHandoff();
    try {
        window.sessionStorage.setItem(RESUME_KEY, id);
    } catch {
        // 置けなければ、対局画面で最後の指しかけを選べる。
    }
}

export function readResumeRequest(): string | null {
    try {
        return window.sessionStorage.getItem(RESUME_KEY);
    } catch {
        return null;
    }
}

/** 次に開く対局画面で、開始局面の編集を開いて始める。置けなかったら false。 */
export function requestPositionEditor(): boolean {
    clearPlayHandoff();
    try {
        window.sessionStorage.setItem(EDITOR_KEY, "1");
        return true;
    } catch {
        return false;
    }
}

export function readPositionEditorRequest(): boolean {
    try {
        return window.sessionStorage.getItem(EDITOR_KEY) !== null;
    } catch {
        return false;
    }
}

/** 引き継がれた局面と、選んだ対局・編集の指定を消す。 */
export function clearPlayHandoff(): void {
    try {
        window.sessionStorage.removeItem(POSITION_KEY);
        window.sessionStorage.removeItem(RESUME_KEY);
        window.sessionStorage.removeItem(EDITOR_KEY);
    } catch {
        // ストレージが使えないなら、消すものも無い。
    }
}
