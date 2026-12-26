import { assetReturnsNotOk } from "../../platform/stale-deploy-reload";

/**
 * 版が替わり、開いたままの画面から Worker や Wasm を取れなくなっているか。
 * どれかの名前が替われば、それを指すこのファイルの塊の名前も替わる。
 */
export const isOutdated = () => assetReturnsNotOk(import.meta.url);
