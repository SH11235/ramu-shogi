import {
    formatFileSize,
    inspectNnueHeader,
    type LayerStacksConfig,
    latestPresetMeta,
    NNUE_HEADER_SIZE,
    NnueError,
    type NnueMeta,
    type PresetConfig,
    type PresetWithStatus,
    requiresLayerStacks,
} from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { formatNumber, sentenceSeparator, t, tRich } from "@shogi/i18n";
import type { DragEvent, ReactElement, ReactNode } from "react";
import { Fragment, useEffect, useId, useRef, useState } from "react";
import { checkNnueHeader } from "../../adapters/nnue-header-check";
import { useNnueStorage } from "../../hooks/useNnueStorage";
import { usePresetManager } from "../../hooks/usePresetManager";
import { useNnueContextOptional } from "../../providers/NnueContext";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "../alert-dialog";
import { Button } from "../button";
import { choiceButtonVariants } from "../choice-group";
import { SECTION_TITLE_CLASS } from "../heading-styles";
import { NnueFvScaleInputDialog } from "../nnue/NnueFvScaleInputDialog";
import { getNnueErrorMessage } from "../nnue/nnueErrorMessage";
import { MatchNnueDownloadDialog } from "../shogi-match/components/MatchNnueDownloadDialog";
import { StableText } from "../stable-text";
import { AddedRow } from "./AddedRow";
import { DeleteModelDialog, type DeleteScope, type PendingDelete } from "./DeleteModelDialog";
import { FittedName } from "./FittedName";
import { formatLabel } from "./formatLabel";
import { LibraryStatus, type StatusText } from "./LibraryStatus";
import { NnueSpeedTable, useNnueSpeedBenchmark } from "./NnueSpeed";
import { PresetRow } from "./PresetRow";
import { shortenName } from "./shortenName";
import type { NnueAccountFile, NnueAccountStore, NnueSpeedSupport } from "./types";

interface NnueLibraryProps {
    /** 配布 AI の manifest.json の URL */
    manifestUrl?: string;
    /** 配布 AI のアイコンが無いときに使う画像 */
    fallbackIconUrl?: string;
    /** Web のログイン中だけ渡す、アカウントの保存先 */
    account?: NnueAccountStore;
    /** Desktop 用: ファイル選択ダイアログでパスを得る */
    onRequestFilePath?: () => Promise<string | null>;
    /** 途中で画面を閉じると結果が分からなくなる処理（追加・削除・アップロード）の途中かが変わったとき */
    onBusyChange?: (busy: boolean) => void;
    /** ダイアログの見出し。渡すと、押せない操作があるときの理由を同じ行の右に出す（出し入れで一覧は動かない） */
    heading?: ReactNode;
    /** この端末の AI を変えられない理由（対局中など）。指定時は設定と削除を止める */
    lockedReason?: string;
    /** 渡すと、端末にある AI の行にこの端末での速さ（NPS）を出し、測れるようにする */
    speed?: NnueSpeedSupport;
    /** 開いた理由など、下の行に出しておく案内。`onDismiss` を渡すと消せる */
    openNotice?: { text: string; onDismiss?: () => void };
    /** 追加・削除・アップロードの途中で、下の行に出しておく案内（ダイアログを閉じられない理由） */
    processingNotice?: string;
    /** 下の行の右端に置く操作（ダイアログの「閉じる」）。渡すと、この操作が動かないように行の高さを固定する */
    footerAction?: ReactNode;
    className?: string;
}

type PendingAdd =
    | { kind: "file"; file: File; header?: ReturnType<typeof inspectNnueHeader> }
    | { kind: "path"; path: string }
    | { kind: "account"; file: NnueAccountFile };

const ALLOWED_EXTENSIONS = [".nnue", ".bin"];

const SUPPORT_ISSUES_URL = "https://github.com/SH11235/rshogi/issues";
// GitHub のアカウントを持たない人も知らせられるように、X の窓口も並べる。
const SUPPORT_X_URL = "https://x.com/ramu_shogi";

/** 公開されている評価関数の例（FV_SCALE は配布元の公開値） */
const FREE_NNUE_RESOURCES = [
    {
        name: "AobaNNUE",
        fvScale: 40,
        downloadUrl: "https://github.com/yssaya/AobaNNUE/releases/tag/v1.1",
    },
];

function needsModelSettings(meta: NnueMeta): boolean {
    return Boolean(requiresLayerStacks(meta.format) && !meta.layerStacks);
}

function fileNameOf(pending: PendingAdd): string {
    if (pending.kind === "file") return pending.file.name;
    if (pending.kind === "path") return pending.path.split(/[/\\]/).pop() ?? pending.path;
    return pending.file.originalFilename;
}

/** 名前の入る知らせ。狭い幅では名前を縮めた文を見せる。 */
function namedText(name: string, format: (name: string) => string): StatusText {
    const short = shortenName(name, 12, 11);
    return { text: format(name), shortText: short === name ? undefined : format(short) };
}

/** 欄の幅が 960px 以上なら配布 AI と追加した AI を 2 列に並べ、未満なら切り替えて 1 つずつ出す。 */
const WIDE_ONLY_CLASS = "hidden @min-[960px]/library:block";
const HEADING_CLASS = cn("sr-only @min-[960px]/library:not-sr-only", SECTION_TITLE_CLASS);

type LibraryView = "presets" | "added";

/**
 * 対局の相手・研究の解析に使う AI（評価関数）の一覧と追加。
 * 配布 AI と、利用者が追加した AI（この端末・アカウント）を 1 つの画面で扱う。
 *
 * 高さの決まった縦並びの中に置く。送るのは一覧の中だけで、切り替えと「ファイルから追加」、下の知らせの行は
 * いつも見える。
 */
export function NnueLibrary({
    manifestUrl,
    fallbackIconUrl,
    account,
    onRequestFilePath,
    heading,
    lockedReason,
    onBusyChange,
    speed,
    openNotice,
    processingNotice,
    footerAction,
    className,
}: NnueLibraryProps): ReactElement {
    const {
        nnueList,
        error: storageError,
        importFromFile,
        importFromBlob,
        importFromPath,
        deleteNnue,
        updateSettings,
        clearError: clearStorageError,
        storageUsage,
        capabilities,
        loadBlob,
    } = useNnueStorage();
    const {
        presets,
        isLoading: isPresetsLoading,
        downloadingKey,
        downloadProgress,
        error: presetError,
        download: downloadPreset,
        cancelDownload: cancelPresetDownload,
        failedKey: failedPresetKey,
        clearError: clearPresetError,
        refresh: refreshPresets,
        isConfigured: isPresetConfigured,
        hasFetchedPresets,
        hasLoadedPresets,
    } = usePresetManager({ manifestUrl, autoFetch: Boolean(manifestUrl) });
    const validateNnueHeader = useNnueContextOptional()?.validateNnueHeader;

    const rootRef = useRef<HTMLElement>(null);
    const addedScrollRef = useRef<HTMLDivElement>(null);
    const addButtonRef = useRef<HTMLButtonElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const [view, setView] = useState<LibraryView>("presets");
    const [isDragOver, setIsDragOver] = useState(false);
    const [pendingAdd, setPendingAddState] = useState<PendingAdd | null>(null);
    // 追加の途中で利用者がダイアログを閉じたかを、追加が終わった時点で確かめるために持つ。
    const pendingAddRef = useRef<PendingAdd | null>(null);
    const setPendingAdd = (next: PendingAdd | null) => {
        pendingAddRef.current = next;
        setPendingAddState(next);
    };
    const [pendingUnknownFile, setPendingUnknownFile] = useState<File | null>(null);
    const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
    /** `duplicate` は、追加しようとしたファイルが既にあったので設定を開いた */
    const [editing, setEditing] = useState<{ meta: NnueMeta; duplicate: boolean } | null>(null);
    const [busyId, setBusyId] = useState<string | null>(null);
    const [notice, setNotice] = useState<(StatusText & { tone: "success" | "info" }) | null>(null);
    const [localError, setLocalError] = useState<StatusText | null>(null);

    // Desktop はファイルとして端末に置き、Web はブラウザの中（IndexedDB）に置く。
    const deviceLabel = capabilities?.supportsPathImport
        ? t("nnue.library.deviceLabel")
        : t("nnue.library.browserLabel");
    const canPickPath = Boolean(capabilities?.supportsPathImport && onRequestFilePath);
    const canPickFile = Boolean(capabilities?.supportsFileImport);
    const canAdd = canPickPath || canPickFile;
    // 途中で画面を閉じさせない処理。ダウンロードは画面の外で続き、開き直せば続きが見えるので含めない。
    const isProcessing = busyId !== null || account?.busyKey != null;
    const isBusy = isProcessing || downloadingKey !== null;
    const speedBenchmark = useNnueSpeedBenchmark(speed);
    // 測っている AI を消したり設定を変えたりしないよう、測っている間はほかの操作を止める。
    const controlsDisabled = isBusy || speedBenchmark.isRunning;
    const blockedReasonId = useId();
    /** 測れない理由。ボタンの title はタッチ操作では読めないので、画面にも出す。 */
    const measureBlockedReason = (() => {
        if (!speed?.createBenchmarkClient) return undefined;
        if (downloadingKey !== null) return t("nnue.library.downloadBusyMessage");
        if (isProcessing) return t("nnue.library.busyMessage");
        if (speedBenchmark.isRunning) return t("nnue.speed.benchmarkBusyHint");
        return speedBenchmark.isEngineBusy ? t("nnue.speed.engineBusyHint") : undefined;
    })();
    const blockedReason = lockedReason ?? measureBlockedReason;
    const blockedBy = blockedReason && blockedReasonId;
    const lockedBy = lockedReason && blockedBy;
    // 測るにはダウンロードが要る配布 AI。確かめてから落とし、終われば測る。
    const [pendingMeasure, setPendingMeasure] = useState<{
        preset: PresetConfig;
        downloading: boolean;
    } | null>(null);
    // 確かめている途中で画面を離れたら、待っている計測を終わらせる（resolve しないと計測が残る）。
    const pendingMeasureResolve = useRef<((meta: NnueMeta | undefined) => void) | null>(null);
    useEffect(
        () => () => {
            pendingMeasureResolve.current?.(undefined);
            pendingMeasureResolve.current = null;
        },
        [],
    );
    const settleMeasure = (meta: NnueMeta | undefined) => {
        pendingMeasureResolve.current?.(meta);
        pendingMeasureResolve.current = null;
        setPendingMeasure(null);
    };
    const speedTable = (
        name: string,
        contentHash: string,
        prepare: () => Promise<NnueMeta | undefined>,
    ) =>
        speed ? (
            <NnueSpeedTable
                name={name}
                contentHash={contentHash}
                prepare={prepare}
                support={speed}
                benchmark={speedBenchmark}
                blockedReason={blockedReason}
                blockedReasonId={blockedBy}
            />
        ) : null;
    // 端末に無い配布 AI は、測るときにダウンロードする（測りたい人にダウンロードを促す）。
    const presetSpeedTable = (preset: PresetWithStatus) => {
        // 旧版のファイルしか無いときは、旧版の値を最新版の値と見間違えないよう、端末に無いものとして扱う
        // （測るときに最新版をダウンロードする）。
        const localMeta =
            preset.status === "latest"
                ? latestPresetMeta(preset.localMetas, preset.config.presetKey)
                : null;
        const name = preset.config.displayName;
        if (localMeta) return speedTable(name, localMeta.contentHashSha256, async () => localMeta);
        return speedTable(
            name,
            preset.config.sha256,
            () =>
                new Promise((resolve) => {
                    pendingMeasureResolve.current = resolve;
                    setPendingMeasure({ preset: preset.config, downloading: false });
                }),
        );
    };

    useEffect(() => {
        onBusyChange?.(isProcessing);
    }, [isProcessing, onBusyChange]);

    // ダイアログを閉じた後のフォーカスの行き先。Trigger を使わずに開くダイアログは、自分では元へ戻さない。
    const focusTargetRef = useRef<() => HTMLElement | null>(() => null);
    const [pendingFocus, setPendingFocus] = useState<(() => HTMLElement | null) | null>(null);
    const openedFrom = (opener: HTMLElement | null) => {
        focusTargetRef.current = () => (opener?.isConnected ? opener : addButtonRef.current);
    };
    const handleCloseAutoFocus = (event: Event) => {
        event.preventDefault();
        setPendingFocus(() => focusTargetRef.current);
    };
    const hasDialog = Boolean(pendingAdd || editing || pendingDelete || pendingUnknownFile);
    useEffect(() => {
        // 行き先のボタンは、処理が終わるまで押せずフォーカスを受け取れない。
        if (!pendingFocus || controlsDisabled || hasDialog) return;
        setPendingFocus(null);
        const active = document.activeElement;
        const lost =
            !active ||
            active === document.body ||
            active.matches(
                ':disabled, [role="dialog"], [role="alertdialog"], [role="alertdialog"] *',
            );
        // 待っている間に利用者が別の所へ移っていれば、奪わない。
        if (lost) pendingFocus()?.focus();
    }, [pendingFocus, controlsDisabled, hasDialog]);

    /** 行の中のボタン（`data-row-action`）のうち、押せる最初のもの */
    const rowAction = (key: string | undefined, ...actions: string[]): HTMLElement | null => {
        const row = [
            ...(rootRef.current?.querySelectorAll<HTMLElement>("[data-nnue-row]") ?? []),
        ].find((element) => element.dataset.nnueRow === key);
        for (const action of actions) {
            const button = row?.querySelector<HTMLButtonElement>(
                `[data-row-action="${action}"]:not(:disabled)`,
            );
            if (button) return button;
        }
        return null;
    };

    // 配布一覧の取得が済むまでは、どの配布 AI が一覧から無くなったか分からない。
    const presetsSettled = !isPresetConfigured || hasFetchedPresets;
    const presetListFailed = isPresetConfigured && hasFetchedPresets && !hasLoadedPresets;
    // 配布一覧に無くなった（配布終了・manifest の取得失敗）配布 AI も、消せるように追加した AI と並べる。
    const addedMetas = nnueList.filter(
        (meta) =>
            meta.source !== "preset" ||
            (presetsSettled &&
                !presets.some((preset) => preset.config.presetKey === meta.presetKey)),
    );
    const accountFiles = account?.isAuthenticated ? account.files : [];
    // アップロードが済んでいないものは、アカウントにある扱いにしない（取り込めないため）。
    const accountFileOf = (meta: NnueMeta) =>
        accountFiles.find(
            (file) => file.status === "completed" && file.sha256Hex === meta.contentHashSha256,
        ) ?? null;
    const accountOnlyFiles = accountFiles.filter(
        (file) =>
            file.status !== "completed" ||
            !addedMetas.some((meta) => meta.contentHashSha256 === file.sha256Hex),
    );
    // 配布 AI と同じ中身のファイル。取り込むと配布 AI の設定を書き換えてしまうので、削除だけにする。
    const presetWithSameFile = (file: NnueAccountFile) =>
        nnueList.find(
            (meta) => meta.source === "preset" && meta.contentHashSha256 === file.sha256Hex,
        ) ?? null;
    const retryPresetList = async () => {
        await refreshPresets();
        // 「再試行」は読み込みの間に消えるので、出し直した「再試行」か、届いた一覧の最初のボタンへ移す。
        setPendingFocus(
            () => () =>
                rootRef.current?.querySelector<HTMLElement>(
                    "[data-list-retry], [data-nnue-row] button:not(:disabled)",
                ) ?? null,
        );
    };
    const totalSize = nnueList.reduce((sum, meta) => sum + meta.size, 0);

    const openFile = async (file: File) => {
        setBusyId("checking");
        try {
            let bytes: Uint8Array;
            try {
                bytes = new Uint8Array(await file.slice(0, NNUE_HEADER_SIZE).arrayBuffer());
            } catch {
                setPendingAdd({ kind: "file", file });
                return;
            }
            if (validateNnueHeader) {
                try {
                    await checkNnueHeader(validateNnueHeader, bytes, file.size);
                } catch (error) {
                    // 確かめる部品が使えないだけなら開く（形式は追加のときにもう一度確かめる）。
                    if (
                        error instanceof NnueError &&
                        (error.code === "NNUE_INCOMPATIBLE" || error.code === "NNUE_INVALID_FORMAT")
                    ) {
                        setLocalError({ text: error.message });
                        setPendingFocus(() => () => addButtonRef.current);
                        return;
                    }
                }
            }
            let header: ReturnType<typeof inspectNnueHeader> | undefined;
            try {
                header = inspectNnueHeader(bytes);
            } catch {
                header = undefined;
            }
            setPendingAdd({ kind: "file", file, header });
        } finally {
            setBusyId(null);
        }
    };

    const acceptFile = (file: File) => {
        setNotice(null);
        clearErrors();
        openedFrom(addButtonRef.current);
        const lowerName = file.name.toLowerCase();
        if (ALLOWED_EXTENSIONS.some((ext) => lowerName.endsWith(ext))) {
            void openFile(file);
        } else {
            setPendingUnknownFile(file);
        }
    };

    const startAdd = async () => {
        if (canPickPath && onRequestFilePath) {
            try {
                const path = await onRequestFilePath();
                if (path) {
                    setNotice(null);
                    clearErrors();
                    openedFrom(addButtonRef.current);
                    setPendingAdd({ kind: "path", path });
                }
            } catch {
                setNotice(null);
                setLocalError({ text: t("nnue.library.filePickerError") });
            }
            return;
        }
        inputRef.current?.click();
    };

    // React のイベントはポータルを越えて届く。設定ダイアログの係数ファイル欄へのドロップなどを、
    // AI の追加として受け取らないよう、DOM の上でこの一覧の中にあるときだけ扱う。
    const isOwnDragTarget = (event: DragEvent) =>
        event.currentTarget.contains(event.target as Node | null);
    const handleDragOver = (event: DragEvent) => {
        if (!canPickFile || isBusy || !isOwnDragTarget(event)) return;
        event.preventDefault();
        setIsDragOver(true);
    };
    const handleDrop = (event: DragEvent) => {
        if (!canPickFile || !isOwnDragTarget(event)) return;
        event.preventDefault();
        setIsDragOver(false);
        const file = event.dataTransfer.files[0];
        if (file && !isBusy) acceptFile(file);
    };

    const confirmAdd = async (
        fvScale: number,
        displayName: string,
        layerStacks?: LayerStacksConfig,
    ) => {
        const target = pendingAdd;
        if (!target || (target.kind === "file" && isBusy)) return;
        if (target.kind !== "file") setPendingAdd(null);
        setBusyId("adding");
        try {
            let meta: Awaited<ReturnType<typeof importFromFile>> | undefined;
            let dismissed = false;
            if (target.kind === "file") {
                meta = await importFromFile(target.file, fvScale, displayName, layerStacks);
                dismissed = pendingAddRef.current !== target;
                if (!dismissed) setPendingAdd(null);
            } else if (target.kind === "path") {
                meta = await importFromPath(target.path, fvScale, displayName, layerStacks);
            } else if (account) {
                const blob = await account.download(target.file.id);
                meta = await importFromBlob(
                    blob,
                    target.file.originalFilename,
                    fvScale,
                    displayName,
                    layerStacks,
                );
            }
            if (!meta) return;
            if (meta.alreadyExists && meta.source === "preset") {
                setNotice({
                    ...namedText(meta.displayName, (name) =>
                        t("nnue.library.duplicatePresetMessage", { name }),
                    ),
                    tone: "info",
                });
                return;
            }
            setView("added");
            if (!meta.alreadyExists) {
                if (addedScrollRef.current) addedScrollRef.current.scrollTop = 0;
                setNotice({
                    ...namedText(meta.displayName, (name) =>
                        t("nnue.library.addedMessage", { name }),
                    ),
                    tone: "success",
                });
            } else if (dismissed || lockedReason) {
                setNotice({
                    ...namedText(meta.displayName, (name) =>
                        t("nnue.library.duplicateFileMessage", { name }),
                    ),
                    tone: "info",
                });
            } else {
                setEditing({ meta, duplicate: true });
            }
        } catch (error) {
            // ブラウザではファイルとメタデータを一緒に保存するため、失敗後も同じ入力で再試行できる。
            if (target.kind === "file") {
                throw new Error(
                    error instanceof NnueError
                        ? getNnueErrorMessage(error)
                        : t("core.nnue.storageFailedError"),
                );
            }
            // 失敗の内容は useNnueStorage / account の error に出る
        } finally {
            setBusyId(null);
        }
    };

    const uploadToAccount = async (meta: NnueMeta) => {
        if (!account || !loadBlob) return;
        setNotice(null);
        setLocalError(null);
        // 大きなファイルの読み出し中も二重に押せないよう、読み出しの前から操作中にする。
        setBusyId(`upload:${meta.id}`);
        try {
            let blob: Blob;
            try {
                blob = await loadBlob(meta.id);
            } catch {
                setLocalError(
                    namedText(meta.displayName, (name) => t("nnue.library.readError", { name })),
                );
                return;
            }
            const file = new File([blob], meta.originalFileName);
            await account.upload(file, meta.id, meta.contentHashSha256);
            setNotice({
                ...namedText(meta.displayName, (name) =>
                    t("nnue.library.savedToAccountMessage", { name }),
                ),
                tone: "success",
            });
        } catch {
            // 失敗の内容は account.error に出る
        } finally {
            setBusyId(null);
            // 押したボタンは、保存できると消える。
            setPendingFocus(() => () => rowAction(meta.id, "upload", "settings"));
        }
    };

    const confirmDelete = async (scope: DeleteScope) => {
        const target = pendingDelete;
        setPendingDelete(null);
        if (!target) return;
        setNotice(null);
        let failed = true;
        const rowKey =
            target.kind === "preset"
                ? target.preset.config.presetKey
                : target.kind === "account"
                  ? target.file.id
                  : target.meta.id;
        const rowKeys = [
            ...addedMetas.map((meta) => meta.id),
            ...accountOnlyFiles.map((file) => file.id),
        ];
        const index = rowKeys.indexOf(rowKey);
        // 消した行の次の行、無ければ前の行へ移す。アカウントに残した AI は、別の行になって残る。
        const successors = [
            target.kind === "device" ? target.accountFile?.id : undefined,
            rowKeys[index + 1],
            index > 0 ? rowKeys[index - 1] : undefined,
        ];
        focusTargetRef.current = () => {
            if (failed) return rowAction(rowKey, "delete") ?? addButtonRef.current;
            if (target.kind === "preset") return rowAction(rowKey, "primary");
            for (const key of successors) {
                const next = rowAction(key, "settings", "use", "delete");
                if (next) return next;
            }
            return addButtonRef.current;
        };
        try {
            if (target.kind === "preset") {
                setBusyId(target.preset.config.presetKey);
                // 使う版を最後に消す。途中で失敗しても、残るのは古い版だけにならない。
                const { config, localMetas } = target.preset;
                const inUse = latestPresetMeta(localMetas, config.presetKey);
                const others = localMetas.filter((meta) => meta !== inUse);
                for (const meta of others) await deleteNnue(meta.id);
                if (inUse) await deleteNnue(inUse.id);
            } else if (target.kind === "account") {
                await account?.remove(target.file.id);
            } else {
                setBusyId(target.meta.id);
                await deleteNnue(target.meta.id);
                if (scope === "both" && target.accountFile) {
                    await account?.remove(target.accountFile.id);
                }
            }
            failed = false;
        } catch {
            // 失敗の内容は useNnueStorage / account の error に出る
        } finally {
            setBusyId(null);
        }
    };

    const clearErrors = () => {
        setLocalError(null);
        clearStorageError();
        clearPresetError();
        account?.clearError();
    };

    const renderAddedMeta = (meta: NnueMeta) => {
        const accountFile = accountFileOf(meta);
        const uploading = account?.busyKey === meta.id || busyId === `upload:${meta.id}`;
        const savedInBoth = t("nnue.library.storagePlacesLabel", {
            place: deviceLabel,
            additionalPlace: t("nnue.library.accountLabel"),
        });
        const place = accountFile
            ? savedInBoth
            : t("nnue.library.storagePlaceLabel", { place: deviceLabel });
        // ログイン中は、保存先とアカウントへの保存を 1 つの段にまとめる。
        const hasAccountLine = account?.isAuthenticated && meta.source !== "preset" && loadBlob;
        const canUpload =
            hasAccountLine &&
            !accountFiles.some(
                (file) => file.status !== "failed" && file.sha256Hex === meta.contentHashSha256,
            );
        return (
            <AddedRow
                key={meta.id}
                rowKey={meta.id}
                title={meta.displayName}
                details={[
                    formatLabel(meta.format) ?? t("nnue.library.unknownFormatLabel"),
                    formatFileSize(meta.size),
                    meta.fvScale ? `FV_SCALE ${meta.fvScale}` : null,
                    hasAccountLine ? null : place,
                ]}
                speedLine={
                    needsModelSettings(meta)
                        ? null
                        : speedTable(meta.displayName, meta.contentHashSha256, async () => meta)
                }
                accountLine={
                    hasAccountLine && (
                        // 押せる・途中・保存済みを同じ場所に重ね、保存しても並びを変えない。
                        <div className="grid items-center tabular-nums @min-[440px]/row:justify-items-end">
                            <Button
                                data-usage-action="nnue.upload_account"
                                data-row-action="upload"
                                size="sm"
                                variant="outline"
                                className={cn(
                                    "col-start-1 row-start-1 justify-self-start @min-[440px]/row:justify-self-end [@media(pointer:coarse)]:h-10",
                                    (uploading || !canUpload) && "invisible",
                                )}
                                aria-hidden={!canUpload || undefined}
                                disabled={controlsDisabled || !canUpload}
                                onClick={() => void uploadToAccount(meta)}
                            >
                                {t("nnue.library.saveToAccountButton")}
                            </Button>
                            <span className="col-start-1 row-start-1" aria-live="polite">
                                {uploading
                                    ? t("nnue.library.accountUploadProgressMessage", {
                                          percent: account.uploadProgress ?? 0,
                                      })
                                    : !canUpload && place}
                            </span>
                            {[
                                t("nnue.library.accountUploadProgressMessage", { percent: 100 }),
                                savedInBoth,
                            ]
                                .filter((label) => canUpload || label !== place)
                                .map((label) => (
                                    <span
                                        key={label}
                                        aria-hidden
                                        className="invisible col-start-1 row-start-1"
                                    >
                                        {label}
                                    </span>
                                ))}
                        </div>
                    )
                }
                warning={
                    needsModelSettings(meta)
                        ? t("nnue.library.setupRequiredMessage")
                        : meta.format
                          ? null
                          : t("nnue.library.compatibilityUnknownMessage")
                }
                busyLabel={busyId === meta.id ? t("nnue.library.deletingMessage") : null}
            >
                <Button
                    size="sm"
                    variant={needsModelSettings(meta) ? "default" : "outline"}
                    data-row-action="settings"
                    className="[@media(pointer:coarse)]:h-10"
                    disabled={controlsDisabled || Boolean(lockedReason)}
                    aria-describedby={lockedBy}
                    aria-label={t("nnue.library.modelSettingsButtonLabel", {
                        name: meta.displayName,
                    })}
                    onClick={(event) => {
                        openedFrom(event.currentTarget);
                        setEditing({ meta, duplicate: false });
                    }}
                >
                    {t("nnue.library.modelSettingsButton")}
                </Button>
                <Button
                    size="sm"
                    variant="ghost"
                    data-row-action="delete"
                    className="px-2 [@media(pointer:coarse)]:h-10"
                    disabled={controlsDisabled || Boolean(lockedReason)}
                    aria-describedby={lockedBy}
                    aria-label={t("nnue.library.deleteModelButtonLabel", {
                        name: meta.displayName,
                    })}
                    onClick={(event) => {
                        openedFrom(event.currentTarget);
                        setPendingDelete({ kind: "device", meta, accountFile });
                    }}
                >
                    {t("common.deleteButton")}
                </Button>
            </AddedRow>
        );
    };

    const renderAccountFile = (file: NnueAccountFile) => {
        const samePreset = presetWithSameFile(file);
        return (
            <AddedRow
                key={file.id}
                rowKey={file.id}
                title={file.originalFilename.replace(/\.(nnue|bin)$/i, "")}
                details={[
                    formatFileSize(file.sizeBytes),
                    t("nnue.library.storagePlaceLabel", { place: t("nnue.library.accountLabel") }),
                ]}
                warning={
                    file.status === "pending"
                        ? t("nnue.library.pendingUploadMessage")
                        : file.status === "failed"
                          ? t("nnue.library.interruptedUploadMessage")
                          : samePreset
                            ? t("nnue.library.duplicatePresetMessage", {
                                  name: samePreset.displayName,
                              })
                            : null
                }
                muted
                busyLabel={
                    account?.busyKey === file.id ? t("nnue.library.accountBusyMessage") : null
                }
                accountLine={
                    file.status === "completed" &&
                    !samePreset && (
                        <Button
                            size="sm"
                            variant="outline"
                            data-row-action="use"
                            className="[@media(pointer:coarse)]:h-10"
                            disabled={controlsDisabled}
                            onClick={(event) => {
                                openedFrom(event.currentTarget);
                                setPendingAdd({ kind: "account", file });
                            }}
                        >
                            {t("nnue.library.useOnDeviceButton", { deviceLabel })}
                        </Button>
                    )
                }
            >
                {file.status !== "pending" && (
                    <Button
                        size="sm"
                        variant="ghost"
                        data-row-action="delete"
                        className="px-2 [@media(pointer:coarse)]:h-10"
                        disabled={controlsDisabled}
                        aria-label={t("nnue.library.deleteAccountFileButtonLabel", {
                            name: file.originalFilename,
                        })}
                        onClick={(event) => {
                            openedFrom(event.currentTarget);
                            setPendingDelete({ kind: "account", file });
                        }}
                    >
                        {t("common.deleteButton")}
                    </Button>
                )}
            </AddedRow>
        );
    };

    // どの AI か分かるダウンロードの失敗は、その AI の行の中で知らせる（上に差し込むと一覧とボタンが
    // 下へずれ、押し直して消えると上へ戻る）。
    const failedRowKey =
        presetError &&
        failedPresetKey &&
        presets.some((preset) => preset.config.presetKey === failedPresetKey)
            ? failedPresetKey
            : null;
    // 追加・設定のダイアログが開いている間の失敗は、そのダイアログの中にだけ出す。
    const visibleStorageError = pendingAdd?.kind === "file" || editing ? null : storageError;
    const libraryErrors = [
        visibleStorageError,
        failedRowKey || presetListFailed ? null : presetError,
    ]
        .filter((error) => error !== null)
        .map(getNnueErrorMessage);
    const errors = [
        ...new Set([...libraryErrors, account?.error].filter((text) => text != null)),
    ].map((text): StatusText => ({ text }));
    if (localError) errors.push(localError);
    const progressLabel =
        busyId === "adding"
            ? t("nnue.library.importingMessage")
            : busyId === "checking"
              ? t("nnue.library.accountBusyMessage")
              : null;
    const progressNotice =
        [progressLabel, isProcessing && processingNotice]
            .filter(Boolean)
            .join(sentenceSeparator()) || null;
    const showsOpenNotice = !notice && !progressNotice && errors.length === 0;
    // 見出しの無い画面では、押せない理由を下の固定の行に出す（場所が決まっているので、出ても何も動かない）。
    const footerReason = heading ? undefined : blockedReason;
    const statusNotice = progressNotice
        ? { text: progressNotice, tone: "info" as const }
        : footerReason
          ? null
          : (notice ??
            (showsOpenNotice && openNotice
                ? { text: openNotice.text, tone: "info" as const }
                : null));
    const showPresets =
        isPresetConfigured && (presets.length > 0 || !presetsSettled || presetListFailed);
    const activeView = showPresets ? view : "added";
    const addedCount = addedMetas.length + accountOnlyFiles.length;
    // 取り直しのたびに出すと行が動くので、最初の取得の間だけ知らせる。
    const isAccountFirstLoading =
        account?.isAuthenticated && account.isLoading && account.files.length === 0;
    const panelClass = (panel: LibraryView) =>
        cn(
            "min-h-0 min-w-0 flex-col gap-1 @min-[960px]/library:flex",
            activeView === panel ? "flex" : "hidden",
        );

    return (
        <section
            ref={rootRef}
            aria-label={t("nnue.library.sectionLabel")}
            className={cn(
                "@container/library relative flex min-h-0 flex-1 flex-col gap-2",
                className,
            )}
            onDragOver={handleDragOver}
            onDragLeave={(event) => {
                if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                setIsDragOver(false);
            }}
            onDrop={handleDrop}
        >
            {heading && (
                <div className="flex min-h-8 shrink-0 items-center gap-3">
                    <div className="shrink-0">{heading}</div>
                    <p
                        id={blockedReasonId}
                        className="min-w-0 flex-1 text-balance text-xs leading-4 text-wafuu-sumi"
                    >
                        {blockedReason}
                    </p>
                </div>
            )}
            <div
                className={cn(
                    "flex shrink-0 items-center gap-2",
                    showPresets &&
                        "@min-[960px]/library:grid @min-[960px]/library:grid-cols-2 @min-[960px]/library:gap-8",
                )}
            >
                {showPresets && (
                    <>
                        <fieldset
                            aria-label={t("nnue.library.sectionLabel")}
                            className="flex min-w-0 flex-1 gap-1 @min-[960px]/library:hidden"
                        >
                            {(["presets", "added"] as const).map((panel) => (
                                <button
                                    key={panel}
                                    type="button"
                                    aria-pressed={activeView === panel}
                                    onClick={() => setView(panel)}
                                    className={cn(
                                        choiceButtonVariants({ selected: activeView === panel }),
                                        "h-10 min-w-0 flex-auto truncate px-1 text-sm sm:flex-none sm:px-4",
                                    )}
                                >
                                    {panel === "presets" ? (
                                        t("nnue.library.presetsHeading")
                                    ) : (
                                        <>
                                            {t("nnue.library.importedHeading")}{" "}
                                            <span className="tabular-nums">
                                                {formatNumber(addedCount)}
                                            </span>
                                        </>
                                    )}
                                </button>
                            ))}
                        </fieldset>
                        <h2
                            className={cn(
                                HEADING_CLASS,
                                activeView !== "presets" && "hidden @min-[960px]/library:block",
                            )}
                        >
                            {t("nnue.library.presetsHeading")}
                        </h2>
                    </>
                )}
                <div className={cn("flex shrink-0 items-center gap-3", !showPresets && "flex-1")}>
                    <h2
                        className={cn(
                            showPresets ? HEADING_CLASS : SECTION_TITLE_CLASS,
                            activeView !== "added" && "hidden @min-[960px]/library:block",
                        )}
                    >
                        {t("nnue.library.importedHeading")}
                    </h2>
                    {canAdd && (
                        <Button
                            ref={addButtonRef}
                            data-usage-action="nnue.add_file"
                            variant="outline"
                            className="ml-auto px-3"
                            aria-label={t("nnue.library.addFromFileButton")}
                            onClick={() => void startAdd()}
                            disabled={controlsDisabled}
                        >
                            <StableText
                                className="place-items-center"
                                shown={progressLabel ? "busy" : "add"}
                                options={{
                                    add: (
                                        <>
                                            <span className="@min-[400px]/library:hidden">
                                                {t("nnue.library.addFileShortButton")}
                                            </span>
                                            <span className="hidden @min-[400px]/library:inline">
                                                {t("nnue.library.addFromFileButton")}
                                            </span>
                                        </>
                                    ),
                                    busy: t("nnue.library.accountBusyMessage"),
                                }}
                            />
                        </Button>
                    )}
                </div>
            </div>

            <div
                className={cn(
                    "grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)]",
                    showPresets && "@min-[960px]/library:grid-cols-2 @min-[960px]/library:gap-8",
                )}
            >
                {showPresets && (
                    <div className={panelClass("presets")}>
                        <PanelNote className={WIDE_ONLY_CLASS}>
                            {t("nnue.library.presetDownloadHint", { deviceLabel })}
                        </PanelNote>
                        <div className={LIST_SCROLL_CLASS}>
                            {presets.length === 0 ? (
                                <div className="flex min-h-14 items-center gap-3 border-y border-border py-2 text-sm">
                                    {presetListFailed && !isPresetsLoading ? (
                                        <>
                                            <p
                                                role="alert"
                                                className="min-w-0 flex-1 text-destructive"
                                            >
                                                {t("nnue.library.presetListError")}
                                            </p>
                                            <Button
                                                variant="outline"
                                                data-list-retry
                                                onClick={() => void retryPresetList()}
                                            >
                                                {t("common.retryButton")}
                                            </Button>
                                        </>
                                    ) : (
                                        <p role="status" className="text-wafuu-sumi-light">
                                            {t("common.loadingMessage")}
                                        </p>
                                    )}
                                </div>
                            ) : (
                                <ul className={LIST_CLASS}>
                                    {presets.map((preset) => (
                                        <PresetRow
                                            key={preset.config.presetKey}
                                            preset={preset}
                                            fallbackIconUrl={fallbackIconUrl}
                                            progress={
                                                downloadingKey === preset.config.presetKey
                                                    ? (downloadProgress ?? {
                                                          targetKey: preset.config.presetKey,
                                                          loaded: 0,
                                                          total: preset.config.size,
                                                          phase: "downloading",
                                                      })
                                                    : null
                                            }
                                            disabled={controlsDisabled}
                                            locked={Boolean(lockedReason)}
                                            lockedReasonId={lockedBy}
                                            speedLine={presetSpeedTable(preset)}
                                            isDeleting={busyId === preset.config.presetKey}
                                            failure={
                                                failedRowKey === preset.config.presetKey
                                                    ? presetError
                                                    : null
                                            }
                                            onDownload={() => {
                                                setNotice(null);
                                                void downloadPreset(preset.config.presetKey);
                                            }}
                                            onStop={cancelPresetDownload}
                                            onDelete={(opener) => {
                                                openedFrom(opener);
                                                setPendingDelete({ kind: "preset", preset });
                                            }}
                                        />
                                    ))}
                                </ul>
                            )}
                        </div>
                    </div>
                )}
                <div className={panelClass("added")}>
                    {account && !account.isAuthenticated ? (
                        // ログインしているかを確かめる間は、場所だけ取る。
                        <PanelNote className={account.isLoading ? "invisible" : undefined}>
                            {tRich("nnue.library.localOnlyMessage", {
                                deviceLabel,
                                login: (chunks) => (
                                    <a
                                        key="login"
                                        href={account.loginHref}
                                        className="text-wafuu-ai underline underline-offset-2 hover:text-wafuu-ai-light"
                                    >
                                        {chunks}
                                    </a>
                                ),
                            })}
                        </PanelNote>
                    ) : (
                        // 2 列のとき、左右の一覧の上端を揃える。
                        showPresets && <PanelNote className={WIDE_ONLY_CLASS} />
                    )}
                    <div ref={addedScrollRef} className={LIST_SCROLL_CLASS}>
                        {addedCount === 0 ? (
                            canAdd &&
                            !isAccountFirstLoading && (
                                <EmptyAdded canDrop={canPickFile && !isCoarsePointer()} />
                            )
                        ) : (
                            <ul className={LIST_CLASS}>
                                {addedMetas.map(renderAddedMeta)}
                                {accountOnlyFiles.map(renderAccountFile)}
                            </ul>
                        )}
                        {isAccountFirstLoading && (
                            <p role="status" className="py-2 text-xs text-wafuu-sumi-light">
                                {t("nnue.library.accountLoadingMessage")}
                            </p>
                        )}
                    </div>
                </div>
            </div>

            <div className="flex shrink-0 items-center gap-3">
                <LibraryStatus
                    className={footerAction ? "h-16 landscape-phone:h-12" : undefined}
                    errors={errors}
                    notice={statusNotice}
                    reason={footerReason ? { id: blockedReasonId, text: footerReason } : undefined}
                    settled={presetsSettled}
                    onDismiss={
                        errors.length > 0 || (notice && !progressNotice)
                            ? () => {
                                  setNotice(null);
                                  clearErrors();
                              }
                            : showsOpenNotice
                              ? openNotice?.onDismiss
                              : undefined
                    }
                >
                    {storageUsage?.quota
                        ? t("nnue.library.storageWithQuotaLabel", {
                              deviceLabel,
                              size: formatFileSize(totalSize),
                              quota: formatFileSize(storageUsage.quota),
                          })
                        : t("nnue.library.storageLabel", {
                              deviceLabel,
                              size: formatFileSize(totalSize),
                          })}
                    {/* 狭いダイアログでは、高さの決まった行に入る分だけにする。 */}
                    <span
                        className={footerAction ? "hidden @min-[600px]/library:inline" : undefined}
                    >
                        {sentenceSeparator()}
                        {account && t("nnue.library.browserDataWarning")}
                        {account && sentenceSeparator()}
                        {tRich("nnue.library.supportMessage", {
                            issues: (chunks) => (
                                <a
                                    key="issues"
                                    href={SUPPORT_ISSUES_URL}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="underline underline-offset-2 hover:text-wafuu-sumi"
                                >
                                    {chunks}
                                </a>
                            ),
                            social: (chunks) => (
                                <a
                                    key="social"
                                    href={SUPPORT_X_URL}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="underline underline-offset-2 hover:text-wafuu-sumi"
                                >
                                    {chunks}
                                </a>
                            ),
                        })}
                    </span>
                </LibraryStatus>
                {footerAction}
            </div>

            {isDragOver && canAdd && (
                <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-md bg-background/85 text-sm font-medium text-wafuu-sumi ring-2 ring-wafuu-kin">
                    {t("nnue.library.dropMessage")}
                </div>
            )}

            <input
                ref={inputRef}
                type="file"
                className="hidden"
                accept=".nnue,.bin"
                onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file && !isBusy) acceptFile(file);
                    event.target.value = "";
                }}
            />

            {pendingAdd && (
                <NnueFvScaleInputDialog
                    fileName={fileNameOf(pendingAdd)}
                    embeddedRouting={
                        pendingAdd.kind === "file" && pendingAdd.header?.embeddedRouting
                    }
                    initialFvScale={
                        pendingAdd.kind === "file" ? pendingAdd.header?.fvScale : undefined
                    }
                    retainDraftWhileSaving={pendingAdd.kind === "file"}
                    onConfirm={confirmAdd}
                    onCancel={() => {
                        setPendingAdd(null);
                        // 中で出した失敗は、閉じたら一覧の側に出さない。閉じた後に決まる失敗は一覧に出す。
                        if (busyId !== "adding") clearStorageError();
                    }}
                    onCloseAutoFocus={handleCloseAutoFocus}
                />
            )}
            {editing && (
                <NnueFvScaleInputDialog
                    editing
                    notice={
                        editing.duplicate && (
                            <FittedName
                                name={editing.meta.displayName}
                                format={(name) => t("nnue.library.duplicateFileMessage", { name })}
                            />
                        )
                    }
                    requireLayerStacks={requiresLayerStacks(editing.meta.format)}
                    embeddedRouting={editing.meta.format?.embeddedRouting}
                    fileName={editing.meta.displayName}
                    initialFvScale={editing.meta.fvScale}
                    initialLayerStacks={editing.meta.layerStacks}
                    onCancel={() => {
                        setEditing(null);
                        clearStorageError();
                    }}
                    onCloseAutoFocus={handleCloseAutoFocus}
                    onConfirm={async (_fvScale, _displayName, _layerStacks, edited) => {
                        await updateSettings(editing.meta.id, edited);
                        setEditing(null);
                        setNotice({
                            text: capabilities?.supportsPathImport
                                ? t("nnue.library.settingsSavedNextSessionMessage")
                                : t("nnue.library.settingsSavedReloadMessage"),
                            tone: "success",
                        });
                    }}
                />
            )}
            {pendingUnknownFile && (
                <AlertDialog open onOpenChange={(open) => !open && setPendingUnknownFile(null)}>
                    <AlertDialogContent onCloseAutoFocus={handleCloseAutoFocus}>
                        <AlertDialogHeader>
                            <AlertDialogTitle>
                                {t("nnue.library.confirmUnknownFileTitle")}
                            </AlertDialogTitle>
                            <AlertDialogDescription>
                                {t("nnue.library.confirmUnknownFileMessage", {
                                    name: pendingUnknownFile.name,
                                })}
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>{t("common.dismissButton")}</AlertDialogCancel>
                            <AlertDialogAction
                                onClick={() => {
                                    void openFile(pendingUnknownFile);
                                    setPendingUnknownFile(null);
                                }}
                            >
                                {t("nnue.library.confirmAddButton")}
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
            )}
            <MatchNnueDownloadDialog
                purpose="speed"
                state={{
                    presets: pendingMeasure ? [pendingMeasure.preset] : [],
                    busy: pendingMeasure?.downloading ?? false,
                    progress: pendingMeasure?.downloading ? downloadProgress : null,
                    completedBytes: 0,
                    error: null,
                    cancel: () => settleMeasure(undefined),
                    stop: cancelPresetDownload,
                    download: async () => {
                        if (!pendingMeasure) return;
                        setNotice(null);
                        setPendingMeasure({ ...pendingMeasure, downloading: true });
                        let meta: NnueMeta | undefined;
                        try {
                            meta = await downloadPreset(pendingMeasure.preset.presetKey);
                        } finally {
                            settleMeasure(meta);
                        }
                    },
                }}
            />
            {pendingDelete && (
                <DeleteModelDialog
                    target={pendingDelete}
                    deviceLabel={deviceLabel}
                    onCancel={() => setPendingDelete(null)}
                    onConfirm={(scope) => void confirmDelete(scope)}
                    onCloseAutoFocus={handleCloseAutoFocus}
                />
            )}
        </section>
    );
}

const LIST_CLASS =
    "grid grid-cols-1 border-t border-border landscape-phone:grid-cols-2 landscape-phone:gap-x-6";
// 送る箱は端で切れるので、ボタンのフォーカスの枠の分を内側に取り、外側の余白で打ち消す。relative が無いと、中の
// sr-only などの絶対配置の要素が箱の外へ抜け、外側まで送れてしまう。
const LIST_SCROLL_CLASS = "relative -mx-1 min-h-0 flex-1 overflow-y-auto overscroll-contain px-1";

function isCoarsePointer(): boolean {
    return (
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(pointer: coarse)").matches
    );
}

function PanelNote({
    className,
    children,
}: {
    className?: string;
    children?: ReactNode;
}): ReactElement {
    return (
        <p className={cn("min-h-4 shrink-0 text-xs leading-4 text-wafuu-sumi-light", className)}>
            {children}
        </p>
    );
}

function EmptyAdded({ canDrop }: { canDrop: boolean }): ReactElement {
    return (
        <div className="flex flex-col gap-2 border-y border-border py-4 text-sm text-wafuu-sumi-light">
            <p>{canDrop ? t("nnue.library.dropHint") : t("nnue.library.fileTypesHint")}</p>
            <FreeResources />
        </div>
    );
}

function FreeResources(): ReactElement {
    return (
        <p className="text-xs text-wafuu-sumi-light">
            {tRich("nnue.library.freeResourcesLabel", {
                resources: () => (
                    <Fragment key="resources">
                        {FREE_NNUE_RESOURCES.map((resource, index) => (
                            <Fragment key={resource.name}>
                                {index > 0 && t("nnue.library.resourceSeparator")}
                                {tRich("nnue.library.freeResourceLink", {
                                    name: resource.name,
                                    fvScale: resource.fvScale,
                                    link: (chunks) => (
                                        <a
                                            key="link"
                                            href={resource.downloadUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="underline underline-offset-2 hover:text-wafuu-sumi"
                                        >
                                            {chunks}
                                        </a>
                                    ),
                                })}
                            </Fragment>
                        ))}
                    </Fragment>
                ),
            })}
        </p>
    );
}
