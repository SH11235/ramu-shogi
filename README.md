# ramu-shogi

Web・デスクトップ対応の将棋アプリです。[rshogi](https://github.com/SH11235/rshogi) エンジン（NNUE評価関数搭載）を使用しています。

🌐 **Web版**: https://ramu-shogi.sh11235.com/

<p align="center">
  <img src=".github/assets/ramu-shogi-app.png" alt="ramu-shogi アプリ画面" width="800">
</p>

## 🚀 セットアップ

### 必要なツール

- **Rust**:
    ```bash
    $ rustup -V
    rustup 1.28.2 (e4f3ad6f8 2025-04-28)
    info: This is the version for the rustup toolchain manager, not the rustc compiler.
    info: The currently active `rustc` version is `rustc 1.93.0 (254b59607 2026-01-19)`
    ```
- **Node.js**: v26 LTS（package.json の volta.node）
- **pnpm**: 12.x（package.json の packageManager）
- **wasm-bindgen-cli**: WASMビルド用（WebAssembly対応の場合）

### 開発環境のセットアップ

#### Windows環境での重要な設定

Windows環境で開発する場合、改行コードの自動変換を無効にする必要があります：

```bash
git config core.autocrlf false
```

**理由**：
- 本プロジェクトでは全てのテキストファイルでLF改行を使用しています（`.gitattributes`で設定済み）
- `core.autocrlf=true`の場合、`cargo fmt`実行時に改行コードの変換により、ファイル全体が変更されたように見える問題が発生します
- 特にpre-commitフックでの自動フォーマット時に予期しない変更が発生する可能性があります

### WASMビルドの準備

WebAssemblyビルドを実行する場合は、以下の設定が必要です：

```bash
# Rustのデフォルトツールチェーンを設定
rustup default stable

# WASMターゲットを追加
rustup target add wasm32-unknown-unknown

# wasm-bindgen-cliをインストール
cargo install wasm-bindgen-cli
```

## 📦 パッケージ構成

### パッケージ一覧

```
packages/
├── rust-core/              # Rust ワークスペース
│   └── crates/
│       └── engine-wasm/    # WASM バインディング（rshogi-core を使用）
├── app-core/               # ドメイン層：局面/棋譜処理、NNUEなど（依存なし）
├── app-controller/         # アプリケーション層：エンジン制御、状態管理
├── design-system/          # テーマ/トークン/Provider
├── ui/                     # 共通 UI コンポーネント
├── engine-client/          # EngineClient インターフェース定義
├── engine-wasm/            # Web/Wasm エンジン実装（Worker 経由）
└── engine-tauri/           # Tauri IPC エンジン実装

apps/
├── web/                    # Web アプリケーション
└── desktop/                # Tauri デスクトップアプリ
```

### パッケージ依存グラフ

```mermaid
graph LR
    subgraph Apps["🎯 アプリケーション"]
        web[apps/web]
        desktop[apps/desktop]
    end
    
    subgraph UI["🎨 UI層"]
        ui[packages/ui]
        design[packages/design-system]
    end
    
    subgraph Application["⚙️ アプリケーション層"]
        controller[packages/app-controller]
    end
    
    subgraph Domain["📐 ドメイン層"]
        core[packages/app-core<br/>依存なし]
    end
    
    subgraph Infrastructure["🔧 インフラ層"]
        client[packages/engine-client<br/>インターフェース]
        wasm[packages/engine-wasm]
        tauri[packages/engine-tauri]
        rust[packages/rust-core]
    end
    
    web --> ui
    web --> design
    web --> controller
    web --> wasm
    
    desktop --> ui
    desktop --> design
    desktop --> controller
    desktop --> tauri
    
    ui --> controller
    
    controller --> core
    controller --> client
    
    wasm --> client
    wasm --> rust
    tauri --> client
    
    style core fill:#90EE90
    style client fill:#87CEEB
```


【依存関係のポイント】
✓ app-core: 依存なし（純粋なドメインロジック）
✓ app-controller: app-core と engine-client のみに依存
✓ engine-*: engine-client インターフェースを実装
✓ 循環依存なし、単方向の依存フロー

エンジンコア実装は [rshogi](https://github.com/SH11235/rshogi) リポジトリで管理されています。

対応する NNUE モデルと設定は [NNUE モデルの読み込み](docs/nnue-models.md) を参照してください。

backend と共有する型の更新・リリース前の確認は [HTTP / WebSocket 契約の確認](docs/backend-contracts.md) を参照してください。

## Web 版の本番リリース

main に入った Web の変更は staging へ自動配備されます。本番へ進めるときは、現在の本番から候補までの全変更を確認し、候補と同じ SHA の staging で動作を確認してください。

GitHub Actions の **Deploy Web → Run workflow** を使う場合はブランチを main、target を production にします。 `reviewed_sha` には確認した候補の40桁のコミット SHA、`production_base` には現在の本番 SHA、`release_request` にはこの依頼に固有の32桁の小文字16進数（ハイフンを除いた UUID v4）を入力します。本番 SHA は [本番サイトの版情報](https://ramu-shogi.sh11235.com/ramu-release.json) の `sha` で確認できます。本番版が変わったときは新しい差分を確認してください。

版情報を含まない旧版は、Actions の production 環境で最後に成功した従来の Web 配備から確認します。配信処理後の失敗などで版を特定できない場合、ワークフローは対象の deployment ID を表示します。管理者は Cloudflare の稼働中の配備とビルド成果物を突き合わせ、実際のコミットを確認した上で、リポジトリ変数 `RAMU_LEGACY_PRODUCTION_VERSION` に `<deployment ID>:<40桁の実配信SHA>` を設定して再実行できます。この指定は対象の deployment ID にだけ適用されます。新しい版情報を配信した後は値を削除できます。

## 📄 ライセンス

GPL-3.0-or-later License

エンジンコア ([rshogi](https://github.com/SH11235/rshogi)) も GPL-3.0-or-later でライセンスされています。
