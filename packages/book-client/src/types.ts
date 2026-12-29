/** 手番。 */
export type Side = "sente" | "gote";

/** 手数を含まない SFEN (盤・手番・持ち駒)。 */
export type PositionSfen = string;

/** SFEN の駒の字。大文字が先手、`+` は成り。 */
export type PieceCode = string;

/** USI の升 (`7f`)。 */
export type SquareCode = string;

/** 開始局面と、そこからの USI の手。 */
export interface BookLine {
    start: PositionSfen;
    /** 開始局面の手数。 */
    startPly: number;
    moves: string[];
}

/** 定跡の 1 手。 */
export interface BookMove {
    usi: string;
    /** 評価値。プラスが先手良し。ファイルに値が書かれていない手と、足したばかりで値が決まらない途中の手は null。 */
    value: number | null;
    /** 1 位との差。手番側から見て 0 以上。値が無ければ null。 */
    loss: number | null;
    depth: number;
    /** 元の定跡の手、足した手、足した分で値や深さを替えた手。 */
    origin: "book" | "added" | "revised";
    /** 足した手で値が替わった、元の定跡の手の、元の値。 */
    before?: number;
}

/** 1 局面。足した手を重ね、評価値を伝え直した後の値を持つ。 */
export interface BookPosition {
    sfen: PositionSfen;
    turn: Side;
    /** 定跡 (足した分を含む) に載っているか。 */
    known: boolean;
    /** 1 位から順。値の無い手は最後で、ファイルの順。 */
    moves: BookMove[];
}

export interface LinePosition extends BookPosition {
    ply: number;
    /** この局面へ進んだ手。開始局面は null。 */
    move: string | null;
}

export interface LineResult {
    /** 開始局面から順。延ばした先も含む。 */
    positions: LinePosition[];
    /** 指せない手があった手数。そこより先は読んでいない。 */
    brokenAt: number | null;
    /** 延ばした先が止まった理由。延ばさなければ null。 */
    end: "stop" | "limit" | "repetition" | null;
}

/** 候補手の先。1 位の手だけをたどる。 */
export interface AheadMove {
    usi: string;
    /**
     * この手の後、定跡の中で続く手の数。`ahead` では、`end` が `limit` なら、その先にもまだ続く。
     * 0 なら、行き先が定跡に無いか、載っていても使える手が無い。
     */
    count: number;
    /** 行き先は定跡に載っているが、そこで使える手が無い。`count` は 0 になる。 */
    empty?: true;
    /** 先の手の全部。`count` 手ある。 */
    replies: string[];
    end: "stop" | "limit" | "repetition";
    /** 無ければ合流しない。`count` と `replies` は、合流した後も数える。 */
    merge?: AheadMerge;
}

/** 候補手の先が、上に並ぶ手かその先と、盤・持ち駒・手番まで同じ局面になる所。 */
export interface AheadMerge {
    /** 上に並ぶ手。いくつもと合流するなら、いちばん上の手。 */
    usi: string;
    /** 同じ局面になる手数。 */
    ply: number;
    /** そこまでに続く手の数。`replies` をここまでで切ると、合流する手で終わる。0 なら、候補手を指した局面で合流する。 */
    count: number;
}

export interface AheadRequest {
    /** 調べる局面までの手順。その途中の局面へ戻る手は、千日手になる。 */
    line: BookLine;
    /** いま見えている行の手。この順に返る。合流を見つけるために、定跡で上に並ぶ手の先も読む。 */
    moves: string[];
    /** 数えるのと、合流を探すのを止める手数。省くと 60。 */
    limit?: number;
}

export interface ContinuationRequest extends Pick<AheadRequest, "line"> {
    move: string;
}

export interface ParentPosition {
    position: BookPosition;
    /** 調べた局面へ進む手。 */
    move: string;
}

/** 探した局面と見つかった局面の違い。 */
export type Difference =
    | { kind: "moved"; from: SquareCode; to: SquareCode; piece: PieceCode; foundPiece: PieceCode }
    | { kind: "missing"; square: SquareCode; piece: PieceCode }
    | { kind: "added"; square: SquareCode; piece: PieceCode }
    /** 同じ升の駒が替わった。 */
    | { kind: "replaced"; square: SquareCode; piece: PieceCode; foundPiece: PieceCode }
    | { kind: "pawnsTraded"; squares: [SquareCode, SquareCode]; traded: boolean }
    | { kind: "hand"; side: Side; piece: PieceCode; count: number; foundCount: number }
    | { kind: "turn"; found: Side };

export interface SimilarPosition {
    /** 見つかった局面。探した盤と同じ向き。 */
    sfen: PositionSfen;
    turn: Side;
    /** 違い。大きいものから順。 */
    differences: Difference[];
    /** 違いを言葉にしたときの数。同じ駒の動きと、同じ升の駒の替わりは 1 つ、持ち駒は駒の種類ごとに 1 つ。 */
    changes: number;
    /** 違う升の数と、持ち駒の違いの数の合計。 */
    places: number;
    /** 印を付ける升。動いた駒の元と先の両方。 */
    squares: SquareCode[];
    /** 見つかった局面の 1 位の手。どの手にも値が無ければ `value` は null。 */
    best: { usi: string; value: number | null } | null;
}

/** 定跡の始まりから、ある局面までの手順。 */
export interface BookRoute {
    line: BookLine;
    /** `line` の終わりが、調べた局面の先後を入れ替えたものか。 */
    mirrored: boolean;
}

/** 盤に置いた駒から見つかった局面。`sfen`・`squares`・`best` は `line` の向きで、`differences` だけは置いた盤の向き。 */
export type PlacedPosition = SimilarPosition & BookRoute;

export interface PlacedResult {
    /** 置いた駒を全部含む局面の数。0 なら、`positions` は一部だけが違う局面。 */
    matched: number;
    /** 平手の初期局面に近い順。`matched` が 0 なら、違いの少ない順。 */
    positions: PlacedPosition[];
}

export type SimilarQuery =
    | { sfen: PositionSfen }
    /** 手番・持ち駒が分からない盤。SFEN の盤の部分だけ。玉が 1 枚ずつでなくてもよい。 */
    | { board: string };

export interface SimilarOptions {
    /** 出す件数。省くと 3。 */
    count?: number;
    /** これより多く違う局面は出さない。省くと 8。 */
    maxPlaces?: number;
    signal?: AbortSignal;
    onProgress?: (progress: BookProgress) => void;
}

/** 進み具合。`total` が 0 なら全体の量が分からない。 */
export interface BookProgress {
    done: number;
    total: number;
}

export type BookErrorCode =
    /** 定跡ファイルとして読めない。 */
    | "notBook"
    /** ファイルが途中で切れている。 */
    | "truncated"
    /** 局面の並びが崩れていて引けない。 */
    | "unsorted"
    /** ファイルを読む許可が無い。 */
    | "permission"
    /** ファイルが動かされた・書き換えられた・消えた。 */
    | "gone"
    /** 見本の定跡を取得できなかった。 */
    | "network"
    /** メモリが足りない。 */
    | "tooLittleMemory"
    /** 端末の空きが足りない。 */
    | "tooLittleStorage"
    /** このブラウザは端末の中にファイルを作れない。 */
    | "noOpfs"
    /** 双方が王手をかけ続ける循環があり、値を決められない。 */
    | "mutualCheck"
    /** 評価値を伝え直すと、書き出す形式の範囲を超える。 */
    | "outOfRange"
    /** 数える上限を超えた。 */
    | "tooLarge"
    /** 別のタブがこの定跡に手を足している。 */
    | "readOnly"
    /** 足した手を端末に保存できなかった。 */
    | "notSaved"
    /** 同じ定跡の別の版を後から開いたので、この版はブラウザに残せない。やり直しても変わらない。 */
    | "replaced"
    /** 渡した局面や手が正しくない。 */
    | "badRequest"
    /** Worker か Wasm が止まった。 */
    | "crashed";

/** 開く元。 */
export type BookSource =
    | { kind: "file"; file: File; handle?: FileSystemFileHandle }
    /** `file` は選び直したもの。前に開いたときのハンドルは、もう使わない。 */
    | { kind: "recent"; id: string; file?: File; handle?: FileSystemFileHandle }
    | { kind: "sample"; url: string };

/** 見ていた所。 */
export interface SeenPlace {
    line: BookLine;
    ply: number;
    /** 手順を URL に書かない所 (渡された棋譜など) の、端末の中だけで使う無作為な印。 */
    id?: string;
    /** 同じ画面に戻すためのもの。中身は、画面の側だけが知っている。 */
    view?: unknown;
    /** 見ていた時刻。書き込むときに付く。前の版の記録には無い。 */
    seenAt?: number;
}

/** 前に開いた定跡。端末の中だけに置く。 */
export interface RecentBook {
    /** 端末の中だけで使う無作為な印。見本は `sample`。 */
    id: string;
    name: string;
    bytes: number;
    positions: number | null;
    openedAt: number;
    /** 最後に見ていた手順と手数。 */
    last: SeenPlace | null;
    /** `last` より前に見ていた、印のある所。新しい順。 */
    earlier: SeenPlace[];
    /** 端末に写したファイルがあるか。 */
    stored: boolean;
    /** 足した手の数。 */
    addedMoves: number;
    /** `recent` で開けるか。`choose` ならファイルを選び直してもらう。 */
    access: "ready" | "ask" | "choose";
    /** 書き出しの途中か、できたファイルの行き先が決まる前に閉じた。 */
    unfinishedExport: boolean;
    /** 足した手と、端末に写したファイルと、見ていた所の印。消してよいと確かめたものから、変わっていないかを見る。 */
    stamp: string;
}

/** 足す手。 */
export interface AddedStep {
    /** 手を足す局面。 */
    sfen: PositionSfen;
    ply: number;
    usi: string;
    /** 評価値。プラスが先手良し。一緒に足す途中の手は null で、行き先から決まる。 */
    value: number | null;
    depth: number;
}

/** 一度に足した手のまとまり。取り消すのもまとまりごと。 */
export interface AddedGroup {
    id: string;
    addedAt: number;
    /** 定跡に重ねる順。大きいものが後。取り消して戻しても変わらない。 */
    order: number;
    /** 手数の順。最後が選んだ手で、その前は一緒に足した途中の手。 */
    steps: AddedStep[];
    /** 選んだ手の局面までの手順。ファイルから読み込んだものは null。 */
    line: BookLine | null;
    /** `steps` と同じ並び。後から足した同じ手に替えられず、今も使われているか。 */
    used: boolean[];
    /** `steps` と同じ並び。利用者のファイルに保存したものに入っているか。 */
    inFile: boolean[];
    /** 使われている手がどれも、利用者のファイルに保存したものに入っているか。 */
    filed: boolean;
    /**
     * `steps` と同じ並び。まだ調べていないか、調べられなかったときは null。
     * ほかの手が変わって調べ直している間 (`values` が `pending`) は、前のものを残す。
     */
    status: AddedStatus[] | null;
}

export interface AddedStatus {
    /** 手を足した局面が、元の定跡からつながるか。 */
    connected: boolean;
    /**
     * 書き出したときに使われる評価値。行き先が定跡にある手は、そこから決まる値になる。
     * 値の無い手と、伝え直しが `skipped` で行き先が定跡にある手は null。
     */
    value: number | null;
    /** 手を足した局面が、元の定跡に載っているか。 */
    known: boolean;
    /** 元の定跡にある同じ手の評価値。無い手なら null。 */
    before: { value: number | null } | null;
}

export interface AdditionsState {
    groups: AddedGroup[];
    /** 使われている手の数。途中の手を含む。 */
    moves: number;
    /**
     * 評価値の伝え直し。`skipped` のとき、値は足した時点のまま。`pending` の間は、替わった手のほかは、前に伝え直した
     * 値のまま。
     */
    values: "same" | "pending" | "ready" | "skipped";
    /** 伝え直すと値が変わる局面の数。`ready` でなければ null。 */
    changedPositions: number | null;
    /** 端末に保存できているか。 */
    saved: boolean;
    /** 利用者のファイルに入れていない手のうち、いちばん古いものを足した時刻。無ければ null。 */
    unfiledSince: number | null;
    /**
     * いま離れると失う変更があるか。端末の記録にもファイルにも無い手があるか、取り消した手が端末の記録に残っていて、
     * 開き直すと戻る。
     */
    unkept: boolean;
}

export interface Additions {
    add(steps: AddedStep[], line: BookLine | null): Promise<AddedGroup>;
    /** まとめて取り消し、取り消したまとまりを返す。 */
    remove(ids: readonly string[]): Promise<AddedGroup[]>;
    /** 取り消したまとまりを戻す。 */
    restore(groups: AddedGroup[]): Promise<void>;
    clear(): Promise<AddedGroup[]>;
    /** 値の伝え直しが終わるまで待つ。待つ間に手が替われば、替わった後の分も待つ。 */
    settle(): Promise<void>;
    /** 足した手だけの `.db`。 */
    toFile(): Promise<File>;
    /** `toFile` で作ったものを、利用者のファイルに保存し終えた。 */
    keptFile(file: File): Promise<void>;
    /** 足した手の `.db` を読み込んで足す。読み込んだ手の数を返す。 */
    importFile(file: File): Promise<number>;
    /**
     * 別の定跡の足した手を写す。`after` を渡すと、その書き出しより後に足した分だけ。
     * 端末に保存できなければ、写さずに `notSaved`。
     */
    inherit(fromBookId: string, after?: ExportStamp): Promise<number>;
}

export interface CutConditions {
    /** 先手・後手の手を、1 位との差がいくつまで先へ広げるか。null なら全部。0 なら最善だけ。広げない手も値つきで残る。足した手とそこまでの手順は、手数の上限の中なら、これに合わなくても広げる。 */
    margins: { sente: number | null; gote: number | null };
    /** いまの局面からの手数の上限。null なら最後まで。 */
    maxPlies: number | null;
}

export interface CutRequest extends CutConditions {
    /** 見ている手順と、起点の手数。起点より前の道は全部の手と、起点より先は、手数の上限までの `line` の手が、必ず入る。 */
    line: BookLine;
    ply: number;
}

export interface CutResult {
    file: File;
    /** 起点が、足した手を含む定跡に無ければ 0。そのとき `file` は空で、定跡として開けない。 */
    positions: number;
}

export interface CutOptions {
    signal?: AbortSignal;
    /** 起点からたどって見つけた局面の数。全体の数は、終わるまで分からない。 */
    onProgress?: (positions: number) => void;
}

/** 書き出しを始めた時点の印。 */
export type ExportStamp = string;

export interface ExportEstimate {
    /** 影響する所だけを解くか、全体を解くか。 */
    method: "partial" | "full";
    positions: number;
    memoryBytes: number;
    /** 書き出しの途中に要る端末の空き。 */
    storageBytes: number;
    /** 測った速さから見込んだ秒数。 */
    seconds: number;
    /** このブラウザで書き出せないと分かっている理由。`tooLarge` は Wasm の扱えるメモリを超える。 */
    blocked: "noOpfs" | "tooLarge" | "tooLittleStorage" | null;
}

/** 書き出しに要る量。 */
export type ExportNeeds = Pick<ExportEstimate, "method" | "memoryBytes" | "storageBytes">;

export interface ExportProgress extends BookProgress {
    phase: "read" | "link" | "solve" | "save";
    method: ExportEstimate["method"];
}

export interface ExportResult {
    file: File;
    stamp: ExportStamp;
    method: "partial" | "full";
    positions: number;
    moves: number;
    /** 1 位の値が変わった局面。 */
    changedValues: number;
    /** 1 位の手が替わった局面。 */
    changedMoves: number;
    /** 値が書かれていないので、0 として計算した手の数。 */
    unscored: number;
    seconds: number;
}

export interface ExportJob {
    readonly result: Promise<ExportResult>;
    onProgress(listener: (progress: ExportProgress) => void): () => void;
    /** 止めて、書きかけを消す。元の定跡と足した手は変わらない。 */
    cancel(): void;
}

export interface BookState {
    /** 局面数。`.db` は索引ができるまで null。 */
    positions: number | null;
    /** 索引を作っている間だけ。 */
    indexing: BookProgress | null;
    /** 評価値が伝播済みか。調べ終わるまで null。 */
    propagated: boolean | null;
    /** 抜き取った中に、値が無いので書き出すときに 0 として計算する手があるか。調べ終わるまで null。 */
    unscored: boolean | null;
    /** 手を足せるか。別のタブが先に開いていれば false。 */
    writable: boolean;
    /** 参照が替わったら、引いてあった局面や手順は引き直す。 */
    additions: AdditionsState;
    /** 開いた後に読めなくなった理由。 */
    failure: BookErrorCode | null;
}

/** 開いた定跡。局面はどれも手数を含まない SFEN で渡す。 */
export interface OpenBook {
    readonly id: string;
    readonly name: string;
    readonly format: "db" | "ybb";
    readonly bytes: number;
    /** 次も選び直さずに開けるか。 */
    readonly reopenable: boolean;
    getState(): BookState;
    subscribe(listener: () => void): () => void;

    /**
     * 開いた直後に出す手順。平手の初期局面が無ければ、最初の局面から親をさかのぼった局面から始まり、
     * 先のある手が 1 つだけの間はその手をたどって、分かれる局面で終わる。
     */
    opening(): Promise<BookLine>;
    position(sfen: PositionSfen, signal?: AbortSignal): Promise<BookPosition>;
    /** 手順の各局面。`extend` を渡すと、最後の局面から 1 位の手でその手数まで延ばす。 */
    line(line: BookLine, options?: { extend?: number; signal?: AbortSignal }): Promise<LineResult>;
    /** 候補手の先を 1 手ずつ調べ、できた順に渡す。 */
    ahead(
        request: AheadRequest,
        onMove: (move: AheadMove) => void,
        signal?: AbortSignal,
    ): Promise<void>;
    /** 候補手 1 つの、最善の続きの全部。`ahead` で `limit` になった手は、その先も終わりまで数える。 */
    continuation(request: ContinuationRequest, signal?: AbortSignal): Promise<AheadMove>;
    parents(sfen: PositionSfen, signal?: AbortSignal): Promise<ParentPosition[]>;
    /** 似た局面を近い順に探し、決まった順に渡す。渡したものは後から変わらない。 */
    similar(
        query: SimilarQuery,
        onFound: (position: SimilarPosition) => void,
        options?: SimilarOptions,
    ): Promise<void>;
    /** 盤に置いた駒を含む局面。置いていない升と、手番と持ち駒は問わない。`board` は SFEN の盤の部分。 */
    placed(
        board: string,
        options?: { signal?: AbortSignal; onProgress?: (progress: BookProgress) => void },
    ): Promise<PlacedResult>;
    /** 定跡の始まりからの手順。定跡の中をさかのぼれなければ、さかのぼれた所から。 */
    route(sfen: PositionSfen, signal?: AbortSignal): Promise<BookRoute>;
    /** 盤の駒がそのまま同じ局面。手番と持ち駒は問わない。`board` は SFEN の盤の部分。 */
    withBoard(board: string, signal?: AbortSignal): Promise<PositionSfen[]>;

    readonly additions: Additions;

    /** 数えるのと書くのを 1 度に行う。大きすぎれば `tooLarge`。 */
    cut(request: CutRequest, options?: CutOptions): Promise<CutResult>;

    /** 見るだけのタブでは、ほかのタブで足した手を先に読み直す。変わっていれば `getState` も替わる。 */
    estimateExport(signal?: AbortSignal): Promise<ExportEstimate>;
    /** 始めた時点の足した手で書き出す。 */
    startExport(): ExportJob;

    /** 最後に見ていた所を端末に残す。 */
    remember(place: SeenPlace): void;
    /**
     * ファイルを端末の中へ写し、次から選び直さずに開けるようにする。定跡を閉じても、`signal` で止めるまで続ける。
     * 同じ定跡の別の版を後から開いていれば `replaced`。
     */
    store(onProgress?: (progress: BookProgress) => void, signal?: AbortSignal): Promise<void>;
    /** 画面に出しているか。出していない間は、手を足す権利をほかのタブに譲る。 */
    setShown(shown: boolean): void;
    close(): void;
}

export interface BookClient {
    open(
        source: BookSource,
        options?: { signal?: AbortSignal; onProgress?: (progress: BookProgress) => void },
    ): Promise<OpenBook>;
    recent(): Promise<RecentBook[]>;
    /**
     * 一覧から消す。端末に写したファイルと足した手も消える。
     * `seen` は、消すと決めたときに見えていた記録。中身が変わっていれば、消さずに今の記録を返す。
     */
    forget(id: string, seen: Pick<RecentBook, "stamp">): Promise<RecentBook | null>;
    /** 見ていた所だけを消す。`last` を消すと、次に新しい所が `last` になる。定跡と足した手は残る。 */
    forgetPlaces(id: string, places: readonly SeenPlace[]): Promise<void>;
    /** 端末に写したファイルだけを消す。`seen` のときと違うファイルなら、消さずに今の記録を返す。 */
    removeStored(id: string, seen: Pick<RecentBook, "stamp">): Promise<RecentBook | null>;
    /** 端末に写したファイルの中身。 */
    storedFile(id: string): Promise<File>;
    /** `unfinishedExport` を利用者に知らせ終えたので、次からは立てない。 */
    dismissUnfinishedExport(id: string): Promise<void>;
    /**
     * 書き出したファイルを、利用者のファイルに保存し終えた。これか `keep` か `discardExport` で行き先が決まるまで、
     * 書き出しは終わっていないものとする。この後も、続けて `keep` できる。
     */
    settleExport(result: ExportResult): void;
    /** 書き出したファイルをブラウザに残し、`recent` で開ける定跡にする。 */
    keep(result: ExportResult, name: string): Promise<RecentBook>;
    /** 書き出したファイルのうち、端末に残さなかったものを消す。 */
    discardExport(result: ExportResult): void;
}
