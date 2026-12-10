import {
    createTranslator,
    isLocale,
    LOCALE_NAMES,
    LOCALES,
    type Locale,
    loadCatalog,
    SOURCE_LOCALE,
    setActiveTranslator,
    type Translator,
} from "@shogi/i18n";
import { installSourceTranslatorForTests } from "@shogi/i18n/testing";
import type { Decorator, Preview } from "@storybook/react-vite";
import "./storybook.css";

// 部品は表示言語の辞書から文を引くので、辞書を読み終える前の描画も日本語の辞書で描く
installSourceTranslatorForTests();

// アプリは言語をページの読み直しで切り替えるが、Storybook はツールバーで描き直すので、
// 全言語の辞書を先に読んでおき、描く直前に表示言語の辞書へ差し替える
const translators = new Map<Locale, Translator>();

const withLocale: Decorator = (Story, context) => {
    const requested = context.globals.locale;
    const locale = isLocale(requested) ? requested : SOURCE_LOCALE;
    const translator = translators.get(locale);
    if (translator) setActiveTranslator(translator);
    document.documentElement.lang = locale;
    // 部品が描画の外 (状態の初期値など) で引いた文も入れ替わるよう、言語ごとに作り直す
    return <Story key={locale} />;
};

// staging では Storybook がアプリと同じオリジン（`/storybook/`）で動くので、story が書く設定
// （「読む」、など）がアプリの localStorage に入ると、開いているアプリの動作が変わる。story からの
// 読み書きは別の名前の下に分ける。
// sessionStorage は分けない（Storage.prototype は両方で共有なので、localStorage のときだけ付ける）。
const STORY_KEY_PREFIX = "storybook:";
const storyLocalStorage = window.localStorage;
const storyKey = (storage: Storage, key: string): string =>
    storage === storyLocalStorage ? STORY_KEY_PREFIX + key : key;
const { getItem, setItem, removeItem } = Storage.prototype;
Storage.prototype.getItem = function (this: Storage, key: string) {
    return getItem.call(this, storyKey(this, key));
};
Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
    setItem.call(this, storyKey(this, key), value);
};
Storage.prototype.removeItem = function (this: Storage, key: string) {
    removeItem.call(this, storyKey(this, key));
};

const preview: Preview = {
    beforeAll: async () => {
        await Promise.all(
            LOCALES.map(async (locale) => {
                translators.set(locale, createTranslator(locale, await loadCatalog(locale)));
            }),
        );
    },
    decorators: [withLocale],
    globalTypes: {
        locale: {
            description: "表示言語",
            toolbar: {
                title: "言語",
                icon: "globe",
                items: LOCALES.map((locale) => ({ value: locale, title: LOCALE_NAMES[locale] })),
                dynamicTitle: true,
            },
        },
    },
    parameters: {
        layout: "fullscreen",
        viewport: {
            options: {
                phone: {
                    name: "スマートフォン（375×812）",
                    styles: { width: "375px", height: "812px" },
                },
                desktop: { name: "PC（1280×800）", styles: { width: "1280px", height: "800px" } },
            },
        },
    },
    initialGlobals: {
        viewport: { value: "desktop", isRotated: false },
        locale: SOURCE_LOCALE,
    },
};

export default preview;
