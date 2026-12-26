import { type BookClient, createBookClient } from "@shogi/book-client";

let client: BookClient | undefined;

/** 画面を移っても開いた定跡の記録を共有するように、アプリに 1 つだけ作る。 */
export function bookClient(): BookClient {
    client ??= createBookClient();
    return client;
}
