import { lazyRouteComponent as lazyComponent } from "@tanstack/react-router";
import { isStaleAssetError } from "./stale-deploy-reload";

/**
 * 画面の JS を遅延して読む。Router は import の失敗の文言で始まるエラーを受けると自分でもすぐ読み直し、
 * 回数の上限や、別のページへ移る途中かどうかを見ない。文言の前に言葉を足し、読み直しをエラー画面に任せる。
 */
export const lazyRouteComponent = <T extends { default: (props: never) => React.ReactNode }>(
    importer: () => Promise<T>,
) =>
    lazyComponent(() =>
        importer().catch((error: unknown) => {
            if (!isStaleAssetError(error)) throw error;
            throw new Error(`Route: ${error instanceof Error ? error.message : error}`, {
                cause: error,
            });
        }),
    );
