import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { MouseEventHandler, ReactElement } from "react";

/** "header": 盤の上の行（手数・反転・サウンド）に並べる、同じ大きさの小さなボタン。 */
type MobileSettingsActionsVariant = "navigation" | "fab" | "header";

interface MobileSettingsActionsProps {
    variant: MobileSettingsActionsVariant;
    /** 対局設定ボタンクリック */
    onSettingsClick?: MouseEventHandler<HTMLButtonElement>;
    /** AI（評価関数）ボタンクリック */
    onNnueManagerClick?: () => void;
}

export function MobileSettingsActions({
    variant,
    onSettingsClick,
    onNnueManagerClick,
}: MobileSettingsActionsProps): ReactElement | null {
    if (!onSettingsClick && !onNnueManagerClick) {
        return null;
    }

    const isNavigation = variant === "navigation";
    const isHeader = variant === "header";
    const headerButtonClassName =
        "flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-card text-sm text-wafuu-sumi transition-colors hover:bg-wafuu-washi-warm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
    const navButtonBase = "w-10 h-10 flex items-center justify-center rounded-lg text-lg";
    const fabButtonClassName =
        "w-9 h-9 rounded-full bg-background/60 backdrop-blur-sm border border-border/30 shadow-sm flex items-center justify-center text-wafuu-sumi-light/70 hover:text-wafuu-sumi-light hover:bg-background/80 active:scale-95 transition-all";

    const settingsTitle =
        isNavigation || isHeader ? t("match.mobileSettingsActions.settingsButton") : undefined;
    const settingsAriaLabel = isNavigation
        ? t("match.mobileSettingsActions.openSettingsLabel")
        : t("match.mobileSettingsActions.openMatchSettingsLabel");

    return (
        <>
            {onNnueManagerClick && (
                <button
                    type="button"
                    onClick={onNnueManagerClick}
                    className={
                        isHeader
                            ? headerButtonClassName
                            : isNavigation
                              ? cn(
                                    navButtonBase,
                                    "border border-border bg-background",
                                    "transition-colors",
                                    "hover:bg-muted active:bg-muted/80",
                                )
                              : fabButtonClassName
                    }
                    title={t("match.matchSettings.modelHeading")}
                    aria-label={t("match.mobileSettingsActions.openModelLabel")}
                >
                    <span role="img" aria-label={t("match.mobileSettingsActions.folderLabel")}>
                        📁
                    </span>
                </button>
            )}

            {onSettingsClick && (
                <button
                    type="button"
                    onClick={onSettingsClick}
                    className={
                        isHeader
                            ? headerButtonClassName
                            : isNavigation
                              ? cn(
                                    navButtonBase,
                                    "border border-border bg-background",
                                    "transition-colors",
                                    "hover:bg-muted active:bg-muted/80",
                                )
                              : fabButtonClassName
                    }
                    title={settingsTitle}
                    aria-label={settingsAriaLabel}
                >
                    {isNavigation ? (
                        <>⚙️</>
                    ) : (
                        <svg
                            width={isHeader ? 18 : 20}
                            height={isHeader ? 18 : 20}
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                        >
                            <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
                            <circle cx="12" cy="12" r="3" />
                        </svg>
                    )}
                </button>
            )}
        </>
    );
}
