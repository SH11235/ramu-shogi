import type { ExportProgress } from "./types";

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
    set_added(steps: string): void;
    set_values(values: string): void;
    opening(): string;
    position(sfen: string): string;
    line(line: string, extend: number): string;
    ahead(request: string, usi: string): string;
    parents(sfen: string): string;
    with_board(board: string): string;
    propagated(): string;
    preview(limit: number): string;
}

export interface WasmSimilar {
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
    Similar: new (book: Book, query: string, count: number, maxPlaces: number) => WasmSimilar;
    cut(book: Book, request: string, maxPositions: number, sink?: ByteSink): string;
    estimate_export(book: Book, draw: number): string;
    reserve(bytes: number): void;
    export_book(
        book: Book,
        method: string,
        draw: number,
        sink: ByteSink,
        progress: (phase: ExportProgress["phase"], done: number, total: number) => void,
    ): string;
    sort_db(bytes: Uint8Array): Uint8Array;
    write_added(steps: string): Uint8Array;
    read_added(bytes: Uint8Array): string;
}
