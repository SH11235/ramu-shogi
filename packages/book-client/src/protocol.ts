import type { BookFailure } from "./errors";
import type {
    AddedStep,
    AheadMove,
    AheadRequest,
    BookLine,
    BookPosition,
    BookProgress,
    CutRequest,
    CutSize,
    ExportEstimate,
    ExportProgress,
    ExportResult,
    LineResult,
    ParentPosition,
    PositionSfen,
    SimilarPosition,
    SimilarQuery,
} from "./types";

export interface BookInfo {
    format: "db" | "ybb";
    bytes: number;
    positions: number | null;
    moves: number | null;
    indexed: boolean;
}

/** 足した手の値を伝え直した結果。`values` は Wasm が返したまま、重ねるときに渡す。 */
export interface PreviewResult {
    status: "ready" | "skipped";
    changedPositions: number | null;
    values: string;
    /** 渡した手の順。 */
    connected: boolean[];
}

export type ExportCost = Pick<ExportEstimate, "method" | "positions" | "memoryBytes"> & {
    bytes: number;
};

export type ExportSummary = Omit<ExportResult, "file" | "stamp">;

interface Operation<Input, Output, Item = never, Progress = BookProgress> {
    input: Input;
    output: Output;
    /** できた順に届くもの。 */
    item: Item;
    progress: Progress;
}

/** Worker が受ける要求。 */
export interface Operations {
    open: Operation<{ file: File; index: Uint8Array | null; cacheBytes: number }, null>;
    /** 中身が同じ別のファイル (端末に写したもの) へ、読む先を替える。 */
    replaceFile: Operation<{ file: File }, null>;
    loadIndex: Operation<{ index: Uint8Array }, null>;
    /** 足した手の全部を置き換える。重ねてあった値は外れる。 */
    added: Operation<{ steps: AddedStep[] }, null>;
    values: Operation<{ values: string }, null>;

    info: Operation<null, BookInfo>;
    opening: Operation<null, BookLine>;
    position: Operation<{ sfen: PositionSfen }, BookPosition>;
    line: Operation<{ line: BookLine; extend: number }, LineResult>;
    ahead: Operation<AheadRequest, null, AheadMove>;
    parents: Operation<{ sfen: PositionSfen }, ParentPosition[]>;
    withBoard: Operation<{ board: string }, PositionSfen[]>;
    similar: Operation<
        { query: SimilarQuery; count: number; maxPlaces: number },
        null,
        SimilarPosition
    >;
    preview: Operation<{ limit: number }, PreviewResult>;
    /** 索引を一歩だけ作る。`built` は、できあがったときだけ。 */
    buildIndex: Operation<
        null,
        BookProgress & { built: { info: BookInfo; index: Uint8Array | null } | null }
    >;
    propagated: Operation<null, { propagated: boolean }>;

    cut: Operation<
        { request: CutRequest; maxPositions: number; name: string | null },
        { size: CutSize; file: File | null }
    >;
    estimate: Operation<null, ExportCost>;
    export: Operation<
        { steps: AddedStep[]; path: string },
        ExportSummary & { file: File },
        never,
        ExportProgress
    >;

    /** `from` の中身を、`path` (無ければメモリ) へ写す。文字列なら URL から取る。 */
    copy: Operation<{ from: File | string; path: string | null; name: string }, File>;
    sort: Operation<{ file: File }, File>;
    writeAdded: Operation<{ steps: AddedStep[] }, Uint8Array<ArrayBuffer>>;
    readAdded: Operation<{ bytes: Uint8Array }, AddedStep[]>;
}

export type Kind = keyof Operations;
export type Input<K extends Kind> = Operations[K]["input"];
export type Output<K extends Kind> = Operations[K]["output"];
export type Item<K extends Kind> = Operations[K]["item"];
export type Progress<K extends Kind> = Operations[K]["progress"];

export type Request = { [K in Kind]: { id: number; kind: K; input: Input<K> } }[Kind];
export type Message = Request | { id: number; kind: "cancel" };

export type Reply = { id: number } & (
    | { type: "item"; item: unknown }
    | { type: "progress"; progress: unknown }
    | { type: "done"; output: unknown }
    | { type: "error"; failure: BookFailure }
);
