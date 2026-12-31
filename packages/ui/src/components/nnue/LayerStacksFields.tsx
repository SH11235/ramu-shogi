import {
    encodeProgressCoefficients,
    type LayerStacksConfig,
    PROGRESS_COEFFICIENTS_SIZE,
} from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { useId, useState } from "react";
import { Input } from "../input";
import { NativeSelect } from "../native-select";
import { getLayerStacksErrorMessage } from "./nnueErrorMessage";

export function LayerStacksFields({
    value,
    onChange,
    onLoadingChange,
    onError,
}: {
    value?: LayerStacksConfig;
    onChange: (value: LayerStacksConfig | undefined) => void;
    onLoadingChange?: (loading: boolean) => void;
    /** 係数ファイルを読めなかった理由。選び直すと null で呼ぶ */
    onError: (message: string | null) => void;
}) {
    const id = useId();
    const [loading, setLoading] = useState(false);
    const progress =
        value?.bucketMode === "progresskpabs" || value?.bucketMode === "progresskpabsq16"
            ? value
            : null;
    return (
        <div className="flex flex-col gap-1">
            <label htmlFor={id} className="text-sm font-medium">
                {t("nnue.layerStacks.routingLabel")}
            </label>
            <NativeSelect
                id={id}
                className="h-10 text-sm"
                disabled={loading}
                value={value?.bucketMode ?? ""}
                onChange={(e) => {
                    onError(null);
                    onChange(
                        e.target.value === "kingrank9"
                            ? { bucketMode: "kingrank9" }
                            : e.target.value === "progresskpabs"
                              ? { bucketMode: "progresskpabs" }
                              : e.target.value === "progresskpabsq16"
                                ? { bucketMode: "progresskpabsq16" }
                                : undefined,
                    );
                }}
            >
                <option value="">{t("nnue.layerStacks.unsetOptionLabel")}</option>
                <option value="kingrank9">{t("nnue.layerStacks.kingRankOptionLabel")}</option>
                <option value="progresskpabs">
                    {t("nnue.layerStacks.floatProgressOptionLabel")}
                </option>
                <option value="progresskpabsq16">
                    {t("nnue.layerStacks.q16ProgressOptionLabel")}
                </option>
            </NativeSelect>
            {/* 選び方の案内と、進行度の方式でだけ使う欄は、同じ場所に重ねる。選び直しても決定の行を動かさず、
                案内を読む必要のなくなった後の高さを欄に使う。 */}
            <div className="grid">
                <p
                    className={cn(
                        "col-start-1 row-start-1 text-xs text-wafuu-sumi-light",
                        progress && "invisible",
                    )}
                >
                    {t("nnue.layerStacks.routingHint")}
                </p>
                <div
                    aria-hidden={progress === null || undefined}
                    className={cn(
                        "col-start-1 row-start-1 grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-3 gap-y-1",
                        progress === null && "invisible",
                    )}
                >
                    <div className="flex flex-col justify-between gap-1">
                        <label htmlFor={`${id}-buckets`} className="text-xs">
                            {progress?.bucketMode === "progresskpabs"
                                ? t("nnue.layerStacks.bucketCountLabel")
                                : t("nnue.layerStacks.q16BucketCountLabel")}
                        </label>
                        {progress?.bucketMode === "progresskpabs" ? (
                            <Input
                                id={`${id}-buckets`}
                                type="number"
                                min={1}
                                max={16}
                                disabled={loading}
                                value={progress.progressBuckets ?? ""}
                                onChange={(e) =>
                                    onChange({
                                        ...progress,
                                        progressBuckets:
                                            e.target.value === ""
                                                ? undefined
                                                : Number(e.target.value),
                                    })
                                }
                            />
                        ) : (
                            <NativeSelect
                                id={`${id}-buckets`}
                                className="h-10 pl-2 pr-8 text-sm sm:pl-3"
                                disabled={loading || progress === null}
                                value={progress?.progressBuckets ?? ""}
                                onChange={(e) => {
                                    if (!progress) return;
                                    onChange({
                                        ...progress,
                                        progressBuckets:
                                            e.target.value === ""
                                                ? undefined
                                                : Number(e.target.value),
                                    });
                                }}
                            >
                                <option value="">
                                    {t("nnue.layerStacks.bucketCountPlaceholder")}
                                </option>
                                {[2, 4, 8, 16].map((count) => (
                                    <option key={count} value={count}>
                                        {count}
                                    </option>
                                ))}
                            </NativeSelect>
                        )}
                    </div>
                    <div className="flex flex-col justify-between gap-1">
                        <label htmlFor={`${id}-coefficients`} className="text-xs">
                            {t("nnue.layerStacks.coefficientFileLabel")}
                        </label>
                        <Input
                            // 方式を変えると係数は消える。欄にファイル名が残ると、同じファイルを選び直しても
                            // ブラウザが change を出さず、読み込めなくなるので、欄も作り直して空に戻す。
                            key={progress?.bucketMode}
                            id={`${id}-coefficients`}
                            type="file"
                            disabled={loading || progress === null}
                            onChange={async (e) => {
                                const input = e.currentTarget;
                                const file = input.files?.[0];
                                if (!file || !progress) return;
                                onError(null);
                                setLoading(true);
                                onLoadingChange?.(true);
                                try {
                                    if (file.size !== PROGRESS_COEFFICIENTS_SIZE)
                                        throw new Error(
                                            t("nnue.layerStacks.coefficientSizeError", {
                                                count: PROGRESS_COEFFICIENTS_SIZE,
                                            }),
                                        );
                                    const progressCoeffBase64 = encodeProgressCoefficients(
                                        new Uint8Array(await file.arrayBuffer()),
                                        progress.bucketMode,
                                    );
                                    onChange({ ...progress, progressCoeffBase64 });
                                } catch (error) {
                                    // 選び直したものを使っていると思い違えないよう、前の係数も外す（係数の要る設定では、
                                    // 読めるファイルを選び直すまで決定できない）。
                                    input.value = "";
                                    onChange({ ...progress, progressCoeffBase64: undefined });
                                    onError(getLayerStacksErrorMessage(error));
                                } finally {
                                    setLoading(false);
                                    onLoadingChange?.(false);
                                }
                            }}
                        />
                    </div>
                    <span className="col-start-2 text-xs text-wafuu-sumi-light">
                        {loading
                            ? t("common.loadingEllipsisMessage")
                            : progress?.progressCoeffBase64
                              ? t("nnue.layerStacks.coefficientPresentLabel")
                              : t("nnue.layerStacks.coefficientMissingLabel")}
                    </span>
                </div>
            </div>
        </div>
    );
}
