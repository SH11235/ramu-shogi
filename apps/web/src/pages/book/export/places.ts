import { type ExportFailure, failureView } from "./failure";

/** 新しい定跡を作る場所。`save` は、足した手を保存して続きを PC で行う。 */
export type ExportPlace = "browser" | "command" | "save";

export interface PlaceConditions {
    /** 指で使う端末。道具のコマンドを実行できない。 */
    handheld: boolean;
    /** 見本の定跡。元のファイルが手元に無いので、コマンドに渡せない。 */
    sample: boolean;
    addedMoves: number;
    /** いまの条件で、このブラウザでは作れない理由。 */
    failure: ExportFailure | null;
    /** 利用者が選んだ場所。 */
    chosen: ExportPlace | null;
}

export interface PlaceChoice {
    /** 選べるように並べるもの。 */
    places: ExportPlace[];
    /** 下端に出す操作。並べていない `save` のこともある。 */
    selected: ExportPlace;
    /** このブラウザの行を選べるか。端末のメモリは空けば足りることがあるので、選び直して試せる。 */
    browserEnabled: boolean;
}

export function choosePlace({
    handheld,
    sample,
    addedMoves,
    failure,
    chosen,
}: PlaceConditions): PlaceChoice {
    const stuck = failure !== null && failureView(failure).recovery === "elsewhere";
    const browserEnabled = !stuck || failure.code === "tooLittleMemory";
    const saves = addedMoves > 0 && (handheld || (sample && stuck));
    const other: ExportPlace | null = saves ? "save" : sample ? null : "command";
    // PC では、足した手を保存しておくだけになる。続きをする別の場所のようには見せない。
    const listed = other !== null && (other !== "save" || handheld);
    const places: ExportPlace[] = listed ? ["browser", other] : ["browser"];
    const usable = (place: ExportPlace) =>
        places.includes(place) && (place !== "browser" || browserEnabled);
    const selected =
        chosen && usable(chosen) ? chosen : stuck && other ? other : ("browser" as const);
    return { places, selected, browserEnabled };
}
