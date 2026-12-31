import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { HIT_AREA_LEFT, HIT_AREA_RIGHT } from "../kifu-navigation-hit-area";
import {
    BackTenIcon,
    FirstIcon,
    ForwardTenIcon,
    LastIcon,
    NextIcon,
    PrevIcon,
} from "../kifu-navigation-icons";
import { StudyIconButton } from "./StudyIconButton";

/** 局面の移動（最初・10 手戻る・1 手戻る・1 手進む・10 手進む・最後）と、いまの手数。 */
export function StudyNavBar({
    index,
    total,
    onToStart,
    onBack,
    onForward,
    onToEnd,
    onBackTen,
    onForwardTen,
}: {
    index: number;
    total: number;
    onToStart: () => void;
    onBack: () => void;
    onForward: () => void;
    onToEnd: () => void;
    onBackTen: () => void;
    onForwardTen: () => void;
}): ReactElement {
    const base = "shrink touch-manipulation border-border bg-background text-wafuu-sumi";
    // 続けて押す 1 手送りを大きくし、大きく動くボタンから離して押し間違いを防ぐ。
    const farClass = cn(base, "w-11 min-w-9");
    const stepClass = cn(base, "w-[4.5rem] min-w-11");
    return (
        <nav
            aria-label={t("study.navBar.regionLabel")}
            className="flex w-full items-center justify-center gap-1"
        >
            <StudyIconButton
                label={t("study.navBar.firstButton")}
                className={cn(farClass, HIT_AREA_LEFT)}
                onClick={onToStart}
                disabled={index <= 0}
            >
                <FirstIcon />
            </StudyIconButton>
            <StudyIconButton
                label={t("study.navBar.backTenButton")}
                className={cn(farClass, HIT_AREA_RIGHT)}
                onClick={onBackTen}
                disabled={index <= 0}
            >
                <BackTenIcon />
            </StudyIconButton>
            <StudyIconButton
                label={t("study.navBar.previousButton")}
                className={cn(stepClass, "ms-3")}
                onClick={onBack}
                disabled={index <= 0}
            >
                <PrevIcon className="h-5 w-5" />
            </StudyIconButton>
            <output className="min-w-[4.5rem] shrink-0 whitespace-nowrap text-center font-mono text-sm tabular-nums text-wafuu-sumi">
                {`${index} / ${total}`}
            </output>
            <StudyIconButton
                label={t("study.navBar.nextButton")}
                className={cn(stepClass, "me-3")}
                onClick={onForward}
                disabled={index >= total}
            >
                <NextIcon className="h-5 w-5" />
            </StudyIconButton>
            <StudyIconButton
                label={t("study.navBar.forwardTenButton")}
                className={cn(farClass, HIT_AREA_LEFT)}
                onClick={onForwardTen}
                disabled={index >= total}
            >
                <ForwardTenIcon />
            </StudyIconButton>
            <StudyIconButton
                label={t("study.navBar.lastButton")}
                className={cn(farClass, HIT_AREA_RIGHT)}
                onClick={onToEnd}
                disabled={index >= total}
            >
                <LastIcon />
            </StudyIconButton>
        </nav>
    );
}
