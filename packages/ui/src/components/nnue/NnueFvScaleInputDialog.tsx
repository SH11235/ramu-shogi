import { type LayerStacksConfig, validateLayerStacks } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";
import { useId, useRef, useState } from "react";
import type { NnueSettings } from "../../hooks/useNnueStorage";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogBody,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "../alert-dialog";
import { Input } from "../input";
import { LayerStacksFields } from "./LayerStacksFields";
import { getLayerStacksErrorMessage } from "./nnueErrorMessage";

interface NnueFvScaleInputDialogProps {
    /** インポート対象のファイル名 */
    fileName: string;
    initialFvScale?: number;
    initialLayerStacks?: LayerStacksConfig;
    editing?: boolean;
    embeddedRouting?: boolean;
    requireLayerStacks?: boolean;
    retainDraftWhileSaving?: boolean;
    /** 見出しの下に出す案内（同じファイルが追加済み、など） */
    notice?: ReactNode;
    /** 閉じた後のフォーカスの行き先を決める */
    onCloseAutoFocus?: (event: Event) => void;
    /** 確定時のコールバック。`edited` には、開いたときの値から変えた項目だけが入る */
    onConfirm: (
        fvScale: number,
        displayName: string,
        layerStacks: LayerStacksConfig | undefined,
        edited: Partial<NnueSettings>,
    ) => void | Promise<void>;
    /** キャンセル時のコールバック */
    onCancel: () => void;
}

/** 振り分け方式・バケット数・係数は組で意味を持つので、どれか 1 つでも違えば全体を違うとみなす。 */
function isSameLayerStacks(a?: LayerStacksConfig, b?: LayerStacksConfig): boolean {
    return (
        a?.bucketMode === b?.bucketMode &&
        a?.progressBuckets === b?.progressBuckets &&
        a?.progressCoeffBase64 === b?.progressCoeffBase64
    );
}

/**
 * FV_SCALE と表示名の入力ダイアログ
 *
 * NNUE ファイルインポート時に FV_SCALE と表示名の入力を求める。
 * 親側で条件レンダリング（`{open && <NnueFvScaleInputDialog />}`）して使う。
 */
export function NnueFvScaleInputDialog({
    fileName,
    initialFvScale,
    initialLayerStacks,
    editing = false,
    embeddedRouting = false,
    requireLayerStacks = false,
    retainDraftWhileSaving = false,
    notice,
    onCloseAutoFocus,
    onConfirm,
    onCancel,
}: NnueFvScaleInputDialogProps): ReactElement {
    // FV_SCALE 入力
    const [value, setValue] = useState(initialFvScale?.toString() ?? "");
    const [layerStacks, setLayerStacks] = useState(
        embeddedRouting ? undefined : initialLayerStacks,
    );
    const [uploading, setUploading] = useState(false);
    const confirmPending = useRef(false);
    const [saving, setSaving] = useState(false);
    const draftBusy = retainDraftWhileSaving && saving;
    const DraftFields = retainDraftWhileSaving ? "fieldset" : "div";
    const [error, setError] = useState<string | null>(null);
    const reasonId = useId();

    // 表示名入力（マウント時にファイル名から自動生成）
    const [initialName] = useState(() => fileName.replace(/\.(nnue|bin)$/i, ""));
    const [displayName, setDisplayName] = useState(initialName);

    const handleValueChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const inputValue = e.target.value;
        // 空文字または整数のみ許可（小数点やアルファベットを除外）
        if (inputValue === "" || /^\d+$/.test(inputValue)) {
            setValue(inputValue);
            setError(null);
        }
    };

    const trimmedName = displayName.trim();
    const fvScale = Number(value);
    /** 決定できない理由（足りない項目・範囲の外の値） */
    const missingReason = ((): string | null => {
        if (trimmedName === "") return t("nnue.modelSettings.displayNameRequiredError");
        if (value === "") return t("nnue.modelSettings.fvScaleRequiredError");
        if (!Number.isInteger(fvScale) || fvScale < 1 || fvScale > 100)
            return t("nnue.modelSettings.fvScaleRangeError");
        if (requireLayerStacks && !layerStacks)
            return t("core.layerStacks.bucketModeRequiredError");
        try {
            if (layerStacks) validateLayerStacks(layerStacks);
        } catch (error) {
            return getLayerStacksErrorMessage(error);
        }
        return null;
    })();
    const handleConfirm = async () => {
        if (confirmPending.current || uploading) return;
        if (missingReason) {
            setError(missingReason);
            return;
        }
        confirmPending.current = true;
        setSaving(true);
        try {
            await onConfirm(fvScale, trimmedName, layerStacks, {
                ...(trimmedName !== initialName.trim() && { displayName: trimmedName }),
                ...(fvScale !== initialFvScale && { fvScale }),
                ...(!isSameLayerStacks(layerStacks, initialLayerStacks) && { layerStacks }),
            });
        } catch (error) {
            setError(getLayerStacksErrorMessage(error));
        } finally {
            confirmPending.current = false;
            setSaving(false);
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === "Enter") {
            e.preventDefault();
            void handleConfirm();
        }
    };

    return (
        <AlertDialog defaultOpen>
            <AlertDialogContent
                className="gap-3 p-5 sm:w-[min(600px,calc(100%-32px))] sm:p-6 landscape-phone:w-[min(760px,calc(100%-32px))] landscape-phone:gap-2 landscape-phone:p-4"
                aria-busy={draftBusy || undefined}
                onEscapeKeyDown={onCancel}
                onCloseAutoFocus={onCloseAutoFocus}
            >
                <AlertDialogHeader className="landscape-phone:flex-row landscape-phone:items-baseline landscape-phone:gap-4 landscape-phone:space-y-0">
                    <AlertDialogTitle className="shrink-0">
                        {editing
                            ? t("nnue.modelSettings.editTitle")
                            : t("nnue.modelSettings.createTitle")}
                    </AlertDialogTitle>
                    {/* 案内の中に同じ名前が入るので、案内を出すときは読み上げにだけ残す。 */}
                    <AlertDialogDescription
                        className={notice ? "sr-only" : "min-w-0 truncate"}
                        title={fileName}
                    >
                        {fileName}
                    </AlertDialogDescription>
                    {notice && (
                        <p
                            role="status"
                            className="min-w-0 text-sm font-medium text-wafuu-sumi landscape-phone:flex-1"
                        >
                            {notice}
                        </p>
                    )}
                </AlertDialogHeader>
                <AlertDialogBody>
                    <DraftFields
                        disabled={retainDraftWhileSaving ? draftBusy : undefined}
                        className="flex min-w-0 flex-col gap-3 sm:gap-4 landscape-phone:grid landscape-phone:grid-cols-2 landscape-phone:gap-5"
                    >
                        <div className="grid content-start grid-cols-[minmax(0,1fr)_8.5rem] gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] sm:gap-x-4 landscape-phone:grid-cols-[minmax(0,1fr)_8.5rem]">
                            {/* 表示名入力 */}
                            <div>
                                <label
                                    htmlFor="display-name-input"
                                    className="mb-1 block text-sm font-medium"
                                >
                                    {t("nnue.modelSettings.displayNameLabel")}
                                </label>
                                <Input
                                    id="display-name-input"
                                    type="text"
                                    value={displayName}
                                    onChange={(e) => {
                                        setDisplayName(e.target.value);
                                        setError(null);
                                    }}
                                    placeholder={t("nnue.modelSettings.displayNamePlaceholder")}
                                />
                            </div>

                            {/* FV_SCALE入力 */}
                            <div>
                                <label
                                    htmlFor="fv-scale-input"
                                    className="mb-1 block text-sm font-medium"
                                >
                                    FV_SCALE (1〜100)
                                </label>
                                <Input
                                    id="fv-scale-input"
                                    type="number"
                                    min={1}
                                    max={100}
                                    step={1}
                                    value={value}
                                    onChange={handleValueChange}
                                    onKeyDown={handleKeyDown}
                                    placeholder={t("nnue.modelSettings.fvScalePlaceholder")}
                                />
                            </div>
                            <p className="col-span-2 text-xs text-wafuu-sumi-light">
                                {t("nnue.modelSettings.fvScaleHint")}
                            </p>
                        </div>

                        {!embeddedRouting && (
                            <LayerStacksFields
                                value={layerStacks}
                                onChange={(next) => {
                                    setLayerStacks(next);
                                    setError(null);
                                }}
                                onLoadingChange={setUploading}
                                onError={setError}
                            />
                        )}
                    </DraftFields>
                </AlertDialogBody>
                <AlertDialogFooter className="grid grid-cols-2 items-center gap-3 sm:flex">
                    {/* 失敗の文と押せない理由は、出ても決定の行が動かないように 2 行分の場所を先に取る。 */}
                    <div className="col-span-2 min-h-8 text-xs leading-4 sm:flex sm:min-w-0 sm:flex-1 sm:items-center">
                        {error ? (
                            <p role="alert" className="text-destructive">
                                {error}
                            </p>
                        ) : (
                            <p id={reasonId} className="text-wafuu-sumi-light">
                                {!uploading && !saving && missingReason}
                            </p>
                        )}
                    </div>
                    <AlertDialogCancel onClick={onCancel}>
                        {t(draftBusy ? "common.closeButton" : "common.dismissButton")}
                    </AlertDialogCancel>
                    <AlertDialogAction
                        onClick={(event) => {
                            event.preventDefault();
                            void handleConfirm();
                        }}
                        disabled={saving || uploading || missingReason !== null}
                        aria-describedby={error ? undefined : reasonId}
                    >
                        {editing
                            ? t("nnue.modelSettings.saveButton")
                            : t("nnue.modelSettings.addButton")}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
