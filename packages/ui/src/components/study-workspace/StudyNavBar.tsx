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
    start = 0,
    index,
    total,
    position = `${index} / ${total}`,
    onToStart,
    onBack,
    onForward,
    onToEnd,
    onBackTen,
    onForwardTen,
}: {
    /** 始まりの局面の手数。途中の局面から始まる手順で使う。 */
    start?: number;
    index: number;
    total: number;
    /** いまの手数の書き方。`total` が手順の終わりを表さないときに替える。 */
    position?: string;
    onToStart: () => void;
    onBack: () => void;
    onForward: () => void;
    onToEnd: () => void;
    onBackTen: () => void;
    onForwardTen: () => void;
}): ReactElement {
    const buttonClass = "w-12 min-w-10 shrink border-border bg-background text-wafuu-sumi";
    return (
        <nav
            aria-label={t("study.navBar.regionLabel")}
            className="flex w-full max-w-max items-center justify-center gap-1.5"
        >
            <StudyIconButton
                label={t("study.navBar.firstButton")}
                className={buttonClass}
                onClick={onToStart}
                disabled={index <= start}
            >
                <FirstIcon />
            </StudyIconButton>
            <StudyIconButton
                label={t("study.navBar.backTenButton")}
                className={buttonClass}
                onClick={onBackTen}
                disabled={index <= start}
            >
                <BackTenIcon />
            </StudyIconButton>
            <StudyIconButton
                label={t("study.navBar.previousButton")}
                className={buttonClass}
                onClick={onBack}
                disabled={index <= start}
            >
                <PrevIcon />
            </StudyIconButton>
            <output className="min-w-[4.5rem] text-center font-mono text-sm tabular-nums text-wafuu-sumi">
                {position}
            </output>
            <StudyIconButton
                label={t("study.navBar.nextButton")}
                className={buttonClass}
                onClick={onForward}
                disabled={index >= total}
            >
                <NextIcon />
            </StudyIconButton>
            <StudyIconButton
                label={t("study.navBar.forwardTenButton")}
                className={buttonClass}
                onClick={onForwardTen}
                disabled={index >= total}
            >
                <ForwardTenIcon />
            </StudyIconButton>
            <StudyIconButton
                label={t("study.navBar.lastButton")}
                className={buttonClass}
                onClick={onToEnd}
                disabled={index >= total}
            >
                <LastIcon />
            </StudyIconButton>
        </nav>
    );
}
