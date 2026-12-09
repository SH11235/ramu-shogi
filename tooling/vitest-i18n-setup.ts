import { installSourceTranslatorForTests } from "@shogi/i18n/testing";
import { beforeAll } from "vitest";

// 試験の対象のモジュールを読み込んだ後に辞書を入れる。モジュールの読み込み時 (トップレベル) に
// t() を呼ぶ誤りは、本番では辞書を読む前に例外になるので、試験でも同じく例外にして見つける。
beforeAll(() => {
    installSourceTranslatorForTests();
});
