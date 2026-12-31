/**
 * 対局ページ（`/play`）で選んだ対局の始まり（編集した局面と、そこまでの手順）の控え。読み直し・戻る・
 * 研究ノートからの戻りで、並べた駒と手順を失わないようにする。別のページからの引き継ぎ（`playHandoff`）と
 * 違い、`/play` を離れても消さない。同じタブの sessionStorage に置くので、タブを閉じれば消える。
 */

import type { EditedStart, OpenEditorOnReady, PlayFromPosition } from "@shogi/ui";
import { readPlayHandoff, readPositionEditorRequest, readResumeRequest } from "./playHandoff";

const KEY = "ramu-play-edited-start";

/** 控えを読む。無い・壊れているときは null。 */
export function readEditedStart(): EditedStart | null {
    try {
        const parsed: unknown = JSON.parse(window.sessionStorage.getItem(KEY) ?? "null");
        if (parsed === null || typeof parsed !== "object") return null;
        const { startSfen, moves, editing } = parsed as Record<string, unknown>;
        if (typeof startSfen !== "string" || startSfen.trim() === "") return null;
        if (!Array.isArray(moves) || !moves.every((move) => typeof move === "string")) return null;
        return { sfen: startSfen, moves, editing: editing === true };
    } catch {
        return null;
    }
}

/** 選んだ対局の始まりを控える。null なら控えを消す。 */
export function keepEditedStart(start: EditedStart | null): void {
    if (!start) {
        clearEditedStart();
        return;
    }
    try {
        window.sessionStorage.setItem(
            KEY,
            JSON.stringify({
                startSfen: start.sfen,
                moves: start.moves,
                editing: start.editing,
            }),
        );
    } catch {
        // 置けなければ、開き直したときに平手から始まるだけ。
    }
}

export function clearEditedStart(): void {
    try {
        window.sessionStorage.removeItem(KEY);
    } catch {
        // ストレージが使えないなら、消すものも無い。
    }
}

export interface PlayOpening {
    /** 最初に読み込む局面。無ければ平手から始める */
    review: PlayFromPosition | undefined;
    /** 選んだ始まりの控えから始めるか（引き継ぎ・指しかけの対局の指定があれば、そちらを使う） */
    restored: boolean;
    /** 開始局面の編集を開いて始めるか。前に並べた局面の控えがあれば、選んで来たときもその続きになる */
    editing: OpenEditorOnReady | undefined;
}

export function readPlayOpening(): PlayOpening {
    const handoff = readPlayHandoff();
    const edited = handoff || readResumeRequest() ? null : readEditedStart();
    return {
        review: handoff ?? (edited ? { sfen: edited.sfen, moves: edited.moves } : undefined),
        restored: edited !== null,
        editing: readPositionEditorRequest()
            ? "requested"
            : edited?.editing
              ? "restored"
              : undefined,
    };
}
