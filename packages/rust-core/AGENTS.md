# Rust Core Agent Guide

- ここは pnpm/Turbo モノレポ `shogi` の Rust ワークスペース。モノレポ全体の規則はリポジトリルートの `../../AGENTS.md` にある。
- Node と pnpm の版はリポジトリルートの `package.json`（`packageManager`・`volta`・`engines`）が決める。JS 側の作業前に `pnpm install` で依存を同期する。
- ドキュメントとコメントは日本語で書く。

## コミット前のチェック

1. `cargo fmt && cargo clippy --fix --allow-dirty --tests`
2. `cargo clippy --tests -- -D warnings` で警告が残っていないことを確かめる
3. `cargo test`

- 警告を消すために `#[allow(...)]` を足したり、未使用変数に `_` 接頭辞を付けたりしない。
- フォーマット文字列はインライン補間（`{name}`）で書く（`uninlined_format_args`）。

## コードの方針

- 必要になるまで書かない。将来用のフィールド・フラグや未使用コードを残さない。
- 仕様を変えるときはテストを先に追加する。
- コメントに `S1`・`試験A` のような一時的な実験ラベルを書かない。恒久的な仕様の意図と理由だけを書く。
