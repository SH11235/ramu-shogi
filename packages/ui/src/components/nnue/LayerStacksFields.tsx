import {
    encodeProgressCoefficients,
    type LayerStacksConfig,
    PROGRESS_COEFFICIENTS_SIZE,
} from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { useId, useState } from "react";
import { Input } from "../input";
import { NativeSelect } from "../native-select";
import { getLayerStacksErrorMessage } from "./nnueErrorMessage";

export function LayerStacksFields({
    value,
    onChange,
    onLoadingChange,
}: {
    value?: LayerStacksConfig;
    onChange: (value: LayerStacksConfig | undefined) => void;
    onLoadingChange?: (loading: boolean) => void;
}) {
    const id = useId();
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    return (
        <div className="flex flex-col gap-2">
            <label htmlFor={id} className="text-sm font-medium">
                {t("nnue.layerStacks.routingLabel")}
            </label>
            <NativeSelect
                id={id}
                className="text-sm"
                disabled={loading}
                value={value?.bucketMode ?? ""}
                onChange={(e) => {
                    setError(null);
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
            {(value?.bucketMode === "progresskpabs" ||
                value?.bucketMode === "progresskpabsq16") && (
                <>
                    <label htmlFor={`${id}-buckets`} className="text-sm">
                        {value.bucketMode === "progresskpabsq16"
                            ? t("nnue.layerStacks.q16BucketCountLabel")
                            : t("nnue.layerStacks.bucketCountLabel")}
                    </label>
                    {value.bucketMode === "progresskpabsq16" ? (
                        <NativeSelect
                            id={`${id}-buckets`}
                            className="text-sm"
                            disabled={loading}
                            value={value.progressBuckets ?? ""}
                            onChange={(e) =>
                                onChange({
                                    ...value,
                                    progressBuckets:
                                        e.target.value === "" ? undefined : Number(e.target.value),
                                })
                            }
                        >
                            <option value="">{t("nnue.layerStacks.bucketCountPlaceholder")}</option>
                            {[2, 4, 8, 16].map((count) => (
                                <option key={count} value={count}>
                                    {count}
                                </option>
                            ))}
                        </NativeSelect>
                    ) : (
                        <Input
                            id={`${id}-buckets`}
                            type="number"
                            min={1}
                            max={16}
                            disabled={loading}
                            value={value.progressBuckets ?? ""}
                            onChange={(e) =>
                                onChange({
                                    ...value,
                                    progressBuckets:
                                        e.target.value === "" ? undefined : Number(e.target.value),
                                })
                            }
                        />
                    )}
                    <label htmlFor={`${id}-coefficients`} className="text-sm">
                        {t("nnue.layerStacks.coefficientFileLabel")}
                    </label>
                    <Input
                        id={`${id}-coefficients`}
                        type="file"
                        disabled={loading}
                        onChange={async (e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            setError(null);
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
                                    value.bucketMode,
                                );
                                onChange({ ...value, progressCoeffBase64 });
                            } catch (error) {
                                setError(getLayerStacksErrorMessage(error));
                            } finally {
                                setLoading(false);
                                onLoadingChange?.(false);
                            }
                        }}
                    />
                    <span className="text-xs text-wafuu-sumi-light">
                        {loading
                            ? t("common.loadingEllipsisMessage")
                            : value.progressCoeffBase64
                              ? t("nnue.layerStacks.coefficientPresentLabel")
                              : t("nnue.layerStacks.coefficientMissingLabel")}
                    </span>
                </>
            )}
            {error && (
                <p role="alert" className="text-xs text-destructive">
                    {error}
                </p>
            )}
        </div>
    );
}
