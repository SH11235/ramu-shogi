/**
 * 棋譜を取り込んで研究ノートを作るフォーム（貼り付け・ファイルを落とす・ファイルを選ぶ）。
 *
 * 形式（CSA / KIF / SFEN、定跡の JSON、連続対局の JSONL）は自動で判別する。読んだ内容をどう保存するかは
 * 呼び出し側が決める。
 */

import { STUDY_HIRATE_SFEN } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { DragEvent, ReactElement } from "react";
import { useId, useRef, useState } from "react";
import { useUsageTracker } from "../../providers/UsageContext";
import { Button } from "../button";
import { KIFU_FILE_ACCEPT, MAX_KIFU_FILE_BYTES } from "../shogi-match/utils/kifuImport";
import { isStudyKifuRejection } from "./studyEntry";
import { studyErrorText } from "./studyErrorText";
import { parseKifuTextForStudy, type StudyKifuSource } from "./studyImport";

/** 研究ノートの取り込みで受け付ける拡張子（棋譜、定跡の JSON、連続対局の JSONL）。 */
const STUDY_FILE_ACCEPT = `${KIFU_FILE_ACCEPT},.json,.jsonl`;
/**
 * 連続対局の JSONL の大きさの上限。1 局に 200 KB 前後の探索の記録が付き、一度に取り込めるのは
 * 50 局までなので、それに見合う大きさにする。
 */
const MAX_JSON_FILE_BYTES = 16 * 1024 * 1024;

interface StudyImportFormProps {
    /** 取り込んだ棋譜で研究ノートを作る。失敗時は例外を投げると、その文言を表示する。 */
    onImport: (source: StudyKifuSource) => Promise<void>;
    /** 取り込んだ棋譜がどこに保存されるかの 1 行（画面の他の場所で伝えていないときに渡す）。 */
    storageNote?: string;
    /** フォームを開き直したときに引き継ぐ取り込み操作。 */
    activeOperation?: StudyImportOperation | null;
    /** 取り込みの開始と終了を呼び出し側へ知らせる。 */
    onOperationChange?: (operation: StudyImportOperation | null) => void;
    /**
     * 呼び出し側で、ほかの作り方の保存が進んでいる。フォームを閉じて開き直しても、その間は取り込ませない
     * （フォームの中の状態は開き直すと消えるので、呼び出し側が持つ）。
     */
    busy?: boolean;
    /**
     * 取り込めなかった理由を呼び出し側で持つとき（フォームを閉じて開き直しても理由を出すため）に渡す。
     * 渡さなければフォームの中で持つ。
     */
    error?: string | null;
    onErrorChange?: (error: string | null) => void;
    /** 貼り付けた棋譜で作るボタンの文言。 */
    submitLabel?: string;
    className?: string;
}

export type StudyImportOperation = "paste" | "pick" | "drop";

/** 文字だけのドラッグ（外から棋譜の文字を落とす・欄の中で動かす）は、貼り付けの欄の既定の動作に任せる。 */
function carriesFiles(event: DragEvent): boolean {
    return Array.from(event.dataTransfer.types).includes("Files");
}

/**
 * 取り込むファイルを読んで、研究ノートの元にする。大きすぎる・読めない・中身を断ったときは、利用者に見せる
 * 文言の例外を投げる（そのときだけ `onReadFailure` を呼ぶ）。
 */
async function readStudyKifuFile(file: File, onReadFailure: () => void): Promise<StudyKifuSource> {
    const maxBytes = /\.jsonl?$/i.test(file.name) ? MAX_JSON_FILE_BYTES : MAX_KIFU_FILE_BYTES;
    if (file.size > maxBytes) {
        onReadFailure();
        throw new Error(
            t("study.importForm.fileTooLargeError", { maxMegabytes: maxBytes / (1024 * 1024) }),
        );
    }
    let bytes: ArrayBuffer;
    try {
        bytes = await file.arrayBuffer();
    } catch {
        onReadFailure();
        throw new Error(t("study.importForm.fileReadError"));
    }
    try {
        return parseKifuTextForStudy(bytes, file.name);
    } catch (failure) {
        onReadFailure();
        throw failure;
    }
}

export function StudyImportForm({
    onImport,
    storageNote,
    activeOperation,
    onOperationChange,
    busy = false,
    error: errorProp,
    onErrorChange,
    submitLabel = t("study.importForm.submitButton"),
    className,
}: StudyImportFormProps): ReactElement {
    const [text, setText] = useState("");
    const track = useUsageTracker();
    const [ownError, setOwnError] = useState<string | null>(null);
    const error = errorProp !== undefined ? errorProp : ownError;
    const setError = (next: string | null): void => {
        setOwnError(next);
        onErrorChange?.(next);
    };
    const [ownOperation, setOperation] = useState<StudyImportOperation | null>(null);
    const operation = ownOperation ?? activeOperation ?? null;
    const isBusy = operation !== null || busy;
    const [isDragOver, setIsDragOver] = useState(false);
    const fileInputRef = useRef<HTMLInputElement | null>(null);

    // 同じ時点の連続の操作（2 回のドロップなど）でも 1 回だけにするため、state でなく ref で見る。
    const busyRef = useRef(false);
    const runExclusive = async (
        nextOperation: StudyImportOperation,
        task: () => Promise<void>,
    ): Promise<void> => {
        if (busyRef.current || isBusy) return;
        busyRef.current = true;
        setOperation(nextOperation);
        onOperationChange?.(nextOperation);
        setError(null);
        try {
            await task();
        } catch (failure) {
            if (isStudyKifuRejection(failure)) track("failure", { kind: "kifu_load" });
            setError(studyErrorText(failure, t("study.importForm.importError")));
        } finally {
            busyRef.current = false;
            setOperation(null);
            onOperationChange?.(null);
        }
    };

    // 棋譜を読めなかったとき・中身を断られたときだけ数える（保存や画面の移動の失敗は、棋譜の読み込みの失敗ではない）
    const readKifu = <T,>(read: () => T): T => {
        try {
            return read();
        } catch (failure) {
            track("failure", { kind: "kifu_load" });
            throw failure;
        }
    };

    const submit = (input: string, sourceName?: string): Promise<void> =>
        runExclusive("paste", () =>
            onImport(readKifu(() => parseKifuTextForStudy(input, sourceName))),
        );

    const readFile = (file: File, source: "pick" | "drop"): Promise<void> =>
        runExclusive(source, async () => {
            await onImport(
                await readStudyKifuFile(file, () => track("failure", { kind: "kifu_load" })),
            );
        });

    const dropFile = (event: DragEvent<HTMLFieldSetElement>): void => {
        if (!carriesFiles(event)) return;
        event.preventDefault();
        setIsDragOver(false);
        if (event.dataTransfer.files.length > 1) {
            setError(t("study.importForm.multipleFilesError"));
            return;
        }
        const file = event.dataTransfer.files[0];
        if (file) void readFile(file, "drop");
    };

    const emptyHintId = useId();
    const needsText = !isBusy && !text.trim();

    return (
        <form
            className={cn("flex flex-col gap-3", className)}
            onSubmit={(event) => {
                event.preventDefault();
                void submit(text);
            }}
        >
            {/* 貼り付けの欄にファイルを落としても読み込む。落とした時点で読む（貼り付けと違い、読む前に中身を直すことが無いので）。 */}
            <fieldset
                onDragEnter={(event) => {
                    if (!carriesFiles(event)) return;
                    event.preventDefault();
                    setIsDragOver(true);
                }}
                onDragOver={(event) => {
                    if (!carriesFiles(event)) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "copy";
                }}
                onDragLeave={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                        setIsDragOver(false);
                    }
                }}
                onDrop={dropFile}
                className="m-0 min-w-0 border-0 p-0"
            >
                <legend className="sr-only">{t("study.importForm.fileLabel")}</legend>
                <textarea
                    aria-label={t("study.importForm.textLabel")}
                    value={text}
                    onChange={(event) => {
                        setText(event.target.value);
                        setError(null);
                    }}
                    rows={5}
                    placeholder={t("study.importForm.placeholder")}
                    className={cn(
                        "w-full resize-y rounded-md border bg-background p-2 font-mono text-base text-wafuu-sumi placeholder:text-wafuu-sumi-light/70 transition-colors focus:outline-none focus:ring-2 focus:ring-ring md:text-sm",
                        isDragOver ? "border-wafuu-kin bg-wafuu-kin/10" : "border-border",
                    )}
                />
                <input
                    ref={fileInputRef}
                    type="file"
                    accept={STUDY_FILE_ACCEPT}
                    onChange={(event) => {
                        const input = event.target;
                        const file = input.files?.[0];
                        // 同じファイルを続けて選び直しても change が発火するよう、選択を消しておく。
                        input.value = "";
                        if (file) void readFile(file, "pick");
                    }}
                    className="sr-only"
                    aria-label={t("study.importForm.fileFormatsLabel", {
                        formats: STUDY_FILE_ACCEPT.split(",").join(" / "),
                    })}
                    tabIndex={-1}
                />
            </fieldset>
            {error && (
                <p role="alert" className="text-sm text-destructive">
                    {error}
                </p>
            )}
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
                <div className="flex flex-wrap gap-2">
                    <Button
                        type="submit"
                        disabled={isBusy || !text.trim()}
                        aria-describedby={needsText ? emptyHintId : undefined}
                    >
                        {operation === "paste" ? t("study.importForm.importingLabel") : submitLabel}
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        disabled={isBusy}
                        onClick={() => fileInputRef.current?.click()}
                    >
                        {operation === "pick" || operation === "drop"
                            ? t("study.importForm.importingLabel")
                            : t("study.importForm.chooseFileButton")}
                    </Button>
                </div>
                {/* 押せない理由を、押せるようになっても場所ごと残し、下の行が上下に動かないようにする。 */}
                <p
                    id={emptyHintId}
                    className={cn("text-xs text-wafuu-sumi-light", !needsText && "invisible")}
                >
                    {t("study.importForm.pasteToEnableHint")}
                </p>
            </div>
            {storageNote && <p className="text-xs text-wafuu-sumi-light">{storageNote}</p>}
        </form>
    );
}

/**
 * 棋譜なしで、平手の開始局面から研究ノートを作るボタン。盤で手を指して変化を足していく使い方の入口。
 */
export function StudyStartFromHirateButton({
    onImport,
    busy = false,
    className,
}: {
    onImport: (source: StudyKifuSource) => Promise<void>;
    busy?: boolean;
    className?: string;
}): ReactElement {
    const [error, setError] = useState<string | null>(null);
    const [isBusy, setIsBusy] = useState(false);
    const start = async (): Promise<void> => {
        if (isBusy || busy) return;
        setIsBusy(true);
        setError(null);
        try {
            await onImport({ kind: "moves", startSfen: STUDY_HIRATE_SFEN, moves: [] });
        } catch (failure) {
            setError(studyErrorText(failure, t("study.importForm.createError")));
        } finally {
            setIsBusy(false);
        }
    };
    return (
        <div className={cn("flex flex-col gap-1", className)}>
            <Button
                type="button"
                variant="outline"
                disabled={isBusy || busy}
                onClick={() => void start()}
            >
                {isBusy
                    ? t("study.importForm.creatingLabel")
                    : t("study.importForm.createFromStartButton")}
            </Button>
            {error && (
                <p role="alert" className="text-sm text-destructive">
                    {error}
                </p>
            )}
        </div>
    );
}

/** 定跡のファイル（JSON）を選んで研究ノートで開くボタン。研究ノートで開くものを選ぶ画面の「定跡のファイル」で使う。 */
export function StudyBookFilePicker({
    onImport,
    busy = false,
    className,
}: {
    onImport: (source: StudyKifuSource) => Promise<void>;
    busy?: boolean;
    className?: string;
}): ReactElement {
    const track = useUsageTracker();
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [isReading, setIsReading] = useState(false);
    const isBusy = isReading || busy;
    const hintId = useId();

    const readFile = async (file: File): Promise<void> => {
        if (isBusy) return;
        setIsReading(true);
        setError(null);
        try {
            await onImport(
                await readStudyKifuFile(file, () => track("failure", { kind: "kifu_load" })),
            );
        } catch (failure) {
            setError(studyErrorText(failure, t("study.importForm.importError")));
        } finally {
            setIsReading(false);
        }
    };

    return (
        <div className={cn("flex flex-col gap-2", className)}>
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
                <Button
                    type="button"
                    disabled={isBusy}
                    aria-describedby={hintId}
                    onClick={() => fileInputRef.current?.click()}
                    className="sm:self-start"
                >
                    {isReading
                        ? t("study.importForm.importingLabel")
                        : t("study.bookFilePicker.chooseButton")}
                </Button>
                <p id={hintId} className="text-xs text-wafuu-sumi-light">
                    {t("study.bookFilePicker.formatHint")}
                </p>
            </div>
            <input
                ref={fileInputRef}
                type="file"
                accept=".json"
                onChange={(event) => {
                    const input = event.target;
                    const file = input.files?.[0];
                    input.value = "";
                    if (file) void readFile(file);
                }}
                className="sr-only"
                aria-label={t("study.bookFilePicker.chooseButton")}
                tabIndex={-1}
            />
            {error && (
                <p role="alert" className="text-sm text-destructive">
                    {error}
                </p>
            )}
        </div>
    );
}
