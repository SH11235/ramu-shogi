# @shogi/board-reader

将棋盤が正面から写った画面写真や局面図を端末内で読み取る。画像は送信しない。手番と持ち駒は読み取らない。

```ts
import { createBoardReader, toSfen } from "@shogi/board-reader";

const reader = createBoardReader();
try {
    const result = await reader.read(file);
    if (result.ok) {
        const board = result.reading.squares.map(square => square.piece);
        console.log(toSfen(board));
    }
} finally {
    reader.dispose();
}
```

- `read(blob, { corners, signal })` は EXIF 適用後の画像を使う。GIF は最初のコマ。四隅は元画像の左上・右上・右下・左下の順に並べた `[x, y]`（px）。指定すると検出を省く。
- `squares` は画像の左上から右へ 9 升ずつ、計 81 升。駒は SFEN の文字で空升は空文字。上位 3 候補 `choices` は補正前の確率順。補正した升と確率 0.75 未満の升に `doubtful` が付く。印が 16 個を超えるか、検出した盤の端が見えないと `needsCheck` が真になる。
- 失敗時は `noBoard`（検出できない）、`undecodable`（画像の読み込みや処理の失敗）、`unavailable`（重みか Worker を取得できない）、`tooLarge`（6,400 万画素を超える。画素の展開に失敗）を返す。次の読み取り、signal の中止、破棄で進行中の呼び出しは `AbortError` になる。
- 以下の関数は駒の文字 81 個を受け取る。`toSfen` は先手が手前の盤を SFEN の盤部分にする。後手が手前なら `rotate` で 180 度回転して先後も入れ替える。`missingPieces` は成駒を元の種類に戻し、盤にない枚数を種類ごとに返す。`validateBoard` は二歩、玉の欠落・重複、行き所、総数超過を列挙する。`squares` の添字は 0 始まり。

## 重みと学習素材

`src/model.bin` は合成した升の画像で学習した自作 CNN の int8 重み。駒の画像や書体そのものは含まない。

- [sunfish-shogi / shogi-images](https://github.com/sunfish-shogi/shogi-images) と [tsugibayashi / MyShogiImages](https://github.com/tsugibayashi/MyShogiImages) の駒画像は [CC0](https://creativecommons.org/publicdomain/zero/1.0/)。
- [Ka-hu / shogi-pieces](https://github.com/Ka-hu/shogi-pieces/tree/3a7643b) の駒画像 4 組を加工して合成に使用。[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。`2-kanji_red_wood` は含まない。
- [Google Fonts](https://github.com/google/fonts/tree/main/ofl) の各作者による書体と [Noto CJK](https://github.com/notofonts/noto-cjk) の字形を使用。いずれも [SIL Open Font License](https://openfontlicense.org/)。
