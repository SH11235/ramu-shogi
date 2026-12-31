import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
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
    const buttonClass =
        "w-12 min-w-10 shrink border-border bg-background text-wafuu-sumi aria-disabled:hover:bg-background";
    // 押したボタンを disabled にするとフォーカスを失うので、押せないことは aria-disabled で伝える。
    const step = (onStep: () => void, atEnd: boolean) => ({
        "aria-disabled": atEnd || undefined,
        onClick: atEnd ? undefined : onStep,
    });
    return (
        <nav
            aria-label={t("study.navBar.regionLabel")}
            className="flex w-full max-w-max items-center justify-center gap-1.5"
        >
            <StudyIconButton
                label={t("study.navBar.firstButton")}
                className={buttonClass}
                {...step(onToStart, index <= 0)}
            >
                <FirstIcon />
            </StudyIconButton>
            <StudyIconButton
                label={t("study.navBar.backTenButton")}
                className={buttonClass}
                {...step(onBackTen, index <= 0)}
            >
                <BackTenIcon />
            </StudyIconButton>
            <StudyIconButton
                label={t("study.navBar.previousButton")}
                className={buttonClass}
                {...step(onBack, index <= 0)}
            >
                <PrevIcon />
            </StudyIconButton>
            <output className="min-w-[4.5rem] text-center font-mono text-sm tabular-nums text-wafuu-sumi">
                {`${index} / ${total}`}
            </output>
            <StudyIconButton
                label={t("study.navBar.nextButton")}
                className={buttonClass}
                {...step(onForward, index >= total)}
            >
                <NextIcon />
            </StudyIconButton>
            <StudyIconButton
                label={t("study.navBar.forwardTenButton")}
                className={buttonClass}
                {...step(onForwardTen, index >= total)}
            >
                <ForwardTenIcon />
            </StudyIconButton>
            <StudyIconButton
                label={t("study.navBar.lastButton")}
                className={buttonClass}
                {...step(onToEnd, index >= total)}
            >
                <LastIcon />
            </StudyIconButton>
        </nav>
    );
}
