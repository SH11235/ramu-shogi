import type { RoomInfo } from "@shogi/api-contract";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { isUnlimitedTimeControl } from "@shogi/ui/components/online-game-state";
import type { ReactElement, ReactNode } from "react";
import { formatRoomTimeControl } from "./roomTimeControl";

type RoomSettings = RoomInfo["settings"];

function formatSupportLimit({
    mode,
    limitCount,
}: NonNullable<RoomSettings["aiSupport"]>["b"]): string {
    return mode === "unlimited"
        ? t("online.room.unlimitedSupportLabel")
        : t("online.room.supportCount", { count: limitCount ?? 0 });
}

export function passRightsText({ initialCount }: NonNullable<RoomSettings["passRights"]>): string {
    return `${t("online.room.passRightsLabel")} ${t("online.room.passRightsCount", { count: initialCount })}`;
}

function supportText(aiSupport: NonNullable<RoomSettings["aiSupport"]>): string {
    return `${t("online.room.supportLabel")} ${t("online.room.supportLimits", {
        sente: formatSupportLimit(aiSupport.b),
        gote: formatSupportLimit(aiSupport.w),
    })}`;
}

/**
 * 「·」で区切って並べる項目。区切りは各項目の前に付け、親で左へ 1 つ分はみ出させて切り、折り返した行の
 * 端には出さない。親は overflow-hidden の箱の中の SEPARATED_LIST_CLASS にする
 */
const SEPARATED_ITEM_CLASS =
    "whitespace-nowrap before:inline-block before:w-4 before:text-center before:text-wafuu-sumi-light before:content-['·']";
const SEPARATED_LIST_CLASS = "-ml-4 flex flex-wrap";

/** 区切って並べる短い項目。項目の途中では折り返さない。ボタンの中にも置ける */
export function SeparatedItems({ items }: { items: readonly string[] }): ReactElement {
    return (
        <span className="block overflow-hidden">
            <span className={SEPARATED_LIST_CLASS}>
                {items.map((item) => (
                    <span key={item} className={SEPARATED_ITEM_CLASS}>
                        {item}
                    </span>
                ))}
            </span>
        </span>
    );
}

/** 部屋の設定の要約。項目の途中では折り返さない */
export function RoomSettingsSummary({
    settings,
    startSfenLabel,
}: {
    settings: RoomSettings;
    /** 開始局面を別に出している間は null */
    startSfenLabel: string | null;
}): ReactElement {
    const { timeControl, passRights, takeback, aiSupport } = settings;
    const unlimited = isUnlimitedTimeControl(timeControl);
    const clockLabel = formatRoomTimeControl(timeControl, unlimited);
    const items: (readonly [string, ReactNode])[] = [
        [
            "clock",
            unlimited ? (
                <>
                    <span>{t("online.room.clockLabel")}</span> <span>{clockLabel}</span>
                </>
            ) : (
                clockLabel
            ),
        ],
        ...(startSfenLabel === null ? [] : ([["position", startSfenLabel]] as const)),
        [
            "passRights",
            passRights ? passRightsText(passRights) : t("online.room.passRightsOffLabel"),
        ],
        [
            "takeback",
            takeback ? t("online.room.takebacksOnLabel") : t("online.room.takebacksOffLabel"),
        ],
        ["support", aiSupport ? supportText(aiSupport) : t("online.room.supportOffLabel")],
    ];
    return (
        <div className="overflow-hidden">
            <ul
                aria-label={t("online.room.settingsHeading")}
                className={cn(SEPARATED_LIST_CLASS, "text-sm text-wafuu-sumi")}
            >
                {items.map(([key, content]) => (
                    <li key={key} className={SEPARATED_ITEM_CLASS}>
                        {content}
                    </li>
                ))}
            </ul>
        </div>
    );
}
