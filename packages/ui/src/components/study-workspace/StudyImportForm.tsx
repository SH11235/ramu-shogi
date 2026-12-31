/**
 * 棋譜を取り込んで研究ノートを作るフォーム（貼り付け・ファイルを落とす・ファイルを選ぶ）。
 *
 * 形式（CSA / KIF / SFEN、定跡の JSON、連続対局の JSONL）は自動で判別する。読んだ内容をどう保存するかは
 * 呼び出し側が決める。
 */

import { STUDY_HIRATE_SFEN } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { DragEvent, FormEvent, ReactElement, ReactNode } from "react";
import { useId, useRef, useState } from "react";
import { useUsageTracker } from "../../providers/UsageContext";
import { Button } from "../button";
import { useIsMobile } from "../shogi-match/hooks/useMediaQuery";
import { KIFU_FILE_ACCEPT, MAX_KIFU_FILE_BYTES } from "../shogi-match/utils/kifuImport";
import { SteadyLabel } from "../steady-label";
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

export type StudyImportOperation = "paste" | "pick" | "drop";

/** 取り込みの操作と状態。画面に置くフォームと、重ねて開く取り込みで共通。 */
export interface StudyImportOptions {
    /** 取り込んだ棋譜で研究ノートを作る。失敗時は例外を投げると、その文言を表示する。 */
    onImport: (source: StudyKifuSource) => Promise<void>;
    /** 貼り付けた文を呼び出し側で持つとき（閉じて開き直しても残すため）に渡す。渡さなければ中で持つ。 */
    text?: string;
    onTextChange?: (text: string) => void;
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
}

interface StudyImportFormProps extends StudyImportOptions {
    /** 取り込んだ棋譜がどこに保存されるかの 1 行（画面の他の場所で伝えていないときに渡す）。 */
    storageNote?: string;
    /** 決定の操作の下に置く、ほかの作り方への入口。 */
    children?: ReactNode;
    className?: string;
}

/** 文字だけのドラッグ（外から棋譜の文字を落とす・欄の中で動かす）は、貼り付けの欄の既定の動作に任せる。 */
function carriesFiles(event: DragEvent): boolean {
    return Array.from(event.dataTransfer.types).includes("Files");
}

/** 取り込みの状態と操作。`StudyImportField` などの部品へそのまま渡す。 */
export function useStudyKifuImport({
    onImport,
    text: textProp,
    onTextChange,
    activeOperation,
    onOperationChange,
    busy = false,
    error: errorProp,
    onErrorChange,
}: StudyImportOptions) {
    const [ownText, setOwnText] = useState("");
    const text = textProp ?? ownText;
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
            const maxBytes = /\.jsonl?$/i.test(file.name)
                ? MAX_JSON_FILE_BYTES
                : MAX_KIFU_FILE_BYTES;
            if (file.size > maxBytes) {
                track("failure", { kind: "kifu_load" });
                throw new Error(
                    t("study.importForm.fileTooLargeError", {
                        maxMegabytes: maxBytes / (1024 * 1024),
                    }),
                );
            }
            let bytes: ArrayBuffer;
            try {
                bytes = await file.arrayBuffer();
            } catch {
                track("failure", { kind: "kifu_load" });
                throw new Error(t("study.importForm.fileReadError"));
            }
            await onImport(readKifu(() => parseKifuTextForStudy(bytes, file.name)));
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

    return {
        text,
        error,
        operation,
        isBusy,
        isDragOver,
        fileInputRef,
        hintId: useId(),
        needsText: !isBusy && !text.trim(),
        changeText: (next: string): void => {
            setOwnText(next);
            onTextChange?.(next);
            setError(null);
        },
        pickFile: (file: File): void => void readFile(file, "pick"),
        dropFile,
        setIsDragOver,
        submit: (event: FormEvent<HTMLFormElement>): void => {
            event.preventDefault();
            void submit(text);
        },
    };
}

type StudyKifuImport = ReturnType<typeof useStudyKifuImport>;

/** 棋譜を貼る欄。ファイルを落としても読み込む。 */
export function StudyImportField({
    control,
    className,
    textClassName,
}: {
    control: StudyKifuImport;
    className?: string;
    textClassName?: string;
}): ReactElement {
    const { setIsDragOver } = control;
    const isMobile = useIsMobile();
    return (
        // 落とした時点で読む（貼り付けと違い、読む前に中身を直すことが無いので）。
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
            onDrop={control.dropFile}
            className={cn("relative m-0 flex min-w-0 flex-col border-0 p-0", className)}
        >
            <legend className="sr-only">{t("study.importForm.fileLabel")}</legend>
            <textarea
                aria-label={t("study.importForm.textLabel")}
                value={control.text}
                onChange={(event) => control.changeText(event.target.value)}
                placeholder={t(
                    isMobile
                        ? "study.importForm.mobilePlaceholder"
                        : "study.importForm.placeholder",
                )}
                className={cn(
                    "w-full rounded-md border bg-background p-2 font-mono text-base text-wafuu-sumi placeholder:text-wafuu-sumi-light/70 transition-colors focus:outline-none focus:ring-2 focus:ring-ring md:text-sm",
                    control.isDragOver ? "border-wafuu-kin bg-wafuu-kin/10" : "border-border",
                    textClassName,
                )}
            />
            <input
                ref={control.fileInputRef}
                type="file"
                accept={STUDY_FILE_ACCEPT}
                onChange={(event) => {
                    const input = event.target;
                    const file = input.files?.[0];
                    // 同じファイルを続けて選び直しても change が発火するよう、選択を消しておく。
                    input.value = "";
                    if (file) control.pickFile(file);
                }}
                className="sr-only"
                aria-label={t("study.importForm.fileFormatsLabel", {
                    formats: STUDY_FILE_ACCEPT.split(",").join(" / "),
                })}
                tabIndex={-1}
            />
        </fieldset>
    );
}

export function StudyImportSubmitButton({
    control,
    label = t("study.importForm.submitButton"),
    form,
}: {
    control: StudyKifuImport;
    label?: string;
    /** フォームの外に置くときの、フォームの ID。 */
    form?: string;
}): ReactElement {
    return (
        <Button
            type="submit"
            form={form}
            disabled={control.isBusy || !control.text.trim()}
            aria-describedby={control.needsText ? control.hintId : undefined}
        >
            <SteadyLabel label={label}>
                {control.operation === "paste" && t("study.importForm.importingLabel")}
            </SteadyLabel>
        </Button>
    );
}

export function StudyImportFileButton({
    control,
    className,
}: {
    control: StudyKifuImport;
    className?: string;
}): ReactElement {
    return (
        <Button
            type="button"
            variant="outline"
            disabled={control.isBusy}
            onClick={() => control.fileInputRef.current?.click()}
            className={className}
        >
            <SteadyLabel label={t("study.importForm.chooseFileButton")}>
                {(control.operation === "pick" || control.operation === "drop") &&
                    t("study.importForm.importingLabel")}
            </SteadyLabel>
        </Button>
    );
}

/**
 * 取り込めなかった理由と、押せない理由を出す場所。どちらも無い間も 2 行分の高さを取り、出入りしても周りの操作を
 * 動かさない。
 */
export function StudyImportMessage({
    control,
    className,
}: {
    control: StudyKifuImport;
    className?: string;
}): ReactElement {
    const { error, needsText, hintId } = control;
    return (
        <div className={cn("relative min-h-8 text-xs text-wafuu-sumi-light", className)}>
            {error && (
                <p role="alert" title={error} className="line-clamp-2 text-destructive">
                    {error}
                </p>
            )}
            <p
                id={hintId}
                className={cn(
                    error
                        ? needsText
                            ? "sr-only"
                            : "hidden"
                        : cn("line-clamp-2", !needsText && "invisible"),
                )}
            >
                {t("study.importForm.pasteToEnableHint")}
            </p>
        </div>
    );
}

/** 画面の中に置く取り込みのフォーム。 */
export function StudyImportForm({
    storageNote,
    children,
    className,
    ...options
}: StudyImportFormProps): ReactElement {
    const control = useStudyKifuImport(options);
    return (
        <form
            className={cn(
                "flex flex-col gap-3 landscape-phone:grid landscape-phone:grid-cols-2",
                className,
            )}
            onSubmit={control.submit}
        >
            <StudyImportField
                control={control}
                textClassName="h-24 resize-y max-md:[@media(min-height:650px)]:h-40 max-md:[@media(min-height:700px)]:h-56 landscape-phone:h-full landscape-phone:resize-none md:h-32"
            />
            <div className="flex min-w-0 flex-col gap-3">
                <div className="flex flex-col gap-1">
                    <div className="flex flex-wrap gap-2">
                        <StudyImportSubmitButton control={control} />
                        <StudyImportFileButton control={control} />
                    </div>
                    <StudyImportMessage control={control} />
                </div>
                {children}
                {storageNote && <p className="text-xs text-wafuu-sumi-light">{storageNote}</p>}
            </div>
        </form>
    );
}

/**
 * 棋譜なしで、平手の開始局面から研究ノートを作るボタン。盤で手を指して変化を足していく使い方の入口。
 */
export function StudyStartFromHirateButton({
    onImport,
    onErrorChange,
    busy = false,
    shortOnNarrow = false,
    className,
}: {
    onImport: (source: StudyKifuSource) => Promise<void>;
    /** 作れなかった理由。ボタンの近くに差し込むと下の操作が動くので、出す場所は呼び出し側が決める。 */
    onErrorChange: (error: string | null) => void;
    busy?: boolean;
    /** 幅 1024px 未満では短い文言にする（ほかの作り方のボタンと 1 行に並べるとき）。 */
    shortOnNarrow?: boolean;
    className?: string;
}): ReactElement {
    const label = t("study.importForm.createFromStartButton");
    const [isBusy, setIsBusy] = useState(false);
    const start = async (): Promise<void> => {
        if (isBusy || busy) return;
        setIsBusy(true);
        onErrorChange(null);
        try {
            await onImport({ kind: "moves", startSfen: STUDY_HIRATE_SFEN, moves: [] });
        } catch (failure) {
            onErrorChange(studyErrorText(failure, t("study.importForm.createError")));
        } finally {
            setIsBusy(false);
        }
    };
    return (
        <Button
            type="button"
            variant="outline"
            disabled={isBusy || busy}
            onClick={() => void start()}
            aria-label={shortOnNarrow && !isBusy ? label : undefined}
            className={className}
        >
            {shortOnNarrow && (
                <span className="lg:hidden">
                    <SteadyLabel label={t("study.importForm.createFromStartShortButton")}>
                        {isBusy && t("study.importForm.creatingLabel")}
                    </SteadyLabel>
                </span>
            )}
            <span className={shortOnNarrow ? "max-lg:hidden" : undefined}>
                <SteadyLabel label={label}>
                    {isBusy && t("study.importForm.creatingLabel")}
                </SteadyLabel>
            </span>
        </Button>
    );
}
