import { cn } from "@shogi/design-system";
import { splitLocalePrefix, t, tRich } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import { Link, useRouter } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { useState } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PageHeading, SECTION_TITLE_CLASS } from "../../components/PageHeading";
import { Section } from "../../components/Section";
import { StatusBanner } from "../../components/StatusBanner";
import {
    dispatchAuthSessionSyncEvent,
    parseApiError,
    type SessionUser,
    useAuthSession,
} from "../../hooks/useAuthSession";
import { readReturnPathFromSearch } from "../../lib/loginReturn";

function AuthenticatedProfileSection({
    sessionUser,
    isSessionUnconfirmed,
    isLoadingSession,
    isSubmitting,
    onRefreshSession,
    onSaveDisplayName,
    onLogout,
}: {
    sessionUser: SessionUser;
    /** 最後の取り直しに失敗していて、今ログインしているのが `sessionUser` か分からない */
    isSessionUnconfirmed: boolean;
    isLoadingSession: boolean;
    isSubmitting: boolean;
    onRefreshSession: () => Promise<void>;
    onSaveDisplayName: (displayName: string) => Promise<void>;
    onLogout: () => Promise<void>;
}): ReactElement {
    const { displayName } = sessionUser;
    const [savedDisplayName, setSavedDisplayName] = useState(displayName);
    const [profileDisplayName, setProfileDisplayName] = useState(displayName);
    if (savedDisplayName !== displayName) {
        // 書きかけの欄は残し、編集していない欄だけを新しい名前に合わせる
        if (profileDisplayName === savedDisplayName) setProfileDisplayName(displayName);
        setSavedDisplayName(displayName);
    }
    const isBusy = isLoadingSession || isSubmitting;
    // 保存とログアウトは今の Cookie の利用者に効く。画面の利用者と同じと確かめられるまでは、別の利用者の
    // 名前を書き換えかねない。disabled にすると焦点が外れるので、押せないことだけを伝える
    const cannotChange = isBusy || isSessionUnconfirmed;
    const busyClass = "aria-disabled:cursor-default aria-disabled:opacity-50";

    return (
        <Section>
            <div className="flex items-center justify-between gap-3">
                <div>
                    <h2 className={cn(SECTION_TITLE_CLASS, "mb-1")}>
                        {t("auth.page.displayNameHeading")}
                    </h2>
                    <p className="text-sm text-wafuu-sumi-light">
                        {t("auth.page.displayNameDescription")}
                    </p>
                </div>
                <Button
                    type="button"
                    variant="outline"
                    onClick={isBusy ? undefined : () => void onRefreshSession()}
                    aria-disabled={isBusy}
                    className={cn("shrink-0 px-3", busyClass)}
                >
                    {t("common.reloadButton")}
                </Button>
            </div>

            <form
                onSubmit={(event) => {
                    event.preventDefault();
                    if (cannotChange) return;
                    // サーバーは前後の空白を除いて保存する。欄も揃えないと、保存した後も編集中とみなされる
                    const trimmedDisplayName = profileDisplayName.trim();
                    setProfileDisplayName(trimmedDisplayName);
                    void onSaveDisplayName(trimmedDisplayName);
                }}
                className="flex flex-col gap-3 landscape-phone:flex-row landscape-phone:items-end"
            >
                <label className="flex flex-1 flex-col gap-1 text-sm">
                    <span className="font-medium text-wafuu-sumi">
                        {t("auth.page.displayNameLabel")}
                    </span>
                    <input
                        type="text"
                        value={profileDisplayName}
                        onChange={(event) => setProfileDisplayName(event.target.value)}
                        autoComplete="nickname"
                        maxLength={50}
                        required
                        className="flex h-10 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm ring-offset-background placeholder:text-wafuu-sumi-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    />
                </label>
                <div className="flex gap-2 *:grow sm:*:grow-0">
                    <Button
                        type="submit"
                        disabled={!profileDisplayName.trim()}
                        aria-disabled={cannotChange}
                        className={cn("px-3 sm:px-4", busyClass)}
                    >
                        {t("auth.page.saveDisplayNameButton")}
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        onClick={cannotChange ? undefined : () => void onLogout()}
                        aria-disabled={cannotChange}
                        className={cn("px-3 sm:px-4", busyClass)}
                    >
                        {t("auth.page.logoutButton")}
                    </Button>
                </div>
            </form>
        </Section>
    );
}

/**
 * backend はログインの往復（Google → コールバック）を完了できないと、`/auth?login_error=...` へ戻す。
 * 細かい理由は backend のログにだけ残し、画面では「やめた」か「失敗した」かだけを伝える。
 */
function loginErrorMessage(loginError: string | null): string | null {
    switch (loginError) {
        case "cancelled":
            return t("auth.page.canceledError");
        case "failed":
            return t("auth.page.callbackError");
        default:
            return null;
    }
}

export default function AuthPage(): ReactElement {
    const router = useRouter();
    const { session, sessionError, isLoadingSession, refreshSession } = useAuthSession();
    const searchParams = new URLSearchParams(
        typeof window !== "undefined" ? window.location.search : "",
    );
    const requiresUsernameSetup = searchParams.get("setup") === "username";
    // ログイン後の戻り先（ログインを始めた画面）。使えない値は捨てて、トップへ戻す。
    const returnPath = readReturnPathFromSearch(searchParams.toString());
    const loginError = loginErrorMessage(searchParams.get("login_error"));
    const [status, setStatus] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const displayedError = error ?? sessionError;

    async function handleLogout(): Promise<void> {
        if (isSubmitting) return;

        setIsSubmitting(true);
        setError(null);
        setStatus(null);

        try {
            const response = await fetch("/api/auth/logout", {
                method: "POST",
                credentials: "same-origin",
            });
            if (!response.ok) {
                setError(await parseApiError(response));
                setIsSubmitting(false);
                return;
            }

            dispatchAuthSessionSyncEvent();
            await refreshSession();
            await router.invalidate();
            setStatus(t("auth.page.logoutSuccess"));
            setIsSubmitting(false);
        } catch (nextError) {
            setError(nextError instanceof Error ? nextError.message : t("auth.page.logoutError"));
            setIsSubmitting(false);
        }
    }

    async function handleUpdateProfile(displayName: string): Promise<void> {
        if (isSubmitting || !session?.authenticated) return;

        setIsSubmitting(true);
        setError(null);
        setStatus(null);

        await fetch("/api/auth/profile", {
            method: "PATCH",
            headers: {
                "Content-Type": "application/json",
            },
            credentials: "same-origin",
            body: JSON.stringify({
                displayName,
            }),
        })
            .then(async (response) => {
                if (!response.ok) {
                    setError(await parseApiError(response));
                    setIsSubmitting(false);
                    return;
                }

                dispatchAuthSessionSyncEvent();
                await refreshSession();
                await router.invalidate();

                if (requiresUsernameSetup) {
                    setIsSubmitting(false);
                    const target = returnPath ?? "/";
                    // 戻り先の表示言語 (`/en/...`) がこの画面と違えば、その言語で開き直す
                    // (ルーターの basepath は起動時の言語のものなので、別の言語の URL は解けない)
                    const targetPath = new URL(target, "https://return-path.invalid").pathname;
                    if (
                        splitLocalePrefix(targetPath).locale !==
                        splitLocalePrefix(window.location.pathname).locale
                    ) {
                        window.location.assign(target);
                        return;
                    }
                    // 戻り先はクエリやハッシュを含みうるので、URL のまま履歴へ積む
                    // （`navigate({ to })` はパスだけを受け取る）。
                    router.history.push(target);
                    return;
                }

                setStatus(t("auth.page.displayNameSuccess"));
                setIsSubmitting(false);
            })
            .catch((nextError: unknown) => {
                setError(
                    nextError instanceof Error
                        ? nextError.message
                        : t("auth.page.displayNameError"),
                );
                setIsSubmitting(false);
            });
    }

    function handleGoogleLogin(): void {
        // 戻り先は backend が OAuth の往復の間だけ持ち、ログイン後にそこへ送り返す。
        const query = new URLSearchParams({
            next: returnPath ?? "/",
            t: String(Date.now()),
        });
        window.location.assign(`/api/auth/google/start?${query.toString()}`);
    }

    const heading = session?.authenticated
        ? requiresUsernameSetup && !session.user.displayName.trim()
            ? t("auth.page.displayNameHeading")
            : t("auth.page.accountHeading")
        : t("auth.page.loginHeading");

    return (
        <>
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/" },
                    { label: heading, hideOnMobile: true },
                ]}
                right={<HeaderNav />}
            />
            <PageContainer className="landscape-phone:gap-3 landscape-phone:py-2 [@media(max-height:640px)]:portrait:py-4">
                <PageHeading
                    title={heading}
                    description={
                        session?.authenticated
                            ? requiresUsernameSetup && !session.user.displayName.trim()
                                ? t("auth.page.setupDescription")
                                : t("auth.page.settingsDescription")
                            : returnPath === null
                              ? t("auth.page.loginHomeDescription")
                              : t("auth.page.loginReturnDescription")
                    }
                />

                {!session?.authenticated && (
                    <Section className="gap-4">
                        {loginError && <StatusBanner variant="error">{loginError}</StatusBanner>}
                        <div className="flex flex-col sm:flex-row">
                            <button
                                type="button"
                                onClick={handleGoogleLogin}
                                className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/90"
                            >
                                {loginError
                                    ? t("auth.page.retryGoogleLoginButton")
                                    : t("auth.page.googleLoginButton")}
                            </button>
                        </div>
                        <p className="text-xs text-wafuu-sumi-light">
                            {tRich("auth.page.privacyConsent", {
                                privacyLink: (chunks) => (
                                    <Link
                                        key="privacyLink"
                                        to="/privacy"
                                        className="relative underline underline-offset-2 after:absolute after:inset-x-0 after:-inset-y-2.5 hover:text-wafuu-sumi"
                                    >
                                        {chunks}
                                    </Link>
                                ),
                            })}
                        </p>
                    </Section>
                )}

                {session?.authenticated ? (
                    <AuthenticatedProfileSection
                        key={session.user.id}
                        sessionUser={session.user}
                        isSessionUnconfirmed={sessionError !== null}
                        isLoadingSession={isLoadingSession}
                        isSubmitting={isSubmitting}
                        onRefreshSession={refreshSession}
                        onSaveDisplayName={handleUpdateProfile}
                        onLogout={handleLogout}
                    />
                ) : (
                    isLoadingSession && (
                        <Section>
                            <p className="text-sm text-wafuu-sumi-light">
                                {t("common.loadingMessage")}
                            </p>
                        </Section>
                    )
                )}

                {/* 結果は欄の下に出す。上に出すと、押したボタンが下へ動く */}
                {status && <StatusBanner variant="success">{status}</StatusBanner>}
                {displayedError && <StatusBanner variant="error">{displayedError}</StatusBanner>}
            </PageContainer>
        </>
    );
}
