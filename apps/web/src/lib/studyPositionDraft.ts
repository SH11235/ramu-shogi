/**
 * 研究ノートのために並べている局面の控え。読み直し・言語の切り替え・作ったノートからの戻りで、並べた駒を
 * 失わないようにする。同じタブの sessionStorage に置くので、タブを閉じれば消える。
 */

const KEY = "ramu-study-position";

/**
 * 並べかけの局面の SFEN。無い・壊れているときは undefined。
 * ノートにした後の局面は、履歴でその画面（`entryKey`）へ戻ったときだけ続きにし、新しく開いたときは使わない。
 */
export function readStudyPosition(entryKey: string | undefined): string | undefined {
    try {
        const parsed: unknown = JSON.parse(window.sessionStorage.getItem(KEY) ?? "null");
        if (parsed === null || typeof parsed !== "object") return undefined;
        const { sfen, createdAt } = parsed as Record<string, unknown>;
        if (typeof sfen !== "string" || sfen.trim() === "") return undefined;
        return createdAt === undefined || createdAt === entryKey ? sfen : undefined;
    } catch {
        return undefined;
    }
}

/** 並べている局面を控える。ノートにしたら、その画面の履歴のキーを `createdAt` に付ける。 */
export function keepStudyPosition(sfen: string, createdAt?: string): void {
    try {
        window.sessionStorage.setItem(KEY, JSON.stringify({ sfen, createdAt }));
    } catch {
        // 置けなければ、開き直したときに平手から並べるだけ。
    }
}

export function clearStudyPosition(): void {
    try {
        window.sessionStorage.removeItem(KEY);
    } catch {
        // ストレージが使えないなら、消すものも無い。
    }
}
