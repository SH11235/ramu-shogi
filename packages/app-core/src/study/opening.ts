/**
 * 序盤の手順から戦型を決める。定義は定跡の木の末端の一覧で使う戦型と同じにしてあり、
 * 片方だけを直すと、同じ手順に別の戦型が付く。
 *
 * 局面は SFEN の盤面の欄の文字で見る（成駒は `+` の 1 字として扱い、元の駒の形に数えない）。
 */

export type StudyOpening =
    | "bishop_exchange"
    | "double_wing"
    | "side_pawn"
    | "yagura"
    | "snowroof"
    | "black_ranging"
    | "white_ranging";

/** ビットの並び。表示の順もこの順。 */
const OPENING_ORDER: readonly StudyOpening[] = [
    "bishop_exchange",
    "double_wing",
    "side_pawn",
    "yagura",
    "snowroof",
    "black_ranging",
    "white_ranging",
];

const BISHOP_EXCHANGE = 1;
const DOUBLE_WING = 1 << 1;
const SIDE_PAWN = 1 << 2;
const YAGURA = 1 << 3;
const SNOWROOF = 1 << 4;
const BLACK_RANGING = 1 << 5;
const WHITE_RANGING = 1 << 6;
/** 角交換・飛車の動き・振り飛車を見る手数。 */
const EARLY_PLIES = 30;
/** 囲い（矢倉・雁木）の形を見る手数。 */
const FORMATION_PLIES = 32;

/** 戦型を決めるのに読む手数。これより後の手は見ない。 */
export const STUDY_OPENING_PLIES = FORMATION_PLIES;

interface OpeningState {
    tags: number;
    blackRook: boolean;
    whiteRook: boolean;
    sidePawn: boolean;
    tookSidePawn: boolean;
    opened: number;
    openedBeforeExchange: boolean;
    bishopCapture: string | null;
    bishopExchange: boolean;
    rookShifted: boolean;
    rangingFile: [string | null, string | null];
}

const initialState = (): OpeningState => ({
    tags: 0,
    blackRook: false,
    whiteRook: false,
    sidePawn: false,
    tookSidePawn: false,
    opened: 0,
    openedBeforeExchange: false,
    bishopCapture: null,
    bishopExchange: false,
    rookShifted: false,
    rangingFile: [null, null],
});

const boardField = (sfen: string): string => sfen.trim().split(/\s+/)[0] ?? "";

/** 盤の 9×9 の文字。成駒の升は `+`、空き升は空白。 */
function boardGrid(sfen: string): string[][] {
    const grid = Array.from({ length: 9 }, () => Array<string>(9).fill(" "));
    boardField(sfen)
        .split("/")
        .forEach((row, rank) => {
            if (rank >= 9) return;
            let file = 0;
            for (const piece of row) {
                if (piece >= "1" && piece <= "9") {
                    file += Number(piece);
                } else if (piece === "+") {
                    if (file < 9) grid[rank][file] = "+";
                } else {
                    if (file < 9 && grid[rank][file] !== "+") grid[rank][file] = piece;
                    file += 1;
                }
            }
        });
    return grid;
}

/** 升（筋の数字・段の英字）にある駒の字と、成駒かどうか。 */
function pieceAt(sfen: string, file: string, rank: string): [string, boolean] {
    const row = boardField(sfen).split("/")[rank.charCodeAt(0) - "a".charCodeAt(0)] ?? "";
    const target = 9 - Number(file);
    let column = 0;
    let promoted = false;
    for (const piece of row) {
        if (piece >= "1" && piece <= "9") {
            column += Number(piece);
        } else if (piece === "+") {
            promoted = true;
        } else {
            if (column === target) return [piece, promoted];
            column += 1;
            promoted = false;
        }
    }
    return [" ", false];
}

function tagsOf(state: OpeningState): number {
    const ranging = state.tags & (BLACK_RANGING | WHITE_RANGING);
    if (ranging !== 0) return ranging;
    const sidePawn = state.sidePawn ? SIDE_PAWN : 0;
    if (state.rookShifted) return sidePawn;
    let tags = state.tags;
    if (state.bishopExchange) {
        tags |= BISHOP_EXCHANGE;
        tags &= ~YAGURA;
    }
    if (
        state.blackRook &&
        state.whiteRook &&
        !state.bishopExchange &&
        !state.openedBeforeExchange &&
        !state.tookSidePawn
    ) {
        tags |= DOUBLE_WING;
    }
    return tags | sidePawn;
}

function playBoardMove(
    state: OpeningState,
    [fromFile, fromRank, toFile, toRank]: [string, string, string, string],
    previous: string,
    ply: number,
    at: (file: number, rank: number) => string,
): void {
    const destination = toFile + toRank;
    const [moving, promoted] = pieceAt(previous, fromFile, fromRank);
    const [target, targetPromoted] = pieceAt(previous, toFile, toRank);
    if ((moving === "B" && target === "b") || (moving === "b" && target === "B")) {
        state.bishopCapture = destination;
    }

    if (moving === "P" && fromFile === "7" && destination === "7f" && fromRank === "g") {
        state.opened |= 1;
    } else if (moving === "p" && fromFile === "3" && destination === "3d" && fromRank === "c") {
        state.opened |= 2;
    } else if (
        moving === "R" &&
        fromFile === "2" &&
        destination === "2d" &&
        target === "p" &&
        !targetPromoted &&
        !promoted
    ) {
        state.blackRook = true;
    } else if (
        moving === "r" &&
        fromFile === "8" &&
        destination === "8f" &&
        target === "P" &&
        !targetPromoted &&
        !promoted
    ) {
        state.whiteRook = true;
    }
    state.openedBeforeExchange ||= state.opened === 3 && !(state.blackRook && state.whiteRook);

    if ((moving === "R" || moving === "r") && fromFile !== toFile) {
        const route = fromFile + fromRank + toFile + toRank;
        const sidePawn =
            !promoted &&
            !targetPromoted &&
            ((route === "2d3d" && moving === "R" && target === "p") ||
                (route === "8f7f" && moving === "r" && target === "P"));
        if (sidePawn) {
            state.tookSidePawn = true;
            const opposingRookInPlace = moving === "R" ? at(8, 6) === "r" : at(2, 4) === "R";
            state.sidePawn ||=
                ply <= 22 && state.blackRook && state.whiteRook && opposingRookInPlace;
        } else {
            state.rookShifted = true;
            if (!promoted) {
                if (
                    moving === "R" &&
                    fromFile === "2" &&
                    toFile >= "4" &&
                    toFile <= "8" &&
                    toRank === "h" &&
                    !state.blackRook
                ) {
                    state.rangingFile[0] = toFile;
                    if (state.bishopExchange && toFile === "8") state.tags |= BLACK_RANGING;
                } else if (
                    moving === "r" &&
                    fromFile === "8" &&
                    toFile >= "2" &&
                    toFile <= "6" &&
                    toRank === "b" &&
                    !state.whiteRook
                ) {
                    state.rangingFile[1] = toFile;
                    if (state.bishopExchange && toFile === "2") state.tags |= WHITE_RANGING;
                }
            }
        }
    }
}

function play(state: OpeningState, ply: number, usi: string, sfen: string, previous: string): void {
    if (ply > FORMATION_PLIES) return;
    const grid = boardGrid(sfen);
    const at = (file: number, rank: number): string => grid[rank - 1]?.[9 - file] ?? " ";
    if (
        (at(7, 7) === "S" && at(6, 7) === "G" && at(7, 8) === "G") ||
        (at(3, 3) === "s" && at(4, 3) === "g" && at(3, 2) === "g")
    ) {
        state.tags |= YAGURA;
    }
    if (
        (at(6, 6) === "P" && at(6, 7) === "S" && at(5, 8) === "G" && at(7, 8) === "G") ||
        (at(4, 4) === "p" && at(4, 3) === "s" && at(5, 2) === "g" && at(3, 2) === "g")
    ) {
        state.tags |= SNOWROOF;
    }
    if (ply > EARLY_PLIES) return;
    // パスなど升を持たない手は盤を変えないので、戦型の手掛かりにしない。
    if (!/^[1-9][a-i*][1-9][a-i]/.test(usi) && !/^[A-Z]\*[1-9][a-i]/.test(usi)) return;
    const [fromFile, fromRank, toFile, toRank] = usi;
    const capture = state.bishopCapture;
    state.bishopCapture = null;
    if (capture === toFile + toRank && fromRank !== "*") {
        state.bishopExchange = true;
    }
    if (fromRank !== "*") {
        playBoardMove(state, [fromFile, fromRank, toFile, toRank], previous, ply, at);
    }
    const blackFile = state.rangingFile[0];
    if (
        blackFile !== null &&
        [1, 2, 3, 4, 5, 6, 7, 8, 9].some((rank) => at(Number(blackFile), rank) === "R") &&
        [2, 3, 4].some((file) => at(file, 8) === "K" || at(file, 9) === "K")
    ) {
        state.tags |= BLACK_RANGING;
    }
    const whiteFile = state.rangingFile[1];
    if (
        whiteFile !== null &&
        [1, 2, 3, 4, 5, 6, 7, 8, 9].some((rank) => at(Number(whiteFile), rank) === "r") &&
        [6, 7, 8].some((file) => at(file, 1) === "k" || at(file, 2) === "k")
    ) {
        state.tags |= WHITE_RANGING;
    }
}

/**
 * 平手の初形からの手順と、各手を指した後の局面（SFEN）の並びから戦型を決める。
 * `positions[i]` は `moves[i]` を指した後の局面、`initial` は初形。戦型が決まらなければ空。
 */
export function classifyStudyOpening(
    initial: string,
    moves: readonly string[],
    positions: readonly string[],
): StudyOpening[] {
    const state = initialState();
    let previous = initial;
    const count = Math.min(moves.length, positions.length, FORMATION_PLIES);
    for (let index = 0; index < count; index++) {
        play(state, index + 1, moves[index], positions[index], previous);
        previous = positions[index];
    }
    const tags = tagsOf(state);
    return OPENING_ORDER.filter((_, bit) => (tags & (1 << bit)) !== 0);
}
