# Desktop 版 (Tauri + React)

Desktop 版は Tauri のプロセス内で rshogi-core を呼び出して対局・解析を行います。「AI（評価関数）」で追加した NNUE ファイルと進行度係数は端末に保存し、選んだ評価関数で探索を始める際に読み込みます。外部 USI エンジンの登録・実行は独立しています。

Linux 配布版（AppImage・deb）には glibc 2.35 以上（Ubuntu 22.04 相当）が必要です。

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

## ツールのジョブ (rshogi の CLI ツール)

対局評価や教師データの加工などの rshogi のツールは、アプリとは別のプロセスのジョブとして動かします。ジョブごとに runner (`src-tauri/crates/tools-runner`) が付き、状態・ログ・結果を `<アプリのデータ置き場>/tools/jobs/<ジョブの id>/` に残します。

- 同梱物は、アプリの resources の `tools-bundle/` に `manifest.json` と実行ファイル (ツール・USI エンジン・runner) を置いたものです。起動時に `<アプリのデータ置き場>/tools/dist/<bundle の id>/` へ写して使います。`tools-bundle/` が無ければ、同梱のツールは 0 件です。
- 開発中 (debug ビルド) は、同梱物を作らなくてもジョブを動かせます。環境変数 `RAMU_TOOLS_RUNNER` に手元で build した runner (`cargo build -p ramu-tools-runner` の `target/debug/ramu-tools-runner`) を指定し、ツールは下の外部のツール置き場から使います。`RAMU_TOOLS_BUNDLE_DIR` で `tools-bundle/` の代わりのディレクトリを指定することもできます。
- 「動かしたまま閉じる」は、アプリが終わった後もジョブが続くと確かめた OS でだけ出します。debug ビルドでは、環境変数 `RAMU_TOOLS_KEEP_RUNNING=1` でまだ確かめていない OS でも出せます (実機での確認用。release ビルドはこの変数を見ません)。
- ツール本体は、設定の「外部のツール置き場」に指定したディレクトリからも使えます。調べるのは決まった名前の実行ファイルだけで、その場所から直接起動します。

runner と、Tauri に依らない処理 (引数の組み立て・ジョブの管理) の試験は、Tauri を build せずに走らせられます。

```sh
cd apps/desktop/src-tauri
cargo test -p ramu-tools-runner
```

### 同梱物を作る

同梱する rshogi の commit と、パッケージごとの実行ファイル・feature・profile は [`tools-bundle.toml`](tools-bundle.toml) にあります。同梱物はリポジトリの根から次のスクリプトで作ります。リリースの workflow も同じスクリプトを使います。

```sh
node scripts/build-tools-bundle.mjs --jobs 6
```

- 固定の commit を `~/.cache/ramu-shogi/tools-bundle/rshogi.git` に浅く取得し、commit・target・CPU ごとの置き場 (`builds/` の下) に毎回新しい作業木を作って、rshogi 自身の `Cargo.lock` と `rust-toolchain.toml` で build します。置き場は `--cache-dir` か環境変数 `RAMU_TOOLS_BUNDLE_CACHE` で変えられます。
- `--target` を省くと手元の target で、`target-cpu` は x86_64 が `x86-64-v3`、Apple Silicon が `apple-m1` です (`--cpu` で変えられます)。rshogi の `.cargo/config.toml` の `target-cpu=native` は使いません。
- 出来上がったものは `src-tauri/tools-bundle/` に置かれます (git には入れません)。置き場は build の最初に空にし、全部そろって manifest と合ったときだけ中身を置くので、失敗したときは同梱のツールが 0 件になります。空のままでも `tauri dev`・`tauri build` は通ります。
- 置き場には `manifest.json`、その `files` に載った実行ファイル、付属の `SOURCE.txt`・`LICENSE.txt` (manifest には載せない) だけを置きます。
- `node scripts/build-tools-bundle.mjs --smoke apps/desktop/src-tauri/tools-bundle` で、各ツールの `--describe-json`、エンジンの `usi` への応答と正常な終了、runner の起動を確かめます。

同梱する commit を替えるときは、`tools-bundle.toml` の `commit` の 1 行を書き換えます。

### 同梱するプログラムのソース

同梱するツールと USI エンジンは [rshogi](https://github.com/SH11235/rshogi) から build したもので、GNU General Public License version 3 以降で配布されています。build した commit とリポジトリの場所 (同梱の runner は Ramu Shogi のリポジトリと commit) は、インストール先の `tools-bundle/SOURCE.txt` に、ライセンスの全文は同じ場所の `LICENSE.txt` にあります。ソースはその commit の rshogi のリポジトリから取得できます。
