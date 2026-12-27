export const BOOK_PANELS = ["moves", "image", "place", "analyze", "added", "cut"] as const;
export type BookPanel = (typeof BOOK_PANELS)[number];

/** `/book` の URL に出すもの。手元のファイルの名前と局面、渡された棋譜は、どれも出さない。 */
export interface BookSearch {
    /** 見本は `sample`。手元のファイルは、開いたときに作る無作為な印。 */
    book?: string;
    /** 見本の戦型の名前。 */
    opening?: string;
    /** 平手の初期局面でない始まりの、SFEN と手数。見本だけ。 */
    start?: string;
    /** 通った手を `.` でつないだもの。見本だけ。戦型の手順のままなら省く。 */
    moves?: string;
    ply?: number;
    /** 渡された棋譜か局面の、端末の中だけで通じる印。 */
    given?: string;
    view?: Exclude<BookPanel, "moves" | "analyze">;
}

/** 読めないものは捨てる。検討は、リンクを開いただけでは始めない。 */
export function readBookSearch(search: Record<string, unknown>): BookSearch {
    const text = (key: string) =>
        typeof search[key] === "string" ? { [key]: search[key] } : undefined;
    const { ply, view } = search;
    const plies = typeof ply === "string" || typeof ply === "number" ? Number(ply) : Number.NaN;
    const panel = BOOK_PANELS.find((name) => name === view);
    return {
        ...text("book"),
        ...text("opening"),
        ...text("start"),
        ...text("moves"),
        ...text("given"),
        ...(Number.isInteger(plies) && plies >= 0 && { ply: plies }),
        ...(panel && panel !== "moves" && panel !== "analyze" && { view: panel }),
    };
}
