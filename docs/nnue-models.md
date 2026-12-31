# NNUE モデルの読み込み

「AI（評価関数）」画面で NNUE を追加して使います。ログインしなくても使え、追加したファイルはブラウザ（Desktop は端末）に保存されます。
特徴量・次元・拡張はモデルヘッダーから自動判定されます。

## 配布 AI

Web と Desktop の AI 選択では、共通の配布 manifest から次のモデルを選べます。

| AI | モデル | FV_SCALE | LayerStacks 設定 |
| --- | --- | --- | --- |
| COCO | HalfKP 256x2-32-32 | 14 | 不要 |
| RAMU | LayerStacks 1536-15-64（2026年11月版） | 14 | progresskpabsq16、8バケット、配布された進行度係数 |

COCO は軽さを重視し、スマートフォンや気軽な対局におすすめです。
RAMU は棋力を重視し、実戦や検討におすすめです。処理性能とメモリに余裕のある環境でお使いください。

COCO は MIT License です。RAMU は ramu-shogi での利用に限って配布しており、再配布はできません
（[配布 AI「RAMU」の利用条件](./nnue-model-terms.md)）。

プリセットの `usageLabel` と `description` を AI 選択画面の案内に使います。
アーキテクチャ名と層の次元は `format.architecture` と `format.l1Dimension` / `l2Dimension` / `l3Dimension` に保持し、
「AI（評価関数）」画面にも表示します。ダウンロード後のモデルメタデータにも `format` を保存します。

RAMU のダウンロードでは進行度係数も取得し、モデルとともにサイズ・SHA-256 を検証して保存します。
既存の `ramu` プリセットを更新すると RAMU に切り替わります。

配布一覧の正本は `apps/web/nnue/manifest.json` です。
モデルと係数は R2 の `shogi-nnue` バケットに置き、最後にこの manifest を `manifest.json` として反映します。
モデルを変更する場合はキャッシュとの混同を避けるためファイル名と URL を変更してください。
モデル・係数・振り分け方式を変えるときは、manifest の `updatedAt` を前の版より後の日時にしてください。
端末に残った古い版は、`updatedAt`（無い版は `releasedAt`）で古いと分かるものだけを消します。
`releasedAt` が同じなら、`updatedAt` の無い版を古いとみなします。
NNUE 本体のバイナリは Git へ追加しません。

プリセットの `iconUrl` に画像の URL を指定すると、その AI を選んだ側のアイコンに使われます。
COCO はココの写真、RAMU と画像未設定の AI は従来のラム画像を使います。
画像も `/nnue/files/` で配信でき、変更する場合は新しいファイル名を使ってください。

Web の WASM、Desktop の core と CSA クライアントは同じ rshogi Git revision を参照します。
更新時は `packages/rust-core/crates/engine-wasm/Cargo.toml` と
`apps/desktop/src-tauri/Cargo.toml` の3つの依存、および両 `Cargo.lock` を揃えてください。

Web と Desktop の既定 build は、任意の寸法を読む汎用の実装 (`edition-universal`) に加えて、
配布の RAMU の構成 (LayerStacks 1536-15-64、HalfKA_hm、拡張なし) の静的な実装を含みます。
この構成のモデルは静的な実装で読み、それ以外は汎用の実装で読みます。
配布の RAMU の寸法を変えるときは、両 `Cargo.toml` の `layerstacks-<寸法>` も揃えて変えてください。
この feature 名は表示と同じ数え方で、出力に足す近道を含めずに書きます (表示の 1536-15-64 は `layerstacks-1536x15x64`)。

Desktop では、内蔵エンジンを配布 RAMU の構成に固定した個人用ビルドも選べます。手順は [Desktop 版のビルド](../apps/desktop/README.md) を参照してください。

## LayerStacks の設定

LayerStacks 系のモデルは、モデル作者が指定する FV_SCALE と振り分け方式（バケット方式）を
インポート時に設定してください。登録済みモデルの設定も後から変更できます。
ヘッダーの形式や格納バケット数だけでは、学習時の振り分け方式は判別できません。

- **KingRank9 / k3k3**: 両玉の段を3区分ずつに分けた9バケット。
  rshogi の KingRank9 と YaneuraOu の k3k3 は同じ方式です。進行度係数は不要です。
- **f32 進行度（rshogi / tatara の progresskpabs）**: rshogi / tatara の `progresskpabs`
  （f32 の係数と閾値で振り分ける方式）で学習したモデル向けです。
  学習時の進行度バケット数（1〜16、モデルの格納数以下）と、
  学習時に使った進行度係数ファイルを指定します。バケット数1だけは係数不要です。
  旧形式の格納9バケットを `floor(p × 8)` で学習したモデルでは8を指定します。
- **Q16 進行度（rshogi / tatara の progresskpabsq16、YaneuraOu / BulletOu の progressN）**:
  rshogi / tatara の `progresskpabsq16` で学習したモデルと、単独 progress2 / progress4 /
  progress8 / progress16 のモデル向けです。学習時の進行度バケット数と、
  学習時に使った進行度係数ファイル（YaneuraOu / BulletOu では同じ checkpoint の `progress.bin`）を
  指定します。このアプリで指定できるバケット数は 2・4・8・16 です。

rshogi / tatara のモデルでも、`progresskpabs` と `progresskpabsq16` は別の方式です。
f32 版で Q16 のモデルを読むと（逆も同じ）境界付近の局面で振り分けがずれ、評価値が学習時と変わります。
モデルの配布元が指定する方式名に合わせて選択してください。

進行度係数ファイルは 1,003,104 bytes（81 × 1548 個の little-endian f64）です。
サイズと値を検証したうえでモデルとともに端末内に保存され、再起動後も同じ設定が使われます。
HalfKP / HalfKA 系では LayerStacks の設定は不要です。
ロード済みモデルの設定を変更した場合、Web はページを再読み込みしてください。
Desktop では、次にそのモデルで対局・解析を始めると新しい設定が反映されます。

## YaneuraOu SFNN

通常の 8bit `SFNNWithoutPsqt`（version `0x7AF32F16`）を直接インポートできます。
モデル設定は k3k3 なら **KingRank9**、単独 progressN なら **Q16 進行度** を選択し、
通常の SFNN では **FV_SCALE=28** を指定します。

対応する特徴量は HalfKP、HalfKA1、HalfKA2、HalfKA_hm1、HalfKA_hm2 です。
対応ヘッダーは HalfKA_hm2 の `SFNN-1536` / `SFNN-1536-V2`、または形状が明記された
`SFNN_<feature>_<FT>_<H1>_<H2>_K3K3` / `..._PROGRESS<N>`（H1=8n−1、shortcut あり）です。
BulletOu の baseline 1536/15/32 モデルも読み込めます。
BulletOu の短いヘッダーは方式名を保存しないため、配布元の architecture 名から
k3k3 か単独 progressN かを確認してください。

未対応: NN16（16bit 重み）、YO形式の PSQT、common+shard、shortcut なし、hand 系、
k3k3×progressN 等の複合 routing。形状を省略した非 baseline の BulletOu export も拒否されます。
ヘッダーや内容に不整合があるファイルはロード時にエラーになります。

## tatara の Threat / PSQT

LayerStacks の標準 Threat（profile 0）と PSQT を読み込めます。
通常のモデルと同じ方式・係数設定でインポートしてください。
symdedup 等の非0 ThreatProfile は未対応です。

### BOOTH RAMU DR7 5 種セット（Web）

| モデル | 構成 | 追加時の設定 |
| --- | --- | --- |
| RAMU mini DR7 | LayerStacks 1536-15-64 | FV_SCALE 14、Q16 進行度、8、同梱 progress.bin |
| RAMU DR7 | LayerStacks 2304-15-64 | 同上 |
| RAMU big DR7 | LayerStacks 3072-15-64 | 同上 |
| RAMU DR7+Threat | DenseConcat 1536-16-64、Threat 512 | nn.bin を選択するだけ |
| RAMU mini DR7+Threat | DenseConcat 768-16-64、Threat 256 | nn.bin を選択するだけ |

Threat の2種は見出しからそれぞれ専用 Wasm を選び、FV_SCALE と振り分け方式も見出しから設定します。
専用 Wasm はそのモデルを使用するときだけ取得します。Desktop の内蔵エンジンは DenseConcat 非対応です。
