import { cn } from "@shogi/design-system";
import { activeTranslator, t } from "@shogi/i18n";
import { Link } from "@tanstack/react-router";
import type { ReactElement, ReactNode } from "react";
import { useEffect } from "react";
import { formatDocumentTitle } from "../seo/route-meta";
import { NavDrawer } from "./NavDrawer";
import { SettingsSyncNotice, useSettingsSyncError } from "./SettingsSyncNotice";

export interface BreadcrumbItem {
    label: string;
    to?: string;
    search?: Record<string, string | number>;
    /** 現在地を押したときの操作（研究ノートの表題を変える、など）。`hint` は押すと何が起きるか。 */
    action?: { onClick: () => void; hint: string };
    /** 幅 1024px 未満では出さない。長い現在地を見出しに任せ、直上の階層だけを切らずに出すときに使う。 */
    hideOnMobile?: boolean;
    /**
     * 幅 1024px 未満で、右に利用者の名前か主な行き先が並ぶ間と、帯の幅が足りないときは出さない。見出しを出さない
     * 画面で、現在地を切らずに出すために使う。文字の少ないサイトの名前は、渡さなくても、利用者の名前が並ぶ間と
     * 帯がさらに狭いときに出さない（どちらもメニューから行ける）。
     */
    yieldsWhenNarrow?: boolean;
}

const yieldClass = (item: BreadcrumbItem | undefined): string | undefined => {
    if (item?.yieldsWhenNarrow)
        return "max-lg:group-has-[[data-user-name]]/header:hidden md:max-lg:hidden @max-[26rem]/header:hidden";
    if (item?.to === "/")
        return "max-lg:group-has-[[data-user-name]]/header:hidden md:@max-[47rem]/header:hidden @max-[21rem]/header:hidden";
    return undefined;
};

interface PageHeaderProps {
    items: BreadcrumbItem[];
    right?: ReactNode;
    /**
     * 出さない（画面の中にメニューの入口を置き直し、見出しの高さを中身に回す画面が、その配置にした
     * ときだけ渡す。画面側の切り替えと同じ判定で渡し、メニューの入口が無くなる幅を作らない）。
     */
    hidden?: boolean;
}

/**
 * タブの名前を「現在地 | ラム将棋」にする（タブの一覧や履歴で、どの画面か見分けられるように）。
 * 外したら元に戻す（見出しを持たない画面へ移ったとき、前の画面の名前が残らないように）。
 */
function useDocumentTitle(current: string | undefined): void {
    useEffect(() => {
        if (!current) return;
        const previous = document.title;
        document.title = formatDocumentTitle(current, activeTranslator());
        return () => {
            document.title = previous;
        };
    }, [current]);
}

export function PageHeader({ items, right, hidden = false }: PageHeaderProps): ReactElement {
    useDocumentTitle(items.at(-1)?.label);
    const hasSyncError = useSettingsSyncError() !== null;
    // 幅 1024px 未満では、右の行き先やログインと並んで 3 段以上が全部「ラ…」のように切れるので、
    // 最後の 2 段（現在地を見出しに任せるときと、同期エラーの印が幅を取るときは 1 段）だけを出す
    // （それより上へはメニューから行ける）。
    const mobileIndices = items
        .map((item, i) => (item.hideOnMobile ? -1 : i))
        .filter((i) => i >= 0)
        .slice(hasSyncError || items.some((item) => item.hideOnMobile) ? -1 : -2);
    return (
        // 横向きの iPhone では本文（#root）が左右のノッチを避けているので、帯の背景だけは画面の端まで伸ばす。
        <header
            className={cn(
                "-ml-[env(safe-area-inset-left)] -mr-[env(safe-area-inset-right)] border-b border-border bg-wafuu-washi-warm pr-[calc(1rem+env(safe-area-inset-right))] pl-[calc(1rem+env(safe-area-inset-left))]",
                hidden && "hidden",
            )}
        >
            <div className="group/header @container/header flex h-10 items-center justify-between gap-2 text-sm">
                <div className="flex min-w-0 items-center gap-2">
                    <NavDrawer />
                    <nav
                        aria-label={t("nav.breadcrumb")}
                        className="flex min-w-0 items-center gap-1"
                    >
                        {items.map((item, i) => {
                            const hiddenOnMobile = !mobileIndices.includes(i);
                            const firstOnMobile = i === mobileIndices[0];
                            const isLast = i === items.length - 1;
                            // 幅が足りなければ「…」で切れるので、画面の名前になる段は全文を title に持つ。
                            const fullText =
                                isLast || mobileIndices.length === 1 ? item.label : undefined;
                            return (
                                <span
                                    // 表示名は重なりうる（表題が上の階層と同じ名前のノートなど）ので、リンク先を鍵にする。
                                    key={item.to ?? (isLast ? "current" : item.label)}
                                    className={cn(
                                        "items-center gap-1",
                                        hiddenOnMobile ? "hidden lg:flex" : "flex",
                                        !isLast && yieldClass(item),
                                        // 文字を大きくしたスマホの幅では、上の階層が 1 文字も読めなくなる。
                                        i !== mobileIndices.at(-1) && "@max-[17rem]/header:hidden",
                                        // 幅が足りないときは現在地から切り詰め、上の階層は、現在地が区切りを含めて
                                        // 4 文字分まで縮んでから縮める（名前の長い利用者がログインしているときなど）。
                                        // 縮み方は flex-shrink の比で決まるので、現在地の比をずっと大きくしておく
                                        // （上の階層を 0 にすると、現在地が縮みきったあと誰も縮まず、右の欄に重なる）。
                                        isLast
                                            ? "min-w-[4em] shrink-[10000] @max-[17rem]/header:min-w-0"
                                            : "min-w-0",
                                    )}
                                >
                                    {i > 0 && (
                                        <span
                                            className={cn(
                                                "mx-0.5 shrink-0 select-none text-border",
                                                firstOnMobile && "hidden lg:inline",
                                                yieldClass(items[i - 1]),
                                                "@max-[17rem]/header:hidden",
                                            )}
                                        >
                                            ›
                                        </span>
                                    )}
                                    {item.to ? (
                                        <Link
                                            to={item.to}
                                            search={item.search}
                                            title={fullText}
                                            // 行の高さをヘッダーの高さに合わせ、帯のどこを押しても届くようにする。
                                            // 焦点の印は帯いっぱいだと他の部品の印と大きさがそろわないので、文字を包む箱に描く。
                                            className="group flex h-10 min-w-0 items-center px-1 text-wafuu-sumi-light transition-colors hover:text-wafuu-sumi focus-visible:outline-none"
                                        >
                                            <span className="min-w-0 truncate rounded-md px-1 py-1.5 group-focus-visible:focus-ring">
                                                {item.label}
                                            </span>
                                        </Link>
                                    ) : item.action ? (
                                        <button
                                            type="button"
                                            title={item.action.hint}
                                            aria-label={`${item.label}（${item.action.hint}）`}
                                            onClick={item.action.onClick}
                                            className="group flex h-10 min-w-0 items-center px-1 font-medium text-wafuu-sumi transition-colors hover:text-wafuu-shu focus-visible:outline-none"
                                        >
                                            <span className="min-w-0 truncate rounded-md px-1 py-1.5 group-focus-visible:focus-ring">
                                                {item.label}
                                            </span>
                                        </button>
                                    ) : (
                                        <span
                                            title={fullText}
                                            className="truncate font-medium text-wafuu-sumi"
                                        >
                                            {item.label}
                                        </span>
                                    )}
                                </span>
                            );
                        })}
                    </nav>
                    <SettingsSyncNotice />
                </div>
                {right}
            </div>
        </header>
    );
}
