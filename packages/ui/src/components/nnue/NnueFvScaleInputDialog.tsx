import { type LayerStacksConfig, validateLayerStacks } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { useRef, useState } from "react";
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
    notice?: string;
    /** 閉じた後のフォーカスの行き先を決める */
    onCloseAutoFocus?: (event: Event) => void;
    /** 確定時のコールバック */
    onConfirm: (
        fvScale: number,
        displayName: string,
        layerStacks?: LayerStacksConfig,
    ) => void | Promise<void>;
    /** キャンセル時のコールバック */
    onCancel: () => void;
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

    // 表示名入力（マウント時にファイル名から自動生成）
    const [displayName, setDisplayName] = useState(() => fileName.replace(/\.(nnue|bin)$/i, ""));

    const handleValueChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const inputValue = e.target.value;
        // 空文字または整数のみ許可（小数点やアルファベットを除外）
        if (inputValue === "" || /^\d+$/.test(inputValue)) {
            setValue(inputValue);
            setError(null);
        }
    };

    const handleConfirm = async () => {
        if (confirmPending.current || uploading) return;
        if (requireLayerStacks && !layerStacks) return;
        // 表示名のバリデーション
        const trimmedName = displayName.trim();
        if (trimmedName === "") {
            setError(t("nnue.modelSettings.displayNameRequiredError"));
            return;
        }

        // FV_SCALE のバリデーション
        const num = Number(value);
        if (value === "" || Number.isNaN(num)) {
            setError(t("nnue.modelSettings.fvScaleRequiredError"));
            return;
        }
        if (!Number.isInteger(num) || num < 1 || num > 100) {
            setError(t("nnue.modelSettings.fvScaleRangeError"));
            return;
        }

        try {
            if (layerStacks) validateLayerStacks(layerStacks);
        } catch (error) {
            setError(getLayerStacksErrorMessage(error));
            return;
        }
        confirmPending.current = true;
        setSaving(true);
        try {
            await onConfirm(num, trimmedName, layerStacks);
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

    // インポートボタンの有効/無効判定
    const canConfirm = (() => {
        if (saving || uploading || (requireLayerStacks && !layerStacks)) return false;
        const trimmedName = displayName.trim();
        if (trimmedName === "") return false;
        const num = Number(value);
        if (value === "" || Number.isNaN(num)) return false;
        if (!Number.isInteger(num) || num < 1 || num > 100) return false;
        try {
            if (layerStacks) validateLayerStacks(layerStacks);
        } catch {
            return false;
        }
        return true;
    })();

    return (
        <AlertDialog defaultOpen>
            <AlertDialogContent
                className="gap-3 p-5 sm:w-[min(600px,calc(100%-32px))] sm:p-6"
                aria-busy={draftBusy || undefined}
                onEscapeKeyDown={onCancel}
                onCloseAutoFocus={onCloseAutoFocus}
            >
                <AlertDialogHeader>
                    <AlertDialogTitle>
                        {editing
                            ? t("nnue.modelSettings.editTitle")
                            : t("nnue.modelSettings.createTitle")}
                    </AlertDialogTitle>
                    <AlertDialogDescription className="truncate" title={fileName}>
                        {fileName}
                    </AlertDialogDescription>
                    {notice && (
                        <p role="status" className="text-sm font-medium text-wafuu-sumi">
                            {notice}
                        </p>
                    )}
                </AlertDialogHeader>
                <AlertDialogBody>
                    <DraftFields
                        disabled={retainDraftWhileSaving ? draftBusy : undefined}
                        className="flex min-w-0 flex-col gap-4"
                    >
                        <div className="grid grid-cols-[minmax(0,1fr)_8.5rem] gap-x-3 gap-y-4 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] sm:gap-x-4">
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
                            <p className="col-span-2 -mt-3 text-xs text-wafuu-sumi-light">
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
                {/* 失敗の文は、出ても決定の行が動かないように 2 行分の場所を先に取る。 */}
                <div className="min-h-8 text-xs leading-4 text-destructive">
                    {error && <p role="alert">{error}</p>}
                </div>
                <AlertDialogFooter className="grid grid-cols-2 gap-3 sm:flex">
                    <AlertDialogCancel onClick={onCancel}>
                        {t(draftBusy ? "common.closeButton" : "common.dismissButton")}
                    </AlertDialogCancel>
                    <AlertDialogAction
                        onClick={(event) => {
                            event.preventDefault();
                            void handleConfirm();
                        }}
                        disabled={!canConfirm}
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
