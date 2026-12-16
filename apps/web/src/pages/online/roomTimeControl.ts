import type { RoomInfo } from "@shogi/api-contract";
import { t } from "@shogi/i18n";
import { formatRshogiTimeControl } from "@shogi/ui";

/** ルームの表示も観戦の表記にそろえる。時計の設定値は表示用にだけ秒へ換算する。 */
export function formatRoomTimeControl(
    clock: RoomInfo["settings"]["timeControl"],
    unlimited: boolean,
): string {
    if (unlimited) return t("online.room.unlimitedClockLabel");
    const mainSeconds = clock.initialMs / 1000;
    return clock.type === "byoyomi"
        ? formatRshogiTimeControl({
              kind: "countdown",
              mainSeconds,
              byoyomiSeconds: (clock.byoyomiMs ?? 0) / 1000,
          })
        : formatRshogiTimeControl({
              kind: "fischer",
              mainSeconds,
              byoyomiSeconds: 0,
              incrementSeconds: (clock.fischerIncrementMs ?? 0) / 1000,
          });
}
