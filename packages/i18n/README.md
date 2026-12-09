# @shogi/i18n

画面の文を言語ごとに持ち、表示言語で引くパッケージ。言語は `ja` (原文)・`en`・`zh-CN`・`zh-TW`。

## 文の置き場所

- `messages/<言語>/<名前空間>.json` に、キーと [ICU MessageFormat](https://formatjs.github.io/docs/core-concepts/icu-syntax) の文を書く。コードからは `<名前空間>.<キー>` で引く (`seo.siteName` など)。
- 日本語 (`messages/ja`) が原本。ほかの言語は日本語と同じキー・同じ引数・同じタグを持つ。
- `src/generated/` は `pnpm --filter @shogi/i18n gen` が作る (キーと引数の型、言語ごとの辞書)。手で直さない。
- 文中に `'` `{` `}` `<` を書くときは ICU の書き方に従う (`'` は `''` と書く)。

## コードから引く

```ts
import { t } from "@shogi/i18n";

t("seo.siteName");
t("seo.documentTitle", { label, siteName }); // 引数の過不足は型で検査する
```

- 表示言語は起動時に 1 つに決め、切り替えはページの読み直しで行う。そのため `t()` は React の外 (関数・定数の組み立て) からも呼べる。
- モジュールの読み込み時 (トップレベル) には呼ばない。辞書を読む前なので例外になる。表に文を持たせるときは ID (`SimpleMessageId`) を持たせ、描画のときに `t()` で引く。
- 引数の要る文は、ID を 1 つに決めて呼ぶ (`a | b` 型の ID に引数を渡すと型エラー)。
- 文中にリンクなどの部品を入れる文 (`<link>…</link>`) と、数・日時の書式は Translator の `rich`・`number`・`dateTime` で扱う。
- Worker など表示言語が 1 つに決まらない所は `createTranslator(locale, catalog)` で Translator を作って使う。Worker の辞書は `@shogi/i18n/seo` (`seo` の文だけ)。
- 試験は `@shogi/i18n/testing` の `installSourceTranslatorForTests()` で日本語の辞書を入れる (vitest の setupFiles)。

## 訳さないもの

- 棋譜の指し手の表記 (▲7六歩)・盤の駒の字、KIF・CSA などファイルの中身、利用者が書いた文。
- 研究ノートに保存する文など、画面の外に残る文は、表示言語と分けて扱う。

## 日本語を足す・直したとき

`pnpm check:i18n` (CI でも走る) が次を検査する。

- 生成物が最新か
- 全言語のキーが日本語と揃っているか、引数とタグが日本語と同じか、空の文や同じ ID の重なりが無いか
- 訳が古くないか: `translation-state.json` に、訳した時点の日本語のハッシュを言語・キーごとに持つ。日本語を直すとハッシュが合わなくなり、訳し直すまで落ちる

訳し直しの手順:

1. `node packages/i18n/scripts/i18n.mjs stale` で、訳が無い・古い文を出す
2. 各言語の `messages/<言語>/<名前空間>.json` に訳を書く (用語は rshogi の `docs/i18n/glossary.md` に従う)
3. `node packages/i18n/scripts/i18n.mjs mark <言語> <キー...>` で、訳した時点の日本語を記録する
4. `pnpm --filter @shogi/i18n gen` で生成物を作り直す

訳は画面の幅に収まる長さにする。英語は日本語の 2〜3 倍の文字数になりやすいので、ボタン・タブ・見出しは短い言い方を選ぶ。
