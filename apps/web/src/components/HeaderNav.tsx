import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { Link, useLocation } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { useAuthSession } from "../hooks/useAuthSession";
import { loginSearch } from "../lib/loginReturn";
import { HEADER_TOUCH_AREA_CLASS } from "./headerTouchArea";
import { LanguageMenu } from "./LanguageMenu";

interface HeaderNavProps {
    /**
     * 未ログインのときの「ログイン」の進み先を、画面ごとに差し替える。
     * 省略時は、いま開いている画面を戻り先にしてログインの画面へ進む（ログイン後に元の画面へ
     * 戻る）。進む前に済ませたい処理がある画面が渡す。
     */
    login?: {
        /** 進み先（例: `/auth?next=...`）。 */
        href: string;
        /** 押したときの処理。渡した側が、処理を済ませてから `href` へ進む。 */
        onNavigate: () => void;
    };
}

// スマホの幅では、言語のボタンと並んでもパンくずが読めるよう、表示名を短めに切る。
// 文字は中の箱で切る (ここで切ると、広げた押せる範囲も一緒に切れる)
const LINK_CLASS = cn(
    HEADER_TOUCH_AREA_CLASS,
    "inline-flex h-8 min-w-0 max-w-24 items-center sm:max-w-32 rounded-md px-2 text-sm text-wafuu-sumi-light transition-colors hover:bg-muted/50 hover:text-wafuu-sumi",
);

const PRIMARY_LINK_CLASS =
    "inline-flex h-8 items-center whitespace-nowrap rounded-md px-2.5 text-sm transition-colors hover:bg-muted/50 hover:text-wafuu-sumi";

/**
 * 主な行き先（対局・研究ノート・観戦・AI）。メニューを開かなくても見えるようにヘッダーに並べる。
 * 幅の狭い画面では出さない（メニューから行く）。
 */
function PrimaryLinks(): ReactElement {
    const { pathname } = useLocation();
    const items = [
        { to: "/play", label: t("seo.feature.play.label"), active: pathname.startsWith("/play") },
        {
            to: "/studies",
            label: t("seo.feature.studies.label"),
            active: pathname.startsWith("/studies"),
        },
        {
            to: "/rshogi-viewer",
            label: t("seo.record.viewer.label"),
            active: pathname.startsWith("/rshogi-viewer"),
        },
        { to: "/nnue", label: t("seo.feature.nnue.label"), active: pathname === "/nnue" },
    ] as const;
    return (
        <div className="hidden items-center gap-1 md:flex">
            {items.map((item) => (
                <Link
                    key={item.to}
                    to={item.to}
                    aria-current={item.active ? "page" : undefined}
                    className={`${PRIMARY_LINK_CLASS} ${
                        item.active ? "font-semibold text-wafuu-shu" : "text-wafuu-sumi"
                    }`}
                >
                    {item.label}
                </Link>
            ))}
            <span aria-hidden className="mx-1 h-4 w-px bg-border" />
        </div>
    );
}

export function HeaderNav({ login }: HeaderNavProps = {}): ReactElement {
    const { session } = useAuthSession();
    const isAuthenticated = session?.authenticated === true;
    const authLabel = (
        <span className="truncate">
            {session?.authenticated ? session.user.displayName : t("nav.login")}
        </span>
    );

    return (
        // スマホの幅では、文字の右端を本文の右端にそろえ、その分をパンくずに回す
        <nav aria-label={t("nav.headerActions")} className="-mr-2 flex items-center gap-2 md:mr-0">
            <PrimaryLinks />
            <LanguageMenu />
            {login && !isAuthenticated ? (
                <a
                    href={login.href}
                    onClick={(event) => {
                        // 修飾キーつき（別のタブで開く、など）は、ブラウザに任せる。
                        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
                            return;
                        }
                        event.preventDefault();
                        login.onNavigate();
                    }}
                    className={LINK_CLASS}
                >
                    {authLabel}
                </a>
            ) : isAuthenticated ? (
                <Link to="/auth" data-user-name className={LINK_CLASS}>
                    {authLabel}
                </Link>
            ) : (
                <Link to="/auth" search={loginSearch} className={LINK_CLASS}>
                    {authLabel}
                </Link>
            )}
        </nav>
    );
}
