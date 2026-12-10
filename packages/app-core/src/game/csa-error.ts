/**
 * CSA 棋譜を読めなかった理由。
 *
 * app-core は表示言語を知らないので、理由はコードと引数で持ち、利用者向けの文は表示する側が
 * `issue` から組み立てる。`message` は開発者向けの診断 (日本語) で、画面には出さない。
 */

import type { PieceType, Player } from "./board";

/** CSA の指し手 1 つを、局面に照らして指せない理由。 */
export type CsaMoveIssue =
    | { code: "unreadableMove" }
    | { code: "wrongTurn"; turn: Player }
    | { code: "unreadableToSquare"; square: string }
    | { code: "unreadablePieceCode"; piece: string }
    | { code: "undroppablePiece" }
    | { code: "pieceNotInHand" }
    | { code: "dropOnOccupiedSquare" }
    | { code: "deadEndDrop" }
    | { code: "doublePawn" }
    | { code: "unreadableFromSquare"; square: string }
    | { code: "noPieceAtSource" }
    | { code: "opponentPieceAtSource" }
    | { code: "ownPieceAtTarget" }
    | { code: "capturesKing" }
    | { code: "pieceCodeMismatch" }
    | { code: "cannotPromote" }
    | { code: "unreachable" }
    | { code: "mustPromote" }
    | { code: "notApplicable" }
    | { code: "leavesKingInCheck" };

/** CSA の開始局面の記述を読めない理由。`item` はファイルに書かれていた 1 マス・1 駒分の文字列。 */
export type CsaStartPositionIssue =
    | { code: "unsupportedLine" }
    | { code: "hirateWithRows" }
    | { code: "duplicateRank" }
    | { code: "missingRanks" }
    | { code: "rankTooWide" }
    | { code: "unreadablePiece"; item: string }
    | { code: "handicapItemLength" }
    | { code: "handicapPieceNotFound"; item: string }
    | { code: "pieceItemLength" }
    | { code: "unholdablePiece"; item: string }
    | { code: "duplicateSquare"; item: string }
    | { code: "remainingPiecesBothSides" }
    | { code: "tooManyPieces"; piece: Exclude<PieceType, "K">; count: number; max: number }
    | { code: "multipleKings" };

export type CsaParseIssue =
    /** `line` は読めなかった局面の行 (局面全体の検査で見つかったときは無い)。 */
    | { code: "invalidStartPosition"; line?: string; reason: CsaStartPositionIssue }
    /** `line` は棋譜の何行目か (1 始まり。指し手 1 つだけを検証したときは無い)。 */
    | { code: "illegalMove"; move: string; line?: number; reason: CsaMoveIssue };

export class CsaParseError extends Error {
    constructor(
        readonly issue: CsaParseIssue,
        diagnostic: string,
    ) {
        super(diagnostic);
        this.name = "CsaParseError";
    }
}
