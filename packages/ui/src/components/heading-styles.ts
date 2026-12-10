/**
 * 見出しの文字の型。Web と Desktop の全画面で、h1 と h2 はこの 2 つだけを使う。
 * 明朝が「この画面は何か」を告げ、ゴシックの太字で見出しを作らない。
 */

/**
 * ページ見出し (h1) の文字の型。対局の見出しと同じ明朝にして、画面を移っても見出しの声色を変えない。
 * 折り返すときは行の長さをそろえる (訳した言語で最後の 1 文字だけが次の行に落ちないように)。
 */
export const PAGE_TITLE_CLASS = "font-display text-2xl font-semibold text-balance text-wafuu-sumi";

/**
 * 欄の見出し (h2) の文字の型。ページ見出しと同じ明朝で一段小さくし、ゴシックの太字が h1 より強く見えないようにする。
 * 明朝は線が細く太さをこれ以上上げられないので、大きさで、説明文やボタンより先に目に入るようにする。
 * 文字の型だけを持ち、見出しの下の余白は置き場所の側で付ける。
 */
export const SECTION_TITLE_CLASS =
    "font-display text-xl font-semibold leading-snug text-wafuu-sumi";
