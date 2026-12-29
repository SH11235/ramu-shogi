import { createIndexedDBNnueStorage } from "@shogi/engine-wasm/storage";

// Web版のストレージも同期的に初期化可能
export const nnueStorage = createIndexedDBNnueStorage();
