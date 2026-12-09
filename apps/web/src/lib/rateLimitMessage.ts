import { t } from "@shogi/i18n";
import commonMessages from "../../../../packages/i18n/messages/ja/common.json";

export const RATE_LIMITED_MESSAGE = commonMessages.rateLimitedError;

/** zone のレート制限は本文が JSON でない HTML なので、本文の message ではなくステータス 429 で判断して出す。 */
export function rateLimitedMessage(): string {
    return t("common.rateLimitedError");
}
