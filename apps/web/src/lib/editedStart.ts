/**
 * 対局ページ（`/play`）で編集した開始局面の控え。読み直し・戻る・研究ノートからの戻りで、並べた駒を失わない
 * ようにする。別のページからの引き継ぎ（`playHandoff`）と違い、`/play` を離れても消さない。同じタブの
 * sessionStorage に置くので、タブを閉じれば消える。
 */

import type { EditedStart, PlayFromPosition } from "@shogi/ui";
import { readPlayHandoff, readResumeRequest } from "./playHandoff";

const KEY = "ramu-play-edited-start";

/** 控えを読む。無い・壊れているときは null。 */
export function readEditedStart(): EditedStart | null {
    try {
        const parsed: unknown = JSON.parse(window.sessionStorage.getItem(KEY) ?? "null");
        if (parsed === null || typeof parsed !== "object") return null;
        const { startSfen, editing } = parsed as { startSfen?: unknown; editing?: unknown };
        if (typeof startSfen !== "string" || startSfen.trim() === "") return null;
        return { sfen: startSfen, editing: editing === true };
    } catch {
        return null;
    }
}

function writeEditedStart(start: EditedStart): void {
    try {
        window.sessionStorage.setItem(
            KEY,
            JSON.stringify({ startSfen: start.sfen, editing: start.editing }),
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
    /** 編集した局面の控えから始めるか（引き継ぎ・指しかけの対局の指定があれば、そちらを使う） */
    restored: boolean;
    /** 開始局面の編集を開いて始めるか */
    editing: boolean;
}

export function readPlayOpening(): PlayOpening {
    const handoff = readPlayHandoff();
    const edited = handoff || readResumeRequest() ? null : readEditedStart();
    return {
        review: handoff ?? (edited ? { sfen: edited.sfen, moves: [] } : undefined),
        restored: edited !== null,
        editing: edited?.editing === true,
    };
}

/**
 * 対局画面が知らせる開始局面のうち、編集したものだけを控える関数を作る。引き継いだだけの局面は控えない
 * （次に `/play` を開いたときに、前の引き継ぎがまた出てくる）。
 */
export function createEditedStartKeeper(restored: boolean): (start: EditedStart | null) => void {
    let edited = restored;
    return (start) => {
        edited = start !== null && (edited || start.editing);
        if (start && edited) writeEditedStart(start);
        else clearEditedStart();
    };
}
