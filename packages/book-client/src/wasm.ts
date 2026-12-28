import type { ExportProgress } from "./types";

/** Wasm が指せるメモリの上限。 */
export const WASM_BYTES = 4 * 2 ** 30;

/** 定跡の中身。Wasm は `target` に書き込む。 */
export interface ByteSource {
    size(): number;
    read(offset: number, target: Uint8Array): void;
}

/** 書き出す先。`bytes` は Wasm のメモリを指すので、呼ばれた中で使い終わる。 */
export interface ByteSink {
    write(bytes: Uint8Array): void;
}

export interface WasmBook {
    free(): void;
    info(): string;
    index_step(maxBytes: number): string;
    save_index(): Uint8Array | undefined;
    load_index(bytes: Uint8Array): void;
    set_added(steps: string): string;
    set_values(values: string): void;
    opening(): string;
    position(sfen: string): string;
    line(line: string, extend: number): string;
    /** 1 つの手の先をたどるだけ進める。上に並ぶ手の先が残っていれば `null`。 */
    ahead(request: string, usi: string): string;
    /** `ahead` と同じように進める。 */
    continuation(request: string, usi: string): string;
    parents(sfen: string): string;
    route(sfen: string): string;
    with_board(board: string): string;
    /** 1 局面を引くだけ進める。まだ決まらなければ `null`。 */
    check_step(): string;
    set_checked(checked: string): void;
    preview(limit: number): string;
}

/** 少しずつ進める探しもの。 */
export interface WasmSearch {
    free(): void;
    step(book: WasmBook, maxBytes: number): string;
}

/**
 * Worker が使う Wasm の口。結果は JSON の文字列。
 *
 * `pkg/` はビルドで作るもので、型の検査だけを走らせる環境には無い。生成された型とのずれは、`pkg/` が
 * あるときに `worker.ts` の型の検査で見つかる。
 */
export interface BookWasm<Book extends WasmBook = WasmBook> {
    Book: new (source: ByteSource, cacheBytes: number) => Book;
    Similar: new (book: Book, query: string, count: number, maxPlaces: number) => WasmSearch;
    Placed: new (placement: string) => WasmSearch;
    /** 書いた局面の数を返す。少し進めるたびに `pause` を待ち、投げられたら止まる。 */
    cut(
        book: Book,
        request: string,
        sink: ByteSink,
        pause: (positions: number) => Promise<void>,
    ): Promise<number>;
    estimate_export(book: Book, full: boolean): string;
    reserve(bytes: number): void;
    /** 影響する所だけでは解けなければ、書かずに `null`。 */
    export_book(
        book: Book,
        method: string,
        sink: ByteSink,
        progress: (phase: ExportProgress["phase"], done: number, total: number) => void,
    ): string;
    sort_db(bytes: Uint8Array): Uint8Array;
    write_added(book: Book, steps: string): Uint8Array;
    read_added(book: Book, bytes: Uint8Array): string;
}
