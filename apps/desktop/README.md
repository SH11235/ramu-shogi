# Desktop 版 (Tauri + React)

Desktop 版は Tauri のプロセス内で rshogi-core を呼び出して対局・解析を行います。「AI（評価関数）」で追加した NNUE ファイルと進行度係数は端末に保存し、選んだ評価関数で探索を始める際に読み込みます。外部 USI エンジンの登録・実行は独立しています。

## 開発とビルド

リポジトリのルートで `pnpm install` を実行します。`apps/desktop/.env.local` に `VITE_NNUE_MANIFEST_URL=https://ramu-shogi.sh11235.com/nnue/manifest.json` を設定してから、次のコマンドを使います。

```sh
pnpm --filter desktop tauri dev
pnpm --filter desktop tauri build
```

通常のビルドでは汎用 edition を使います。COCO や持ち込みモデルに対応し、配布 RAMU の構成には静的な実装を使います。

## 配布 RAMU の構成に固定する個人用ビルド

```sh
pnpm --filter desktop tauri build --features edition-layerstacks-halfka_hm_merged-1536x15x64-none -- --no-default-features
```

この Cargo feature は rshogi の USI エンジンと同じ preset を選びます。内蔵エンジンが読む NNUE は LayerStacks・HalfKA_hm merged・1536×15×64・拡張なしのモデルに限定されます。「AI（評価関数）」で配布 RAMU を選ぶと、対応する重みと進行度係数を取得できます。COCO や別構成の NNUE は汎用版で使用してください。

別の構成を使う場合は、固定している rshogi revision の `crates/rshogi-core/Cargo.toml` からモデルに合う edition を選び、`rshogi-core/` を付けて指定します。たとえば拡張なしの HalfKA_hm merged・1536×15×32 は次のコマンドで選べます。

```sh
pnpm --filter desktop tauri build --features rshogi-core/edition-layerstacks-halfka_hm_merged-1536x15x32-none -- --no-default-features
```

[NNUE モデルと進行度係数の設定](../../docs/nnue-models.md)
