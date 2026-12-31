import {
    type CsaMoveIssue,
    CsaParseError,
    type CsaParseIssue,
    type CsaStartPositionIssue,
} from "@shogi/app-core";
import { type SimpleMessageId, t } from "@shogi/i18n";
import { PIECE_LABELS } from "./constants";

/** 引数の無い理由のコード (表の文をそのまま引ける)。 */
type IssueWithoutParams<T extends { code: string }> = T extends unknown
    ? [Exclude<keyof T, "code">] extends [never]
        ? T["code"]
        : never
    : never;

const MOVE_REASONS = {
    unreadableMove: "core.csaImport.unreadableMoveReason",
    undroppablePiece: "core.csaImport.undroppablePieceReason",
    pieceNotInHand: "core.csaImport.pieceNotInHandReason",
    dropOnOccupiedSquare: "core.csaImport.dropOnOccupiedSquareReason",
    deadEndDrop: "core.csaImport.deadEndDropReason",
    doublePawn: "core.csaImport.doublePawnReason",
    noPieceAtSource: "core.csaImport.noPieceAtSourceReason",
    opponentPieceAtSource: "core.csaImport.opponentPieceAtSourceReason",
    ownPieceAtTarget: "core.csaImport.ownPieceAtTargetReason",
    capturesKing: "core.csaImport.capturesKingReason",
    pieceCodeMismatch: "core.csaImport.pieceCodeMismatchReason",
    cannotPromote: "core.csaImport.cannotPromoteReason",
    unreachable: "core.csaImport.unreachableReason",
    mustPromote: "core.csaImport.mustPromoteReason",
    notApplicable: "core.csaImport.notApplicableReason",
    leavesKingInCheck: "core.csaImport.leavesKingInCheckReason",
} satisfies Record<IssueWithoutParams<CsaMoveIssue>, SimpleMessageId>;

const START_POSITION_REASONS = {
    unsupportedLine: "core.csaImport.unsupportedLineReason",
    hirateWithRows: "core.csaImport.hirateWithRowsReason",
    duplicateRank: "core.csaImport.duplicateRankReason",
    missingRanks: "core.csaImport.missingRanksReason",
    rankTooWide: "core.csaImport.rankTooWideReason",
    handicapItemLength: "core.csaImport.handicapItemLengthReason",
    pieceItemLength: "core.csaImport.pieceItemLengthReason",
    remainingPiecesBothSides: "core.csaImport.remainingPiecesBothSidesReason",
    multipleKings: "core.csaImport.multipleKingsReason",
} satisfies Record<IssueWithoutParams<CsaStartPositionIssue>, SimpleMessageId>;

function moveReason(reason: CsaMoveIssue): string {
    switch (reason.code) {
        case "wrongTurn":
            return t("core.csaImport.wrongTurnReason", { turn: reason.turn });
        case "unreadableToSquare":
            return t("core.csaImport.unreadableToSquareReason", { square: reason.square });
        case "unreadableFromSquare":
            return t("core.csaImport.unreadableFromSquareReason", { square: reason.square });
        case "unreadablePieceCode":
            return t("core.csaImport.unreadablePieceCodeReason", { piece: reason.piece });
        default:
            return t(MOVE_REASONS[reason.code]);
    }
}

function startPositionReason(reason: CsaStartPositionIssue): string {
    switch (reason.code) {
        case "unreadablePiece":
            return t("core.csaImport.unreadablePieceReason", { item: reason.item });
        case "handicapPieceNotFound":
            return t("core.csaImport.handicapPieceNotFoundReason", { item: reason.item });
        case "unholdablePiece":
            return t("core.csaImport.unholdablePieceReason", { item: reason.item });
        case "duplicateSquare":
            return t("core.csaImport.duplicateSquareReason", { item: reason.item });
        case "tooManyPieces":
            return t("core.csaImport.tooManyPiecesReason", {
                piece: PIECE_LABELS[reason.piece],
                count: reason.count,
                max: reason.max,
            });
        default:
            return t(START_POSITION_REASONS[reason.code]);
    }
}

function describeIssue(issue: CsaParseIssue): string {
    if (issue.code === "invalidStartPosition") {
        const reason = startPositionReason(issue.reason);
        return issue.line === undefined
            ? t("core.csaImport.startPositionError", { reason })
            : t("core.csaImport.startPositionLineError", { line: issue.line, reason });
    }
    const reason = moveReason(issue.reason);
    return issue.line === undefined
        ? t("core.csaImport.illegalMoveError", { move: issue.move, reason })
        : t("core.csaImport.illegalMoveLineError", {
              line: issue.line,
              move: issue.move,
              reason,
          });
}

/**
 * CSA 棋譜を読めなかった理由を、表示言語の文にする。`cause` に `CsaParseError` を持つ例外 (観戦の
 * 警告など、診断の文で包み直したもの) もその理由で示す。それ以外の例外は、訳した文が無いので null を返す。
 */
export function csaParseIssueText(error: unknown): string | null {
    if (error instanceof CsaParseError) return describeIssue(error.issue);
    if (error instanceof Error && error.cause instanceof CsaParseError) {
        return describeIssue(error.cause.issue);
    }
    return null;
}

/** `csaParseIssueText` に、それ以外の例外では `message` をそのまま返す扱いを足したもの。 */
export function csaParseErrorText(error: unknown): string {
    return csaParseIssueText(error) ?? (error instanceof Error ? error.message : String(error));
}
