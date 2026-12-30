import type { RoomInfo } from "@shogi/api-contract";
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

export function supportText(aiSupport: NonNullable<RoomSettings["aiSupport"]>): string {
    return `${t("online.room.supportLabel")} ${t("online.room.supportLimits", {
        sente: formatSupportLimit(aiSupport.b),
        gote: formatSupportLimit(aiSupport.w),
    })}`;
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
        <ul
            aria-label={t("online.room.settingsHeading")}
            className="flex flex-wrap gap-x-1.5 text-sm text-wafuu-sumi"
        >
            {items.map(([key, content], index) => (
                <li key={key} className="whitespace-nowrap">
                    {content}
                    {index < items.length - 1 && (
                        <span aria-hidden="true" className="ml-1.5 text-wafuu-sumi-light">
                            ·
                        </span>
                    )}
                </li>
            ))}
        </ul>
    );
}
