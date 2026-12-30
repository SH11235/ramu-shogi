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
        <div className="flex flex-col gap-2">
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
            <p className="text-xs text-wafuu-sumi-light">{t("nnue.layerStacks.routingHint")}</p>
            {/* 進行度の方式でだけ使う。ほかの方式でも場所は取っておき、選び直しても決定の行を動かさない。 */}
            <div
                aria-hidden={progress === null || undefined}
                className={cn(
                    "grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]",
                    progress === null && "invisible",
                )}
            >
                <div className="flex flex-col justify-between gap-1">
                    <label htmlFor={`${id}-buckets`} className="text-sm">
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
                                        e.target.value === "" ? undefined : Number(e.target.value),
                                })
                            }
                        />
                    ) : (
                        <NativeSelect
                            id={`${id}-buckets`}
                            className="h-10 text-sm"
                            disabled={loading || progress === null}
                            value={progress?.progressBuckets ?? ""}
                            onChange={(e) => {
                                if (!progress) return;
                                onChange({
                                    ...progress,
                                    progressBuckets:
                                        e.target.value === "" ? undefined : Number(e.target.value),
                                });
                            }}
                        >
                            <option value="">{t("nnue.layerStacks.bucketCountPlaceholder")}</option>
                            {[2, 4, 8, 16].map((count) => (
                                <option key={count} value={count}>
                                    {count}
                                </option>
                            ))}
                        </NativeSelect>
                    )}
                </div>
                <div className="flex flex-col justify-between gap-1">
                    <label htmlFor={`${id}-coefficients`} className="text-sm">
                        {t("nnue.layerStacks.coefficientFileLabel")}
                    </label>
                    <Input
                        id={`${id}-coefficients`}
                        type="file"
                        disabled={loading || progress === null}
                        onChange={async (e) => {
                            const file = e.target.files?.[0];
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
                                onError(getLayerStacksErrorMessage(error));
                            } finally {
                                setLoading(false);
                                onLoadingChange?.(false);
                            }
                        }}
                    />
                </div>
                <span className="text-xs text-wafuu-sumi-light sm:col-start-2">
                    {loading
                        ? t("common.loadingEllipsisMessage")
                        : progress?.progressCoeffBase64
                          ? t("nnue.layerStacks.coefficientPresentLabel")
                          : t("nnue.layerStacks.coefficientMissingLabel")}
                </span>
            </div>
        </div>
    );
}
