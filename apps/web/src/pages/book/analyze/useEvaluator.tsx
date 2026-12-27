import {
    createDefaultNnueSelection,
    DEFAULT_PRESET_KEY,
    type NnueSelection,
} from "@shogi/app-core";
import { createPresetManager } from "@shogi/ui/adapters/preset-manager";
import { MatchNnueDownloadDialog } from "@shogi/ui/components/shogi-match/components/MatchNnueDownloadDialog";
import { useMatchNnueDownload } from "@shogi/ui/components/shogi-match/hooks/useMatchNnueDownload";
import { useNnueManager } from "@shogi/ui/components/shogi-match/hooks/useNnueManager";
import { useRef, useState } from "react";
import { nnueStorage } from "../../../platform/nnue-storage";
import { useCloseOnBack } from "../viewer/useOverlay";
import { bookEvaluator, lightestPreset } from "./evaluator";

const MANIFEST_URL = import.meta.env.VITE_NNUE_MANIFEST_URL as string;

/** 端末にそろった評価関数。`declined` は利用者がやめたとき、`failed` は取りに行けないとき。 */
type Obtained = NnueSelection | "declined" | "failed";

const recommended = () =>
    createPresetManager({ manifestUrl: MANIFEST_URL, storage: nnueStorage })
        .getManifest()
        .then(
            ({ presets }) => lightestPreset(presets),
            () => null,
        );

/** 検討に使う評価関数。端末に無ければ、ダウンロードするかを尋ねる。`dialog` を画面に置いて使う。 */
export function useEvaluator() {
    // 選んだものは、研究ノートの「読む」と同じ所に残す。
    const manager = useNnueManager({
        defaultNnueSelection: createDefaultNnueSelection(DEFAULT_PRESET_KEY),
        manifestUrl: MANIFEST_URL,
        restartEngineForNnue: () => Promise.resolve(),
    });
    const { resolveNnue, waitForNnueSelection, nnueList, isNnueListLoading } = manager;
    // 一覧は、ダウンロードした後にも読み直す。そのたびに、使うものを決め直さない。
    const [listed, setListed] = useState(!isNnueListLoading);
    if (!listed && !isNnueListLoading) setListed(true);

    const failed = useRef(false);
    const download = useMatchNnueDownload({
        manifestUrl: MANIFEST_URL,
        resolveNnue,
        setMessage: (message) => {
            failed.current = message !== null;
        },
        silentOnDecline: true,
    });
    const asking = download.presets.length > 0;
    useCloseOnBack(asking, download.busy ? download.stop : download.cancel);

    async function obtain(selection: NnueSelection, signal?: AbortSignal): Promise<Obtained> {
        failed.current = false;
        if (await download.ensureMatchNnue([selection], signal)) return selection;
        return failed.current ? "failed" : "declined";
    }

    return {
        manager,
        /** 端末に何があるか分かり、使うものを決められる。 */
        listed,
        /** 使うもの。まだ端末にも無く、選んでもいなければ null。 */
        current: bookEvaluator(manager.analysisNnueSelection, nnueList),
        /** `selection` を端末にそろえる。 */
        obtain,
        /** 使うものを決めて、端末にそろえる。 */
        async ensure(signal: AbortSignal): Promise<Obtained> {
            const { analysis } = await waitForNnueSelection(["analysis"]);
            const wanted = bookEvaluator(analysis, nnueList) ?? (await recommended());
            return wanted ? obtain(wanted, signal) : "failed";
        },
        /** ダウンロードするかを尋ねているか、ダウンロードしている。 */
        asking,
        dialog: <MatchNnueDownloadDialog state={download} purpose="consider" />,
    };
}
