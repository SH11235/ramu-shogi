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
    corners: BoardCorners;
    squares: SquareReading[];
    needsCheck: boolean;
}
export type BoardReadResult =
    | { ok: true; reading: BoardReading }
    | { ok: false; reason: "noBoard" | "undecodable" | "tooLarge" | "unavailable" };
export interface Pixels {
    width: number;
    height: number;
    data: Uint8ClampedArray;
}
