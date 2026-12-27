import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { useClipboardCopy } from "@shogi/ui/hooks/useClipboardCopy";
import { Button } from "@shogi/ui/primitives/button";
import { type ReactNode, useRef } from "react";
import { TEXT_LINK_CLASS } from "../textLink";
import { INSTALL_COMMAND, mergeCommand } from "./command";
import { saveFailureText } from "./saveFailure";
import type { AddedFile } from "./useAddedFile";

/** 道具は配布物に無く、リポジトリから作る。その手順の書いてある所。 */
const SOURCE_URL = "https://github.com/SH11235/rshogi#ツールを使う";

interface StepProps {
    title: string;
    note?: ReactNode;
    action: ReactNode;
    children?: ReactNode;
}

function Step({ title, note, action, children }: StepProps) {
    return (
        <li className="border-b border-border py-2 pl-1">
            <div className="flex min-h-10 items-center justify-between gap-3">
                <span className="flex min-w-0 flex-wrap items-baseline gap-x-3">
                    <span>{title}</span>
                    {note}
                </span>
                {action}
            </div>
            {children}
        </li>
    );
}

/** 1 行のコマンドと、写すボタン。 */
function CommandStep({ title, note, command }: { title: string; note: string; command: string }) {
    const text = useRef<HTMLElement>(null);
    const { result, copy } = useClipboardCopy();

    /** 書き込みを断られたら、手で写せるように全部を選んだ状態にする。 */
    function selectAll() {
        if (text.current) getSelection()?.selectAllChildren(text.current);
    }

    return (
        <Step
            title={title}
            note={<span className="text-xs text-wafuu-sumi-light">{note}</span>}
            action={
                <Button
                    variant="outline"
                    aria-live="polite"
                    onClick={() => void copy(command, selectAll)}
                >
                    {result === "copied"
                        ? t("bookPage.export.command.copied")
                        : t("bookPage.export.command.copy")}
                </Button>
            }
        >
            <code
                ref={text}
                className="mt-1 block select-all rounded-md bg-wafuu-washi-warm px-3 py-2 font-mono text-xs break-words whitespace-pre-wrap"
            >
                {command}
            </code>
        </Step>
    );
}

interface CommandStepsProps {
    base: string;
    merged: string;
    /** 足した手が無ければ null。評価値を伝え直すだけになる。 */
    added: AddedFile | null;
}

/** PC の rshogi の道具で書き出す手順。 */
export function CommandSteps({ base, merged, added }: CommandStepsProps) {
    return (
        <div className="flex flex-col text-sm">
            <ol className="list-decimal pl-5">
                {added && (
                    <Step
                        title={t("bookPage.export.command.saveAdded")}
                        note={<SavedNote added={added} />}
                        action={
                            <Button variant="outline" onClick={added.save}>
                                {t("bookPage.export.command.save")}
                            </Button>
                        }
                    />
                )}
                <CommandStep
                    title={t("bookPage.export.command.install")}
                    note={t("bookPage.export.command.once")}
                    command={INSTALL_COMMAND}
                />
                <CommandStep
                    title={t("bookPage.export.command.run")}
                    note={t("bookPage.export.command.folder")}
                    command={mergeCommand({ base, added: added?.name ?? null, merged })}
                />
            </ol>
            <a
                href={SOURCE_URL}
                target="_blank"
                rel="noreferrer"
                className={cn("inline-flex min-h-10 items-center self-start", TEXT_LINK_CLASS)}
            >
                {t("bookPage.export.command.source")}
            </a>
        </div>
    );
}

/** 保存の結果。 */
export function SavedNote({ added: { result, confirm } }: { added: AddedFile }) {
    return (
        <span role="status" className="flex flex-wrap items-center gap-x-3 text-xs">
            {result === "saved" && (
                <span className="text-wafuu-sumi-light">{t("bookPage.export.saved")}</span>
            )}
            {result === "downloaded" && (
                <>
                    <span className="text-wafuu-sumi-light">
                        {t("bookPage.export.downloadStarted")}
                    </span>
                    <Button variant="outline" size="sm" onClick={() => void confirm()}>
                        {t("bookPage.export.confirmSaved")}
                    </Button>
                </>
            )}
            {result && result !== "saved" && result !== "downloaded" && (
                <span className="text-destructive">
                    {result === "sameName"
                        ? t("bookPage.export.command.sameName")
                        : saveFailureText(result)}
                </span>
            )}
        </span>
    );
}
