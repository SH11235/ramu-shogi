import { cn } from "@shogi/design-system";
import { getLocale, LOCALE_NAMES, t } from "@shogi/i18n";
// メニューはどの画面でも最初に読む。公開入口を小さなシート部品に限定し、対局画面の部品は先読みしない。
import {
    ChevronDownIcon,
    CloseIcon,
    GlobeIcon,
    ModelFolderIcon,
    NavAccountIcon,
    NavOnlineIcon,
    NavPlayIcon,
    NavRecordsIcon,
    NavStudyIcon,
    NavTsumeIcon,
    NavViewerIcon,
} from "@shogi/ui/presentation/shell-icons";
import { Popover, PopoverContent, PopoverTrigger } from "@shogi/ui/primitives/popover";
import {
    Sheet,
    SheetClose,
    SheetContent,
    SheetTitle,
    SheetTrigger,
} from "@shogi/ui/primitives/sheet";
import { Link, useLocation } from "@tanstack/react-router";
import type { ComponentType, ReactElement } from "react";
import { useState } from "react";
import { useAuthSession } from "../hooks/useAuthSession";
import { loginSearch } from "../lib/loginReturn";
import { HEADER_TOUCH_AREA_CLASS } from "./headerTouchArea";
import { LanguageList, languageLabel } from "./LanguageMenu";
import { SettingsSyncNotice, useSettingsSyncError } from "./SettingsSyncNotice";

type NavTo =
    | "/play"
    | "/online"
    | "/studies"
    | "/games"
    | "/rshogi-viewer"
    | "/tsume"
    | "/nnue"
    | "/auth";

interface NavItem {
    to: NavTo;
    label: string;
    active: boolean;
    icon?: ComponentType<{ className?: string }>;
}

interface NavSection {
    label: string;
    items: NavItem[];
}

const activeClass = "border-wafuu-shu bg-wafuu-shu/10 text-wafuu-shu";
const inactiveClass = "border-transparent text-wafuu-sumi hover:bg-muted/50 hover:text-wafuu-sumi";

function buildNavSections(pathname: string): NavSection[] {
    const isPlayers =
        pathname === "/rshogi-viewer/players" || pathname.startsWith("/rshogi-viewer/players/");

    return [
        {
            label: t("nav.section.play"),
            items: [
                {
                    to: "/play",
                    icon: NavPlayIcon,
                    label: t("seo.feature.play.label"),
                    active: pathname.startsWith("/play"),
                },
                {
                    to: "/online",
                    icon: NavOnlineIcon,
                    label: t("seo.feature.online.label"),
                    active: pathname.startsWith("/online"),
                },
                {
                    to: "/tsume",
                    icon: NavTsumeIcon,
                    label: t("seo.tsume.label"),
                    active: pathname === "/tsume",
                },
            ],
        },
        {
            label: t("nav.section.records"),
            items: [
                // 棋譜を AI で解析して残す。未ログインでも使える（ブラウザ内に保存）。
                {
                    to: "/studies",
                    icon: NavStudyIcon,
                    label: t("seo.feature.studies.label"),
                    active: pathname.startsWith("/studies"),
                },
                {
                    to: "/games",
                    icon: NavRecordsIcon,
                    label: t("seo.record.games.label"),
                    active: pathname.startsWith("/games"),
                },
                // 進行中の対局と終局済みの棋譜は同じ一覧に出る。単局の観戦ページ
                // (`/rshogi-viewer/live/$gameId`) もこの項目の配下として扱う。
                {
                    to: "/rshogi-viewer",
                    icon: NavViewerIcon,
                    label: t("seo.record.viewer.label"),
                    active:
                        (pathname === "/rshogi-viewer" || pathname.startsWith("/rshogi-viewer/")) &&
                        !isPlayers,
                },
                // レーティング (`/rshogi-viewer/players`) は運営者向けのページなので、メニューには
                // 出さない。URL を直接開けば見られる。
            ],
        },
        {
            label: t("nav.section.ai"),
            items: [
                // 配布 AI のダウンロードと、評価関数の追加。未ログインでも使える（ブラウザ内に保存）。
                {
                    to: "/nnue",
                    icon: ModelFolderIcon,
                    label: t("seo.feature.nnue.label"),
                    active: pathname === "/nnue",
                },
            ],
        },
    ];
}

// 高さ 640px 以下では行を 36px・節の間を 8px に詰める。一番低い 553px の画面でも、見出しの下の 9 つの行き先が
// 送らずに入る高さで決めている。
const drawerLinkClass = (active: boolean): string =>
    cn(
        "flex min-h-10 items-center gap-3 rounded-md border px-3 py-2 text-sm font-medium transition-colors [@media(max-height:640px)]:min-h-9 [@media(max-height:640px)]:py-1.5",
        active ? activeClass : inactiveClass,
    );

function DrawerLink({ item, onNavigate }: { item: NavItem; onNavigate: () => void }): ReactElement {
    return (
        <Link
            to={item.to}
            aria-current={item.active ? "page" : undefined}
            onClick={onNavigate}
            className={drawerLinkClass(item.active)}
        >
            {item.icon && <item.icon className="h-[18px] w-[18px]" />}
            {item.label}
        </Link>
    );
}

// ログイン中の欄 (頭文字の丸・名前) と同じ形にし、ログインの前後で下端の形を変えない。
const accountRowClass =
    "flex min-h-12 items-center gap-3 rounded-md border px-3 py-2 text-sm transition-colors [@media(max-height:640px)]:min-h-10 [@media(max-height:640px)]:py-0.5 landscape-phone:min-w-0 landscape-phone:flex-1";
const loginButtonClass = cn(accountRowClass, "font-medium", inactiveClass);

function DrawerLoginLabel(): ReactElement {
    return (
        <>
            <span
                aria-hidden
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border text-wafuu-sumi-light"
            >
                <NavAccountIcon className="h-[18px] w-[18px]" />
            </span>
            {t("nav.login")}
        </>
    );
}

/** 未ログインのときの「ログイン」。いま開いている画面を、ログイン後の戻り先にする。 */
function DrawerLoginLink({
    active,
    onNavigate,
    login,
}: {
    active: boolean;
    onNavigate: () => void;
    login?: NavDrawerLogin;
}): ReactElement {
    if (login) {
        return (
            <a
                href={login.href}
                onClick={(event) => {
                    // 修飾キーつき（別のタブで開く、など）は、ブラウザに任せる。
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                    event.preventDefault();
                    onNavigate();
                    login.onNavigate();
                }}
                className={loginButtonClass}
            >
                <DrawerLoginLabel />
            </a>
        );
    }
    return (
        <Link
            to="/auth"
            search={loginSearch}
            aria-current={active ? "page" : undefined}
            onClick={onNavigate}
            className={loginButtonClass}
        >
            <DrawerLoginLabel />
        </Link>
    );
}

/**
 * 未ログインのときの「ログイン」の進み先と、押したときの処理（見出しの `HeaderNav` の `login` と同じ）。
 * 見出しを省いてメニューだけを置く画面が、見出しの「ログイン」と同じ戻り先・同じ処理にするために渡す。
 */
export type NavDrawerLogin = {
    href: string;
    onNavigate: () => void;
};

export function NavDrawer({ login }: { login?: NavDrawerLogin } = {}): ReactElement {
    const { session } = useAuthSession();
    const { pathname } = useLocation();
    const [open, setOpen] = useState(false);
    const [sheet, setSheet] = useState<HTMLElement | null>(null);
    const sections = buildNavSections(pathname);
    const isAuthActive = pathname === "/auth";
    // 見出しを省いた画面には同期のエラーの印が無いので、メニューのボタンに点を付け、中に印を置く
    const showsSyncError = useSettingsSyncError() !== null && login !== undefined;

    return (
        <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
                <button
                    type="button"
                    aria-label={t("nav.menu")}
                    aria-expanded={open}
                    className={cn(
                        HEADER_TOUCH_AREA_CLASS,
                        // 範囲は枠線の内側から数えるので、枠線の 1px を足して 40px にする
                        "before:-inset-[5px] flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border text-wafuu-sumi transition-colors hover:bg-muted/50 hover:text-wafuu-sumi",
                    )}
                >
                    <span className="flex flex-col gap-1" aria-hidden>
                        <span className="h-0.5 w-4 rounded-full bg-current" />
                        <span className="h-0.5 w-4 rounded-full bg-current" />
                        <span className="h-0.5 w-4 rounded-full bg-current" />
                    </span>
                    {showsSyncError && (
                        <span
                            aria-hidden
                            className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-destructive"
                        />
                    )}
                </button>
            </SheetTrigger>
            <SheetContent
                ref={setSheet}
                side="left"
                className="flex w-72 max-w-[calc(100vw-32px)] flex-col gap-0 p-0 pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] landscape-phone:w-xl landscape-phone:sm:max-w-[calc(100vw-32px)]"
            >
                <SheetTitle className="sr-only">{t("nav.menu")}</SheetTitle>
                <div className="flex shrink-0 items-center justify-between gap-2 p-4 [@media(max-height:640px)]:py-2">
                    <div className="flex min-w-0 items-center">
                        <Link
                            to="/"
                            aria-label={t("seo.homeLink")}
                            aria-current={pathname === "/" ? "page" : undefined}
                            onClick={() => setOpen(false)}
                            className="flex min-h-10 items-center gap-2 rounded-md border border-transparent px-3 text-base font-semibold text-wafuu-sumi"
                        >
                            <img
                                src={`${import.meta.env.BASE_URL}ramu.jpeg`}
                                alt=""
                                width={24}
                                height={24}
                                className="h-6 w-6 rounded-md object-cover"
                            />
                            {t("seo.siteName")}
                        </Link>
                        {showsSyncError && <SettingsSyncNotice container={sheet} />}
                    </div>
                    <SheetClose
                        aria-label={t("common.closeButton")}
                        className="flex h-10 w-10 items-center justify-center rounded-md text-wafuu-sumi-light transition-colors hover:bg-muted/50 hover:text-wafuu-sumi"
                    >
                        <CloseIcon className="h-5 w-5" />
                    </SheetClose>
                </div>
                <nav
                    aria-label={t("nav.siteNavigation")}
                    className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 pb-4 [@media(max-height:640px)]:gap-2 [@media(max-height:640px)]:pb-2"
                >
                    <div className="flex flex-col gap-4 [@media(max-height:640px)]:gap-2 landscape-phone:grid landscape-phone:grid-cols-3">
                        {sections.map((section) => (
                            <section key={section.label} className="flex flex-col gap-1">
                                <h2 className="px-3 text-xs font-medium text-wafuu-sumi-light">
                                    {section.label}
                                </h2>
                                <div className="flex flex-col gap-0.5">
                                    {section.items.map((item) => (
                                        <DrawerLink
                                            key={item.to}
                                            item={item}
                                            onNavigate={() => setOpen(false)}
                                        />
                                    ))}
                                </div>
                            </section>
                        ))}
                    </div>
                    <div className="mt-auto flex flex-col gap-2 border-t border-border pt-4 [@media(max-height:640px)]:gap-1 [@media(max-height:640px)]:pt-2 landscape-phone:flex-row landscape-phone:items-center landscape-phone:gap-2">
                        {session?.authenticated ? (
                            <Link
                                to="/auth"
                                aria-current={isAuthActive ? "page" : undefined}
                                onClick={() => setOpen(false)}
                                className={cn(
                                    accountRowClass,
                                    isAuthActive ? activeClass : inactiveClass,
                                )}
                            >
                                <span
                                    aria-hidden
                                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-wafuu-washi-warm text-sm font-semibold text-wafuu-sumi"
                                >
                                    {Array.from(session.user.displayName)[0] ?? "?"}
                                </span>
                                <span className="flex min-w-0 flex-col">
                                    <span className="truncate text-sm font-medium">
                                        {session.user.displayName}
                                    </span>
                                    <span className="text-xs text-wafuu-sumi-light">
                                        {t("nav.signedIn")}
                                    </span>
                                </span>
                            </Link>
                        ) : (
                            <DrawerLoginLink
                                active={isAuthActive}
                                onNavigate={() => setOpen(false)}
                                login={login}
                            />
                        )}
                        <DrawerLanguage container={sheet} />
                        <Link
                            to="/privacy"
                            onClick={() => setOpen(false)}
                            className="mt-2 block px-3 py-1 text-xs [@media(max-height:640px)]:mt-0 landscape-phone:shrink-0 text-wafuu-sumi-light underline-offset-2 hover:text-wafuu-sumi hover:underline"
                        >
                            {t("nav.privacy")}
                        </Link>
                    </div>
                </nav>
            </SheetContent>
        </Sheet>
    );
}

/**
 * 言語の切り替え。今の言語を 1 行で出し、押したときだけ 4 言語を行の上に重ねて開く (下端を項目より重くせず、
 * 開いても行を動かさない)。
 */
function DrawerLanguage({ container }: { container: HTMLElement | null }): ReactElement {
    const current = getLocale();
    const [open, setOpen] = useState(false);
    const label = languageLabel();
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger className="flex min-h-10 items-center gap-3 rounded-md px-3 py-2 text-left text-sm text-wafuu-sumi transition-colors hover:bg-muted/50 landscape-phone:shrink-0">
                <GlobeIcon className="h-[18px] w-[18px] text-wafuu-sumi-light" />
                <span className="flex-1 text-wafuu-sumi-light">{label}</span>
                <span lang={current} className="font-medium">
                    {LOCALE_NAMES[current]}
                </span>
                <ChevronDownIcon
                    className={cn(
                        "h-4 w-4 text-wafuu-sumi-light transition-transform motion-reduce:transition-none",
                        !open && "rotate-180",
                    )}
                />
            </PopoverTrigger>
            <PopoverContent
                container={container}
                side="top"
                align="start"
                aria-label={label}
                className="w-(--radix-popover-trigger-width) p-1"
            >
                <LanguageList onChoose={() => setOpen(false)} />
            </PopoverContent>
        </Popover>
    );
}

export { buildNavSections };
