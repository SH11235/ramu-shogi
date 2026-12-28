export type PieceCode = string;
export interface SquareReading {
    piece: PieceCode;
    doubtful: boolean;
    choices: PieceCode[];
}
type Point = readonly [x: number, y: number];
export type BoardCorners = readonly [
    topLeft: Point,
    topRight: Point,
    bottomRight: Point,
    bottomLeft: Point,
];
export interface BoardReading {
    review?: "available" | "completed" | "failed";
    corners: BoardCorners;
    squares: SquareReading[];
    needsCheck: boolean;
    /** 盤中央に案内や演出が重なっている可能性。 */
    obstructed?: boolean;
}
export type BoardReadResult =
    | { ok: true; reading: BoardReading }
    | { ok: false; reason: "noBoard" | "undecodable" | "tooLarge" | "unavailable" };
export interface Pixels {
    width: number;
    height: number;
    data: Uint8ClampedArray;
}
