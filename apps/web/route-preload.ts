/// <reference lib="dom" />
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin, Rolldown } from "vite";

const ROUTER_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "src/router.tsx");
const LOCALE_CATALOG = /\/generated\/catalog\.([\w-]+)\.json$/;

interface PageRoute {
    /** ルーターの経路 (`/online/$roomId`) */
    path: string;
    /** 画面のモジュール (`/src/pages/online/RoomPage`)。拡張子は付かない。転送するだけの経路には無い */
    module?: string;
}

/** `router.tsx` から、経路と、遅らせて読み込む画面のモジュールを読む */
export function readPageRoutes(routerSource: string): PageRoute[] {
    return routerSource
        .split(/\bcreateRoute\(/)
        .slice(1)
        .flatMap((block) => {
            const routePath = /\bpath: "([^"]+)"/.exec(block)?.[1];
            const module = /lazyRouteComponent\(\s*\(\) =>\s*import\("\.([^"]+)"\)/.exec(
                block,
            )?.[1];
            return routePath ? [{ path: routePath, module: module && `/src${module}` }] : [];
        });
}

/**
 * 経路と読み込むファイルの表。固定の区切りが多い経路を先に置く (`/studies/new` を
 * `/studies/$studyId` より先に照らす)
 */
export function routePreloads(
    routes: readonly PageRoute[],
    filesOf: (module: string) => string[],
): [pattern: string, files: string[]][] {
    const wildcards = (route: PageRoute) => route.path.split("$").length;
    return [...routes]
        .sort((a, b) => wildcards(a) - wildcards(b))
        .map((route) => [
            `^${route.path.replace(/\/$/, "").replace(/\$\w+/g, "[^/]+")}/?$`,
            route.module ? filesOf(route.module) : [],
        ]);
}

/**
 * 開いた URL の辞書を起動用の JS と並べて取りに行き、続けて画面のファイルを取る。取るだけで実行はしない。
 * 文字列にして index.html へ埋め込むので、外の変数を使わない
 */
export function preloadCurrentRoute(
    base: string,
    files: readonly string[],
    routes: readonly (readonly [pattern: string, files: readonly number[]])[],
    catalogs: Readonly<Record<string, number>>,
): void {
    const [, prefix, rest] = /^\/([^/]*)(.*)$/.exec(location.pathname) ?? [];
    const locale = Object.keys(catalogs).find(
        (key) => key !== "ja" && key.toLowerCase() === prefix?.toLowerCase(),
    );
    const pathname = locale ? rest : location.pathname;
    const route = routes.find(([pattern]) => new RegExp(pattern, "i").test(pathname));
    const preload = (file: string): HTMLLinkElement => {
        const link = document.createElement("link");
        link.rel = file.endsWith(".css") ? "preload" : "modulepreload";
        if (file.endsWith(".css")) link.as = "style";
        link.crossOrigin = "";
        link.href = base + file;
        document.head.append(link);
        return link;
    };
    // 画面のファイルまで同時に取ると起動用の JS と回線を分け合い、起動の後に始まる API の問い合わせが遅れる
    preload(files[catalogs[locale ?? "ja"]]).addEventListener("load", () => {
        for (const index of route?.[1] ?? []) preload(files[index]);
    });
}

/** 画面の JS は最初の JS を実行してから取りに行くので、遅い回線では往復の待ちが重なる。それを縮める */
export function routePreloadPlugin(): Plugin {
    let base = "/";
    return {
        name: "route-preload",
        apply: "build",
        configResolved(config) {
            base = config.base;
        },
        transformIndexHtml: {
            order: "post",
            handler(_html, { bundle }) {
                if (!bundle) return;
                const chunks = Object.values(bundle).filter(
                    (output): output is Rolldown.OutputChunk => output.type === "chunk",
                );
                const collect = (fileName: string, found = new Set<string>()): Set<string> => {
                    const chunk = bundle[fileName];
                    if (chunk?.type !== "chunk" || found.has(fileName)) return found;
                    found.add(fileName);
                    for (const css of chunk.viteMetadata?.importedCss ?? []) found.add(css);
                    for (const imported of chunk.imports) collect(imported, found);
                    return found;
                };
                const entry = chunks.find((chunk) => chunk.isEntry);
                if (!entry) this.error("起動時に読む JS が見つからない");
                const initial = collect(entry.fileName);
                const lazyFiles = (matches: (id: string) => boolean, label: string): string[] => {
                    const chunk = chunks.find(({ moduleIds }) => moduleIds.some(matches));
                    if (!chunk) this.error(`${label} のファイルが見つからない`);
                    return [...collect(chunk.fileName)].filter((file) => !initial.has(file));
                };
                const catalogs = Object.fromEntries(
                    chunks.flatMap(({ moduleIds, fileName }) =>
                        moduleIds.flatMap((id) => {
                            const locale = LOCALE_CATALOG.exec(id)?.[1];
                            return locale ? [[locale, fileName]] : [];
                        }),
                    ),
                );
                const routes = routePreloads(
                    readPageRoutes(readFileSync(ROUTER_FILE, "utf-8")),
                    (module) =>
                        lazyFiles((id) => id.replace(/\.tsx?$/, "").endsWith(module), module),
                );
                // 同じファイルを多くの画面が使うので、表には番号だけを書く
                const files = [
                    ...new Set([...Object.values(catalogs), ...routes.flatMap(([, list]) => list)]),
                ];
                const numberOf = (file: string) => files.indexOf(file);
                const args = [
                    base,
                    files,
                    routes.map(([pattern, list]) => [pattern, list.map(numberOf)]),
                    Object.fromEntries(
                        Object.entries(catalogs).map(([locale, file]) => [locale, numberOf(file)]),
                    ),
                ].map((value) => JSON.stringify(value));
                return [
                    {
                        tag: "script",
                        children: `(${preloadCurrentRoute.toString()})(${args.join(",")})`,
                        // スタイルシートの後ろに置き、読み終えてから実行させる。先に取りに行くと回線を分け合い、
                        // 最初の描画 (読み込み中の表示) が遅れる
                        injectTo: "head",
                    },
                ];
            },
        },
    };
}
