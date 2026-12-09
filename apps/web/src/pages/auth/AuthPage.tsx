import { cn } from "@shogi/design-system";
import { splitLocalePrefix, t, tRich } from "@shogi/i18n";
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
    isLoadingSession,
    isSubmitting,
    onRefreshSession,
    onSaveDisplayName,
    onLogout,
}: {
    sessionUser: SessionUser;
    isLoadingSession: boolean;
    isSubmitting: boolean;
    onRefreshSession: () => Promise<void>;
    onSaveDisplayName: (displayName: string) => Promise<void>;
    onLogout: () => Promise<void>;
}): ReactElement {
    const [profileDisplayName, setProfileDisplayName] = useState(sessionUser.displayName);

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
                <button
                    type="button"
                    onClick={() => void onRefreshSession()}
                    disabled={isLoadingSession || isSubmitting}
                    className="rounded-md border border-input px-3 py-2 text-sm font-medium text-wafuu-sumi transition-colors hover:bg-muted/50 disabled:pointer-events-none disabled:opacity-50"
                >
                    {t("common.reloadButton")}
                </button>
            </div>

            <form
                onSubmit={(event) => {
                    event.preventDefault();
                    void onSaveDisplayName(profileDisplayName);
                }}
                className="flex flex-col gap-3"
            >
                <label className="flex flex-col gap-1 text-sm">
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
                <div className="flex flex-col gap-2 sm:flex-row">
                    <button
                        type="submit"
                        disabled={isSubmitting || !profileDisplayName.trim()}
                        className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow transition-colors hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-50"
                    >
                        {t("auth.page.saveDisplayNameButton")}
                    </button>
                    <button
                        type="button"
                        onClick={() => void onLogout()}
                        disabled={isSubmitting}
                        className="rounded-md bg-destructive px-4 py-2 text-sm font-medium text-destructive-foreground shadow-sm transition-colors hover:bg-destructive/90 disabled:pointer-events-none disabled:opacity-50"
                    >
                        {t("auth.page.logoutButton")}
                    </button>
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

    return (
        <>
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/" },
                    { label: t("auth.page.breadcrumbLabel") },
                ]}
                right={<HeaderNav />}
            />
            <PageContainer>
                <PageHeading
                    title={
                        session?.authenticated
                            ? requiresUsernameSetup && !session.user.displayName.trim()
                                ? t("auth.page.displayNameHeading")
                                : t("auth.page.accountHeading")
                            : t("auth.page.loginHeading")
                    }
                    description={
                        session?.authenticated
                            ? requiresUsernameSetup && !session.user.displayName.trim()
                                ? t("auth.page.setupDescription")
                                : t("auth.page.settingsDescription")
                            : t("auth.page.loginDescription")
                    }
                />

                {status && <StatusBanner variant="success">{status}</StatusBanner>}
                {displayedError && <StatusBanner variant="error">{displayedError}</StatusBanner>}

                {!session?.authenticated && (
                    <Section className="gap-4">
                        <div className="space-y-1">
                            <h2 className={cn(SECTION_TITLE_CLASS, "mb-1")}>
                                {t("auth.page.googleLoginHeading")}
                            </h2>
                            <p className="text-sm text-wafuu-sumi-light">
                                {returnPath === null
                                    ? t("auth.page.loginHomeDescription")
                                    : t("auth.page.loginReturnDescription")}
                            </p>
                        </div>
                        {loginError && <StatusBanner variant="error">{loginError}</StatusBanner>}
                        <button
                            type="button"
                            onClick={handleGoogleLogin}
                            className="inline-flex h-10 items-center justify-center rounded-md border border-input bg-background px-4 text-sm font-medium text-wafuu-sumi transition-colors hover:bg-muted/50"
                        >
                            {loginError
                                ? t("auth.page.retryGoogleLoginButton")
                                : t("auth.page.googleLoginButton")}
                        </button>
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

                {isLoadingSession ? (
                    <Section>
                        <p className="text-sm text-wafuu-sumi-light">
                            {t("common.loadingMessage")}
                        </p>
                    </Section>
                ) : session?.authenticated ? (
                    <AuthenticatedProfileSection
                        key={`${session.user.id}:${session.user.displayName}`}
                        sessionUser={session.user}
                        isLoadingSession={isLoadingSession}
                        isSubmitting={isSubmitting}
                        onRefreshSession={refreshSession}
                        onSaveDisplayName={handleUpdateProfile}
                        onLogout={handleLogout}
                    />
                ) : (
                    <Section>
                        <p className="text-sm text-wafuu-sumi-light">
                            {t("auth.page.signedOutMessage")}
                        </p>
                    </Section>
                )}
            </PageContainer>
        </>
    );
}
