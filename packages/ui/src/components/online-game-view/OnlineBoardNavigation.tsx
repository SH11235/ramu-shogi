import { t } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";
import {
    BackTenIcon,
    FirstIcon,
    ForwardTenIcon,
    LastIcon,
    NextIcon,
    PrevIcon,
} from "../kifu-navigation-icons";
import { MobileNavigation } from "../shogi-match/components/MobileNavigation";

interface OnlineBoardNavigationProps {
    currentPly: number;
    totalPly: number;
    isRewound: boolean;
    onBack: () => void;
    onForward: () => void;
    onToStart: () => void;
    onToEnd: () => void;
    onBackTen: () => void;
    onForwardTen: () => void;
    /** row は 1 行（縦向きのスマホ）、grid は枠の高さいっぱいの 2 段（盤の横の狭い列） */
    layout: "row" | "grid";
}

function GridButton({
    label,
    disabled,
    onClick,
    children,
}: {
    label: string;
    disabled: boolean;
    onClick: () => void;
    children: ReactNode;
}): ReactElement {
    return (
        <button
            type="button"
            title={label}
            aria-label={label}
            disabled={disabled}
            onClick={onClick}
            className="inline-flex min-w-0 items-center justify-center rounded-md border border-border bg-background text-wafuu-sumi transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
        >
            {children}
        </button>
    );
}

/** 観戦中と終局後の手送り */
export function OnlineBoardNavigation({
    layout,
    ...navigation
}: OnlineBoardNavigationProps): ReactElement {
    if (layout === "row") return <MobileNavigation {...navigation} />;

    const { currentPly, totalPly, isRewound } = navigation;
    const atStart = currentPly <= 0;
    const atEnd = currentPly >= totalPly;
    return (
        <nav
            aria-label={t("match.mobileNavigation.navigationLabel")}
            className="grid h-full grid-cols-4 grid-rows-2 gap-1"
        >
            <GridButton
                label={t("match.kifuNavigation.firstButton")}
                disabled={atStart}
                onClick={navigation.onToStart}
            >
                <FirstIcon className="h-5 w-5" />
            </GridButton>
            <GridButton
                label={t("match.kifuNavigation.previousButton")}
                disabled={atStart}
                onClick={navigation.onBack}
            >
                <PrevIcon className="h-5 w-5" />
            </GridButton>
            <GridButton
                label={t("match.kifuNavigation.nextButton")}
                disabled={atEnd}
                onClick={navigation.onForward}
            >
                <NextIcon className="h-5 w-5" />
            </GridButton>
            <GridButton
                label={t("match.kifuNavigation.lastButton")}
                disabled={atEnd}
                onClick={navigation.onToEnd}
            >
                <LastIcon className="h-5 w-5" />
            </GridButton>
            <GridButton
                label={t("match.kifuNavigation.backTenButton")}
                disabled={atStart}
                onClick={navigation.onBackTen}
            >
                <BackTenIcon className="h-5 w-5" />
            </GridButton>
            <output
                className={`col-span-2 self-center text-center font-mono text-sm tabular-nums ${isRewound ? "text-wafuu-shu" : "text-wafuu-sumi"}`}
            >
                {currentPly}/{totalPly}
            </output>
            <GridButton
                label={t("match.kifuNavigation.forwardTenButton")}
                disabled={atEnd}
                onClick={navigation.onForwardTen}
            >
                <ForwardTenIcon className="h-5 w-5" />
            </GridButton>
        </nav>
    );
}
