import type { PositionState, Square } from "@shogi/app-core";
import type { CutMove } from "../view";

/** 棋譜の駒の名前。成駒は `+` を付けた 1 字。 */
const KIF_PIECES: Readonly<Record<string, string>> = {
    玉: "K",
    王: "K",
    飛: "R",
    龍: "+R",
    竜: "+R",
    角: "B",
    馬: "+B",
    金: "G",
    銀: "S",
    成銀: "+S",
    全: "+S",
    桂: "N",
    成桂: "+N",
    圭: "+N",
    香: "L",
    成香: "+L",
    杏: "+L",
    歩: "P",
    と: "+P",
};
const CSA_PIECES: Readonly<Record<string, string>> = {
    OU: "K",
    HI: "R",
    RY: "+R",
    KA: "B",
    UM: "+B",
    KI: "G",
    GI: "S",
    NG: "+S",
    KE: "N",
    NK: "+N",
    KY: "L",
    NY: "+L",
    FU: "P",
    TO: "+P",
};
const KANJI_RANKS = "一二三四五六七八九";
const KIF =
    /^(?:([1-9])([1-9一二三四五六七八九])|同)\s*(成[銀桂香]|[玉王飛龍竜角馬金銀全桂圭香杏歩と])[左直右]?[引寄上行]?(不成|成|打)?(?:\(([1-9])([1-9])\))?/;

const squareOf = (file: string, rank: string) =>
    `${file}${"abcdefghi"[(KANJI_RANKS.indexOf(rank) + 1 || Number(rank)) - 1]}` as Square;

/** 動かした駒があり、名前を書ける手だけにする。 */
const moved = ({ board }: PositionState, from: Square, to: Square, promotes: boolean) =>
    board[from] ? `${from}${to}${promotes ? "+" : ""}` : null;
const cutMove = (usi: string | null, written: string): CutMove =>
    usi ? { usi } : { usi, written };

function kifUsi(position: PositionState, text: string, last?: string): string | null {
    const written = KIF.exec(text);
    const to = written?.[1] ? squareOf(written[1], written[2]) : (last?.slice(2, 4) as Square);
    if (!written || !to) return null;
    const [, , , name, suffix, file, rank] = written;
    if (file) return moved(position, squareOf(file, rank), to, suffix === "成");
    const piece = KIF_PIECES[name];
    const inHand = position.hands[position.turn][piece as keyof PositionState["hands"]["sente"]];
    if (suffix === "打" || inHand) return `${piece}*${to}`;
    const owned = (Object.entries(position.board) as [Square, PositionState["board"][Square]][])
        .filter(
            ([, at]) =>
                at?.owner === position.turn && `${at.promoted ? "+" : ""}${at.type}` === piece,
        )
        .map(([square]) => square);
    return owned.length === 1 ? moved(position, owned[0], to, suffix === "成") : null;
}

/** `position` で指せなかった、KIF・KI2 の手。`last` は、`同` が指す直前の手。 */
export const cutKifMove = (position: PositionState, text: string, last?: string) =>
    cutMove(kifUsi(position, text, last), text);

function csaUsi(position: PositionState, line: string): string | null {
    const written = /^[+-](\d)(\d)([1-9])([1-9])([A-Z]{2})/.exec(line);
    const piece = written && CSA_PIECES[written[5]];
    if (!written || !piece) return null;
    const to = squareOf(written[3], written[4]);
    if (written[1] === "0") return `${piece.at(-1)}*${to}`;
    const from = squareOf(written[1], written[2]);
    const promotes = piece.startsWith("+") && !position.board[from]?.promoted;
    return moved(position, from, to, promotes);
}

/** 1 手だけの CSA の字数。 */
const CSA_LENGTH = 7;

/** `position` で指せなかった、CSA の手。 */
export const cutCsaMove = (position: PositionState, line: string) =>
    cutMove(csaUsi(position, line), line.slice(0, CSA_LENGTH));
