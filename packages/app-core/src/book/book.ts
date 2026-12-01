import {
    BOARD_FILES,
    BOARD_RANKS,
    type PieceType,
    type PositionState,
    type Square,
} from "../game/board";

const HAND_ORDER: PieceType[] = ["R", "B", "G", "S", "N", "L", "P"];

export function positionToBookKey(position: PositionState): string {
    const rows = BOARD_RANKS.map((rank) => {
        let row = "";
        let empty = 0;
        for (const file of BOARD_FILES) {
            const piece = position.board[`${file}${rank}` as Square];
            if (!piece) {
                empty++;
                continue;
            }
            if (empty) {
                row += empty;
                empty = 0;
            }
            row +=
                (piece.promoted ? "+" : "") +
                (piece.owner === "sente" ? piece.type : piece.type.toLowerCase());
        }
        return row + (empty || "");
    });
    let hands = "";
    for (const owner of ["sente", "gote"] as const) {
        for (const type of HAND_ORDER) {
            const count = position.hands[owner][type] ?? 0;
            if (count > 0)
                hands +=
                    (count > 1 ? String(count) : "") +
                    (owner === "sente" ? type : type.toLowerCase());
        }
    }
    return `${rows.join("/")} ${position.turn === "sente" ? "b" : "w"} ${hands || "-"}`;
}

export function normalizeBookKey(sfen: string): string {
    const fields = sfen
        .trim()
        .replace(/^sfen\s+/, "")
        .split(/\s+/);
    if (
        fields.length < 3 ||
        fields.length > 4 ||
        (fields[3] !== undefined && !/^\d+$/.test(fields[3])) ||
        (fields[1] !== "b" && fields[1] !== "w")
    )
        throw new Error("局面の形式が正しくありません");
    const rows = fields[0].split("/");
    if (rows.length !== 9) throw new Error("盤面は 9 段必要です");
    for (const row of rows) {
        if (/[1-9]{2}/.test(row)) throw new Error("盤面の空きマスの数字が連続しています");
        let width = 0;
        for (let i = 0; i < row.length; i++) {
            const ch = row[i];
            if (ch >= "1" && ch <= "9") width += Number(ch);
            else {
                const promoted = ch === "+";
                const piece = promoted ? row[++i] : ch;
                if (!piece || !(promoted ? "RBSNLPrbsnlp" : "KRBGSNLPkrbgsnlp").includes(piece))
                    throw new Error("盤面の駒が不正です");
                width++;
            }
            if (width > 9) throw new Error("盤面の幅が不正です");
        }
        if (width !== 9) throw new Error("盤面の幅が不正です");
    }
    let hands = "";
    if (fields[2] !== "-") {
        if (!/^(?:(?:[1-9]\d*)?[RBGSNLPrbgsnlp])+$/.test(fields[2]))
            throw new Error("持ち駒の形式が不正です");
        const counts: Record<string, number> = {};
        for (const match of fields[2].matchAll(/(\d*)([RBGSNLPrbgsnlp])/g)) {
            const piece = match[2];
            const count = (counts[piece] ?? 0) + (match[1] ? Number(match[1]) : 1);
            if (!Number.isSafeInteger(count)) throw new Error("持ち駒の枚数が不正です");
            counts[piece] = count;
        }
        for (const piece of "RBGSNLPrbgsnlp") {
            const count = counts[piece];
            if (count) hands += (count > 1 ? String(count) : "") + piece;
        }
    }
    return `${fields[0]} ${fields[1]} ${hands || "-"}`;
}
