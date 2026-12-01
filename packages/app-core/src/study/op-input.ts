import type { StudyLimitName } from "./types";
/** 入力として成り立たない操作を適用しようとした。 */
export class StudyOpError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "StudyOpError";
    }
}

/** 上限（設計書 5.7）を超える操作・文書。`limit` は超えた上限の名前。 */
export class StudyLimitError extends StudyOpError {
    readonly limit: StudyLimitName;

    constructor(limit: StudyLimitName) {
        super(`研究ノートの上限を超えています: ${limit}`);
        this.name = "StudyLimitError";
        this.limit = limit;
    }
}

const USI_MOVE_PATTERN = /^(?:[1-9][a-i][1-9][a-i]\+?|[PLNSGBR]\*[1-9][a-i]|pass)$/;

/**
 * 研究ノートに入れられる指し手の書式か（合法性は見ない）。
 * 盤上の移動・成り、駒打ちと、変則ルール（パス権）のパス（小文字の `pass`）。サーバーと同じ。
 */
export function isStudyUsiMove(move: unknown): move is string {
    return typeof move === "string" && USI_MOVE_PATTERN.test(move);
}
