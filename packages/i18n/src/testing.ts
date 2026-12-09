import ja from "./generated/catalog.ja.json";
import { setActiveTranslator } from "./runtime";
import { createTranslator } from "./translator";

/** 試験では日本語の辞書で文を引く (既存の試験は日本語の文を確かめている) */
export function installSourceTranslatorForTests(): void {
    setActiveTranslator(createTranslator("ja", ja));
}
