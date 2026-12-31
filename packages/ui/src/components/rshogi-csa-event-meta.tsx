import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
/**
 * イベント (大会など) のメタデータの表示。
 *
 * 大会の正式名称・主催・公式ページ・棋譜の出典は、アプリに書かず、棋譜サーバーのイベント一覧
 * (`GET /games/events` の `meta`) から受け取る。メタが登録されていないイベントと、メタに
 * 対応していない古いサーバーでは何も出さず、呼び出し側はイベントのタグだけを表示する。
 */

import type { RshogiGameEventMeta, RshogiGameEventSummary } from "@shogi/match-client";
import type { ReactElement } from "react";

/**
 * イベントのタグに対応するメタデータを探す。
 *
 * イベント一覧は `(event, source)` ごとの行なので、`source` が分かっていればその行を優先し、
 * 無ければ同じタグの行のうちメタを持つものを使う。
 */
export function findRshogiEventMeta(
    events: readonly RshogiGameEventSummary[],
    event: string | undefined,
    source?: string,
): RshogiGameEventMeta | undefined {
    if (!event) return undefined;
    let fallback: RshogiGameEventMeta | undefined;
    for (const entry of events) {
        if (entry.event !== event || !entry.meta) continue;
        if (source !== undefined && entry.source === source) return entry.meta;
        fallback ??= entry.meta;
    }
    return fallback;
}

// 温かい和紙の情報欄でも読めるよう、藍に墨を混ぜる。ホバーでは色を薄くせず下線を強める。
const LINK_CLASS =
    "text-wafuu-sumi underline underline-offset-2 hover:decoration-2 supports-[color:color-mix(in_srgb,black,white)]:text-[color:color-mix(in_srgb,hsl(var(--wafuu-ai))_80%,hsl(var(--wafuu-sumi)))]";

interface RshogiEventLinkItem {
    key: string;
    href: string;
    label: string;
}

const eventLinkItems = (meta: RshogiGameEventMeta): RshogiEventLinkItem[] => {
    const items: RshogiEventLinkItem[] = [];
    if (meta.officialUrl) {
        items.push({
            key: "official",
            href: meta.officialUrl,
            label: t("viewer.event.officialPageLink"),
        });
    }
    if (meta.kifuSourceUrl) {
        items.push({
            key: "kifu-source",
            href: meta.kifuSourceUrl,
            label: t("viewer.event.recordSourceLink"),
        });
    }
    return items;
};

function RshogiEventLink({ item }: { item: RshogiEventLinkItem }): ReactElement {
    return (
        <a
            href={item.href}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(LINK_CLASS, "shrink-0")}
        >
            {item.label}
            {/* 外部サイトを新しいタブで開くことを、見た目（矢印）と読み上げ（文）の両方で伝える */}
            <span aria-hidden="true"> ↗</span>
            <span className="sr-only">{t("viewer.event.newTabLabel")}</span>
        </a>
    );
}

/**
 * 対局情報の「イベント」の欄の中身。正式名称、主催、公式ページと棋譜の出典へのリンクを縦に並べる。
 * `terms_note` は利用者向けの文ではないので出さない。
 */
export function RshogiEventMetaDetail({ meta }: { meta: RshogiGameEventMeta }): ReactElement {
    const links = eventLinkItems(meta);
    return (
        <>
            <span>{meta.title}</span>
            {meta.organizer && (
                <span className="text-xs text-wafuu-sumi-light">
                    {t("viewer.event.organizerLabel", { organizer: meta.organizer })}
                </span>
            )}
            {links.length > 0 && (
                <span className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                    {links.map((item) => (
                        <RshogiEventLink key={item.key} item={item} />
                    ))}
                </span>
            )}
        </>
    );
}

/**
 * 絞り込んでいるイベントの主催と、公式ページ・棋譜の出典へのリンク。正式名称は絞り込みの欄と適用中の条件の印に
 * 出るので繰り返さない。
 */
export function RshogiEventLinks({ meta }: { meta: RshogiGameEventMeta }): ReactElement {
    return (
        <>
            {meta.organizer && (
                <span className="text-wafuu-sumi-light">
                    {t("viewer.event.organizerLabel", { organizer: meta.organizer })}
                </span>
            )}
            {eventLinkItems(meta).map((item) => (
                <RshogiEventLink key={item.key} item={item} />
            ))}
        </>
    );
}

/** 適用中の条件と同じ行の右に寄せて出す形。幅 1024px 未満では印だけで埋まるので出さない。 */
export function RshogiEventLinksRow({ meta }: { meta: RshogiGameEventMeta }): ReactElement | null {
    const links = eventLinkItems(meta);
    if (links.length === 0 && !meta.organizer) return null;
    return (
        <p
            data-testid="rshogi-event-links"
            className="flex min-w-max flex-1 items-center justify-end gap-3 text-xs max-lg:hidden"
        >
            {meta.organizer && (
                // 入りきらない主催は、途中で切らずに次の行へ折り返させ、高さで隠す。
                <span className="flex h-4 w-0 flex-1 flex-wrap justify-end overflow-hidden text-wafuu-sumi-light">
                    <span className="h-4 w-0" />
                    <span className="shrink-0">
                        {t("viewer.event.organizerLabel", { organizer: meta.organizer })}
                    </span>
                </span>
            )}
            {links.map((item) => (
                <RshogiEventLink key={item.key} item={item} />
            ))}
        </p>
    );
}
